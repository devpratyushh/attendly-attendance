"""Account provisioning, class teacher appointments, and teaching assignments."""
import csv
import io
import shutil
from pathlib import Path
from typing import Literal, Optional
from fastapi import APIRouter, Depends, HTTPException, Form, UploadFile
from pydantic import BaseModel, Field, ValidationError
from sqlalchemy.orm import Session as DBSession
from sqlalchemy import func, case
from sqlalchemy.exc import IntegrityError
from models import (get_db, User, Student, Classroom, SubjectAssignment, LoginSession,
                    Session as AttendanceSession, BiometricLog, AttendanceRecord)
from auth import hash_password, managed_classes, require_manager, visible_class_ids, user_data
from settings import PHOTOS_DIR, PENDING_DIR

router = APIRouter(prefix="/api/admin")


def admin_only(db):
    if db.info["user"].role != "admin":
        raise HTTPException(403, "Only the admin can manage staff and classes")


class AppointmentInput(BaseModel):
    subject_name: str = Field(default="", max_length=100)
    subject_code: str = Field(default="", max_length=30)


class AccountInput(AppointmentInput):
    username: str = Field(min_length=3, max_length=80, pattern=r"^[a-zA-Z0-9_.-]+$")
    name: str = Field(min_length=1, max_length=100)
    password: str = Field(min_length=8, max_length=200)
    role: Literal["teacher", "student"]
    roll_no: Optional[str] = Field(default=None, max_length=20, pattern=r"^[a-zA-Z0-9_-]+$")
    email: str = Field(default="", max_length=100)
    class_id: Optional[int] = None
    in_charge_class_id: Optional[int] = Field(default=None, gt=0)


@router.get("/overview")
def overview(db: DBSession = Depends(get_db)):
    user = db.info["user"]
    classrooms = db.query(Classroom)
    if user.role != "admin":
        classrooms = classrooms.filter(Classroom.id.in_(managed_classes(db, user)))
    classes = classrooms.order_by(Classroom.name).all()
    class_ids = [c.id for c in classes]
    teachers = db.query(User).filter(User.role == "teacher").order_by(User.name).all()
    users = db.query(User).filter(User.role != "admin")
    if user.role != "admin":
        users = users.filter(User.student_id.in_(db.query(Student.id).filter(Student.class_id.in_(class_ids))))
    students = db.query(Student).filter(Student.class_id.in_(class_ids)).all()
    student_map = {s.id: s for s in students}
    assignments = db.query(SubjectAssignment).filter(SubjectAssignment.class_id.in_(class_ids)).all()
    attendance = (db.query(SubjectAssignment.class_id, AttendanceSession.date, AttendanceSession.periods,
                          func.count(AttendanceRecord.id),
                          func.sum(case((AttendanceRecord.status == "present", 1), else_=0)))
                  .join(AttendanceSession, AttendanceSession.assignment_id == SubjectAssignment.id)
                  .join(AttendanceRecord, AttendanceRecord.session_id == AttendanceSession.id)
                  .filter(SubjectAssignment.class_id.in_(class_ids), AttendanceSession.status == "confirmed")
                  .group_by(SubjectAssignment.class_id, AttendanceSession.id)
                  .order_by(AttendanceSession.date).all())
    return {
        "class_attendance": [{"class_id": cid, "date": date.isoformat(),
                              "total": count * periods, "attended": int(present or 0) * periods}
                             for cid, date, periods, count, present in attendance],
        "classes": [{"id": c.id, "name": c.name, "class_teacher_id": c.class_teacher_id,
                     "student_count": sum(s.class_id == c.id for s in students)} for c in classes],
        "teachers": [{"id": t.id, "name": t.name, "username": t.username} for t in teachers],
        "users": [dict(user_data(db, u),
                       class_id=student_map[u.student_id].class_id if u.student_id in student_map else None,
                       roll_no=student_map[u.student_id].roll_no if u.student_id in student_map else None)
                  for u in users.order_by(User.name).all()],
        "assignments": [assignment_data(db, a) for a in assignments],
    }


@router.post("/users", status_code=201)
def create_user(data: AccountInput, db: DBSession = Depends(get_db)):
    if data.role == "teacher":
        admin_only(db)
    user = stage_account(db, data)
    db.commit()
    return user_data(db, user)


def stage_account(db, data):
    if not data.name.strip():
        raise HTTPException(400, "Full name is required")
    if data.role == "teacher":
        if data.in_charge_class_id is not None and not db.get(Classroom, data.in_charge_class_id):
            raise HTTPException(404, "Class not found")
    else:
        if data.in_charge_class_id is not None:
            raise HTTPException(400, "Only teachers can be appointed as class in-charge")
        classroom = db.get(Classroom, data.class_id) if data.class_id else None
        if not classroom:
            raise HTTPException(400, "Choose a class for the student")
        require_manager(db, classroom.id)
        if not data.roll_no:
            raise HTTPException(400, "A roll number is required")
        if db.query(Student).filter(Student.roll_no == data.roll_no).first():
            raise HTTPException(409, "That roll number is already in use")
    username = data.username.lower()
    if db.query(User).filter(User.username == username).first():
        raise HTTPException(409, "That username is already in use")
    student = None
    if data.role == "student":
        student = Student(roll_no=data.roll_no, name=data.name.strip(), email=data.email,
                          class_id=data.class_id, consent_given=False)
        db.add(student)
        db.flush()
    user = User(username=username, name=data.name.strip(), role=data.role,
                password_hash=hash_password(data.password), student_id=student.id if student else None)
    db.add(user)
    if data.in_charge_class_id is not None:
        db.flush()
        appointed = db.query(Classroom).filter(
            Classroom.id == data.in_charge_class_id,
            Classroom.class_teacher_id.is_(None),
        ).update({Classroom.class_teacher_id: user.id})
        if not appointed:
            db.rollback()
            raise HTTPException(409, "This class already has an in-charge. Change the appointment in Classes.")
        stage_subject(db, data.in_charge_class_id, user.id, data.subject_name, data.subject_code)
    db.flush()
    return user


@router.post("/users/import", status_code=201)
def import_accounts(class_id: int = Form(...), role: Literal["teacher", "student"] = Form(...),
                    file: UploadFile = ..., db: DBSession = Depends(get_db)):
    actor = db.info["user"]
    if actor.role != "teacher" or class_id not in managed_classes(db, actor):
        raise HTTPException(403, "Only the appointed class in-charge can import accounts for this class")
    raw = file.file.read(256 * 1024 + 1)
    if len(raw) > 256 * 1024:
        raise HTTPException(413, "Choose a CSV smaller than 256 KB")
    required = {"name", "username", "password"}
    if role == "student":
        required.add("roll_no")
    allowed = required | ({"email"} if role == "student" else set())
    try:
        reader = csv.DictReader(io.StringIO(raw.decode("utf-8-sig"), newline=""), strict=True)
        headers = reader.fieldnames or []
        if not required.issubset(headers) or set(headers) - allowed or len(headers) != len(set(headers)):
            raise HTTPException(422, "Expected columns: " + ", ".join(sorted(required))
                                + (" (optional: email)" if role == "student" else ""))
        count = 0
        for row in reader:
            if count >= 200:
                raise HTTPException(422, "Import at most 200 accounts per file")
            if None in row or None in row.values():
                raise HTTPException(422, f"Line {reader.line_num}: column count differs from header")
            try:
                account = AccountInput(**row, role=role, class_id=class_id if role == "student" else None)
                stage_account(db, account)
            except ValidationError as exc:
                issue = exc.errors()[0]
                raise HTTPException(422, f"Line {reader.line_num}, {issue['loc'][0]}: {issue['msg']}") from exc
            except HTTPException as exc:
                raise HTTPException(exc.status_code, f"Line {reader.line_num}: {exc.detail}") from exc
            count += 1
        if not count:
            raise HTTPException(422, "The CSV has no account rows")
        db.commit()
    except (UnicodeError, csv.Error) as exc:
        raise HTTPException(422, "Choose a valid UTF-8 CSV file") from exc
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(409, "A username or roll number is already in use") from exc
    return {"created": count}


@router.delete("/users/{user_id}")
def remove_user(user_id: int, db: DBSession = Depends(get_db)):
    user = db.get(User, user_id)
    if not user:
        raise HTTPException(404, "Account not found")
    if user.role == "admin":
        raise HTTPException(400, "The admin account cannot be removed")
    student = db.get(Student, user.student_id) if user.student_id else None
    if student:
        require_manager(db, student.class_id)
    else:
        admin_only(db)
        if db.query(SubjectAssignment).filter(SubjectAssignment.teacher_id == user.id).first() or \
           db.query(Classroom).filter(Classroom.class_teacher_id == user.id).first():
            raise HTTPException(409, "Reassign this teacher's subjects and class responsibilities first")
    db.query(LoginSession).filter(LoginSession.user_id == user.id).delete()
    db.query(AttendanceSession).filter(AttendanceSession.created_by == user.id).update({"created_by": None})
    db.delete(user)
    if student:
        db.query(BiometricLog).filter(BiometricLog.student_id == student.id).delete()
        db.flush()
        db.delete(student)
    db.commit()
    if student:
        for root in (PHOTOS_DIR, PENDING_DIR):
            folder = Path(root) / student.roll_no
            if folder.is_dir():
                shutil.rmtree(folder)
        from main import invalidate_embeddings_cache
        invalidate_embeddings_cache()
    return {"message": "Account removed"}


class ResetInput(BaseModel):
    password: str = Field(min_length=8, max_length=200)


@router.post("/users/{user_id}/password")
def reset_password(user_id: int, data: ResetInput, db: DBSession = Depends(get_db)):
    user = db.get(User, user_id)
    if not user or user.role == "admin":
        raise HTTPException(404, "Account not found")
    if user.role == "student":
        require_manager(db, db.get(Student, user.student_id).class_id)
    else:
        admin_only(db)
    user.password_hash = hash_password(data.password)
    db.query(LoginSession).filter(LoginSession.user_id == user.id).delete()
    db.commit()
    return {"message": "Password reset; existing sessions signed out"}


class ClassroomInput(AppointmentInput):
    name: str = Field(min_length=1, max_length=100)
    class_teacher_id: Optional[int] = None


def validate_teacher(db, teacher_id):
    teacher = db.get(User, teacher_id) if teacher_id else None
    if not teacher or teacher.role != "teacher":
        raise HTTPException(400, "Select a teacher account")


@router.post("/classes", status_code=201)
def create_class(data: ClassroomInput, db: DBSession = Depends(get_db)):
    admin_only(db)
    if data.class_teacher_id:
        validate_teacher(db, data.class_teacher_id)
    name = data.name.strip()
    if not name:
        raise HTTPException(400, "Class name is required")
    if db.query(Classroom).filter(Classroom.name == name).first():
        raise HTTPException(409, "That class already exists")
    classroom = Classroom(name=name, class_teacher_id=data.class_teacher_id)
    db.add(classroom)
    if data.class_teacher_id:
        db.flush()
        stage_subject(db, classroom.id, data.class_teacher_id, data.subject_name, data.subject_code)
    db.commit()
    return {"id": classroom.id, "name": classroom.name}


@router.put("/classes/{class_id}")
def update_class(class_id: int, data: ClassroomInput, db: DBSession = Depends(get_db)):
    admin_only(db)
    classroom = db.get(Classroom, class_id)
    if not classroom:
        raise HTTPException(404, "Class not found")
    if data.class_teacher_id:
        validate_teacher(db, data.class_teacher_id)
    name = data.name.strip()
    if not name:
        raise HTTPException(400, "Class name is required")
    if db.query(Classroom).filter(Classroom.name == name, Classroom.id != class_id).first():
        raise HTTPException(409, "That class already exists")
    classroom.name, classroom.class_teacher_id = name, data.class_teacher_id
    db.commit()
    return {"message": "Class updated"}


class AssignmentInput(BaseModel):
    class_id: int
    teacher_id: int
    subject_name: str = Field(min_length=1, max_length=100)
    subject_code: str = Field(min_length=1, max_length=30)


def assignment_data(db, a):
    classroom, teacher = db.get(Classroom, a.class_id), db.get(User, a.teacher_id)
    return {"id": a.id, "class_id": a.class_id, "class_name": classroom.name,
            "teacher_id": a.teacher_id, "teacher_name": teacher.name,
            "subject_name": a.subject_name, "subject_code": a.subject_code}


def stage_subject(db, class_id, teacher_id, subject_name, subject_code):
    name, code = subject_name.strip(), subject_code.strip().upper()
    if not name or not code:
        raise HTTPException(400, "Subject name and code are required")
    if db.query(SubjectAssignment).filter_by(class_id=class_id, subject_code=code).first():
        raise HTTPException(409, "This subject is already assigned in the class")
    assignment = SubjectAssignment(class_id=class_id, teacher_id=teacher_id, subject_name=name, subject_code=code)
    db.add(assignment)
    return assignment


@router.post("/assignments", status_code=201)
def create_assignment(data: AssignmentInput, db: DBSession = Depends(get_db)):
    if not db.get(Classroom, data.class_id):
        raise HTTPException(404, "Class not found")
    require_manager(db, data.class_id)
    validate_teacher(db, data.teacher_id)
    assignment = stage_subject(db, data.class_id, data.teacher_id, data.subject_name, data.subject_code)
    db.commit()
    return assignment_data(db, assignment)


@router.put("/assignments/{assignment_id}")
def reassign(assignment_id: int, data: AssignmentInput, db: DBSession = Depends(get_db)):
    assignment = db.get(SubjectAssignment, assignment_id)
    if not assignment:
        raise HTTPException(404, "Subject assignment not found")
    require_manager(db, assignment.class_id)
    if data.class_id != assignment.class_id:
        raise HTTPException(400, "A subject assignment cannot be moved between classes")
    validate_teacher(db, data.teacher_id)
    assignment.teacher_id = data.teacher_id
    db.commit()
    return assignment_data(db, assignment)


@router.delete("/assignments/{assignment_id}")
def delete_assignment(assignment_id: int, db: DBSession = Depends(get_db)):
    assignment = db.get(SubjectAssignment, assignment_id)
    if not assignment:
        raise HTTPException(404, "Subject assignment not found")
    require_manager(db, assignment.class_id)
    if db.query(AttendanceSession).filter(AttendanceSession.assignment_id == assignment.id).first():
        raise HTTPException(409, "This subject has attendance history. Reassign its teacher instead.")
    db.delete(assignment)
    db.commit()
    return {"message": "Assignment removed"}
