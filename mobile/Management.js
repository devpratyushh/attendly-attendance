import React,{useCallback,useEffect,useRef,useState} from 'react';
import {ActivityIndicator,Alert,Text,View} from 'react-native';
import {BookOpen,Plus,School} from 'lucide-react-native';
import * as Documents from 'expo-document-picker';
import * as Picker from 'expo-image-picker';
import {api,form,json} from './api';
import {Avatar,Badge,Button,colors,Field,Notice,PageHeading,Photo,Row,Select,Sheet,styles} from './ui';

export const managementPages=[
  ['accounts','Students'],['classes','Classes'],['subjects','Subject assignments'],['biometrics','Biometrics'],
];

function matches(query,...fields) {
  return fields.filter(Boolean).join(' ').toLowerCase().includes(query.trim().toLowerCase());
}

export function Profile({person,role}) {
  return <>
    <View style={styles.row}><Avatar person={person} size={66}/><View style={styles.fill}><Text style={styles.heading}>{person.name}</Text><Badge>{role}</Badge></View></View>
    {[['Username',person.username],['Roll number',person.roll_no],['Class',person.class_name],['Email',person.email]].map(([label,value])=>value?<Row key={label} title={label} description={value}/>:null)}
  </>;
}

export default function Management({user,page}) {
  const [data,setData]=useState(null),[students,setStudents]=useState([]),[modal,setModal]=useState(null);
  const [filter,setFilter]=useState('current');
  const [query,setQuery]=useState(''),[error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false);
  const lock=useRef(false);
  const refresh=useCallback(async()=>{
    const [overview,roster]=await Promise.all([api('/api/admin/overview'),api('/api/students')]);
    setData(overview);setStudents(roster.filter(student=>user.managed_class_ids.includes(student.class_id)));
  },[user.managed_class_ids]);
  useEffect(()=>{refresh().catch(error=>setError(error.message));},[refresh]);
  async function run(action,success) {
    if(lock.current)return;
    lock.current=true;setBusy(true);setError('');setNotice('');
    try {
      if(await action()===false)return;
      setModal(null);setNotice(typeof success==='function'?success():success);
      try {await refresh();}catch(error){setError('Saved. Refresh failed. '+error.message);}
    }catch(error){setError(error.message);}finally{lock.current=false;setBusy(false);}
  }
  const open=(type,item)=>{setError('');setModal({type,item});};
  const className=id=>data.classes.find(item=>item.id===id)?.name;
  const classes=data?.classes.map(item=>({value:item.id,label:item.name})) || [];
  const teachers=data?.teachers.map(item=>({value:item.id,label:item.name})) || [];
  const accounts=data?.users.filter(item=>matches(query,item.name,item.username,item.roll_no)) || [];
  const formerStudents=(data?.former_students || []).filter(item=>matches(query,item.name,item.roll_no));
  const headings={
    accounts:['Your students','Create sign-ins and keep your school community up to date.'],
    classes:['Classes','Give every class a home and a teacher to guide it.'],
    subjects:['Subject assignments','Connect each subject with the teacher who will take attendance.'],
    biometrics:['Student biometrics','Manage enrollment photos and review student submissions.'],
  };
  return <>
    <PageHeading management title={headings[page][0]} description={headings[page][1]}/>
    {!modal && <Notice error>{error}</Notice>}<Notice>{notice}</Notice>
    {!data && (error?<Button label="Retry" onPress={()=>refresh().then(()=>setError('')).catch(error=>setError(error.message))}/>:<ActivityIndicator color={colors.green}/>)}
    {data && page==='accounts' && <>
      <Button label="Create account" icon={Plus} kind="primary" onPress={()=>open('account')}/>
      {!!classes.length && <Button label="Import accounts from CSV" onPress={()=>open('import')}/>}
      <Field placeholder="Search by name, username, or roll number…" value={query} onChangeText={setQuery}/>
      <Select label="Enrollment" value={filter} options={[{value:'current',label:'Current accounts'},{value:'former',label:'Former students'}]} onChange={setFilter}/>
      {filter==='former' ? <>
        {!formerStudents.length && <Notice>{query?'No matching former students.':'No former students on record.'}</Notice>}
        {formerStudents.map(item=><View key={item.id} style={styles.card}>
          <Row title={item.name} description={[item.roll_no,item.class_name || className(item.class_id)].filter(Boolean).join(' · ')} onPress={()=>open('former',item)}/>
          <Badge>No longer enrolled</Badge>
          <Button label="View record" onPress={()=>open('former',item)}/>
        </View>)}
      </> : <>
      {!accounts.length && <Notice>{query?'No matching people.':'Create an account to add a student.'}</Notice>}
      {accounts.map(item=>{
        const person={...item,...students.find(student=>student.id===item.student_id),class_name:className(item.class_id)};
        return <View key={item.id} style={styles.card}>
          <Row title={item.name} description={[item.username,person.class_name,item.roll_no].filter(Boolean).join(' · ')} onPress={()=>open('profile',person)}><Avatar person={person}/></Row>
          <View style={styles.wrap}><Button label="Reset password" onPress={()=>open('reset',item)}/><Button label="Remove" kind="danger" onPress={()=>open('delete',item)}/></View>
        </View>;
      })}
      </>}
    </>}
    {data && page==='classes' && <>
      {!data.classes.length && <Notice>No managed classes yet.</Notice>}
      {data.classes.map(item=><View key={item.id} style={styles.card}>
        <View style={styles.row}><School color={colors.green} size={20}/><Text style={[styles.heading,styles.fill]}>{item.name}</Text><Badge>{item.student_count} students</Badge></View>
        <Text style={styles.muted}>{data.assignments.filter(assignment=>assignment.class_id===item.id).length} subjects assigned</Text>
        <Row title="Class in-charge" description={data.teachers.find(teacher=>teacher.id===item.class_teacher_id)?.name || 'Not yet appointed'}/>
      </View>)}
    </>}
    {data && page==='subjects' && <>
      <Button label="Assign subject" icon={Plus} kind="primary" onPress={()=>open('subject')}/>
      {!data.assignments.length && <Notice>Connect a subject with a class and teacher.</Notice>}
      {data.assignments.map(item=><View key={item.id} style={styles.card}>
        <Row icon={BookOpen} title={item.subject_name} description={[item.subject_code,item.class_name,item.teacher_name].filter(Boolean).join(' · ')}/>
        <View style={styles.wrap}><Button label="Reassign" onPress={()=>open('subject',item)}/><Button label="Remove" kind="danger" onPress={()=>open('deleteSubject',item)}/></View>
      </View>)}
    </>}
    {data && page==='biometrics' && <Biometrics students={students} refresh={refresh}/>}
    {modal?.type==='import' && <ImportAccounts classes={classes} busy={busy} error={error} close={()=>{if(!busy){setModal(null);setError('');}}} run={run}/>}
    {modal?.type==='former' && <FormerStudentRecord student={modal.item} close={()=>setModal(null)}/>}
    {modal && !['import','former'].includes(modal.type) && <ManagementForm key={modal.type} modal={modal} classes={classes} teachers={teachers} busy={busy} error={error} close={()=>{if(!busy){setModal(null);setError('');}}} run={run}/>}
  </>;
}

function ImportAccounts({classes,busy,error,close,run}) {
  const [role,setRole]=useState('student'),[classId,setClassId]=useState(classes[0]?.value);
  const [file,setFile]=useState(null),[pickerError,setPickerError]=useState('');
  async function choose(){
    try {
      setPickerError('');
      const result=await Documents.getDocumentAsync({type:'*/*',copyToCacheDirectory:false});
      if(!result.canceled)setFile(result.assets[0]);
    }catch{setPickerError('Could not open the file picker. Try again.');}
  }
  function submit(){
    let created;
    run(async()=>{
      const body=form({role,class_id:classId});
      body.append('file',{uri:file.uri,name:file.name,type:'text/csv'});
      const result=await api('/api/admin/users/import',{method:'POST',body});
      created=result.created;
    },()=>created+' '+role+' account'+(created===1?'':'s')+' created.');
  }
  return <Sheet title="Import accounts from CSV" close={close}>
    <Select label="Account type" value={role} options={[{value:'student',label:'Students'},{value:'teacher',label:'Teachers'}]} onChange={value=>{setRole(value);setFile(null);}}/>
    <Select label="Class you manage" value={classId} options={classes} onChange={setClassId}/>
    <Text style={styles.muted}>{role==='student'?'Students join the selected class. Email is optional.':'Teachers receive ordinary teacher accounts. Assign subjects separately.'}</Text>
    <Text selectable style={styles.label}>{role==='student'?'name,username,password,roll_no,email':'name,username,password'}</Text>
    <Text style={styles.muted}>Use these column headers in a UTF-8 CSV with up to 200 rows. Passwords need at least 8 characters. If a row fails, the entire file can be corrected and retried.</Text>
    <Button label={file?'Change CSV file':'Choose CSV file'} disabled={busy} onPress={choose}/>
    {file && <Text style={styles.label}>{file.name}</Text>}
    <Notice error>{pickerError || error}</Notice>
    <Button label={busy?'Importing…':'Import accounts'} kind="primary" disabled={busy || !file || !classId} onPress={submit}/>
  </Sheet>;
}

function ManagementForm({modal:{type,item},classes,teachers,busy,error,close,run}) {
  const [values,setValues]=useState({teacher_id:item?.teacher_id});
  const update=(key,value)=>setValues(previous=>({...previous,[key]:value}));
  const field=(key,label,props)=><Field label={label} value={values[key] || ''} onChangeText={text=>update(key,text)} {...props}/>;
  const titles={account:'Create an account',reset:'Reset account password',delete:'Remove this account?',subject:item?'Reassign subject':'Assign a subject',deleteSubject:'Remove subject assignment?',profile:'Profile'};
  const actions={
    account:()=>api('/api/admin/users',json('POST',{...values,role:'student'})),
    reset:()=>api('/api/admin/users/'+item.id+'/password',json('POST',{password:values.password})),
    delete:()=>api('/api/admin/users/'+item.id,{method:'DELETE'}),
    subject:()=>api('/api/admin/assignments'+(item?'/'+item.id:''),json(item?'PUT':'POST',{...item,...values})),
    deleteSubject:()=>api('/api/admin/assignments/'+item.id,{method:'DELETE'}),
  };
  const buttons={
    account:['Create account','Account created. Share the sign-in details with the student.'],
    reset:['Reset password','Password reset. Share the new password with its owner.'],
    delete:['Remove account','Account removed.'],
    subject:['Save assignment','Subject assignment saved.'],
    deleteSubject:['Remove assignment','Subject assignment removed.'],
  };
  const password={secureTextEntry:true,autoComplete:'new-password'};
  const valid={
    account:values.name?.trim() && /^[A-Za-z0-9_-]{1,20}$/.test(values.roll_no || '') && /^[A-Za-z0-9_.-]{3,80}$/.test(values.username || '') && values.class_id && values.password?.length>=8,
    reset:values.password?.length>=8,delete:true,
    subject:values.teacher_id && (item || (values.subject_name?.trim() && values.subject_code?.trim() && values.class_id)),
    deleteSubject:true,
  };
  return <Sheet title={titles[type]} close={close}>
    {type==='account' && <>
      {field('name','Full name',{maxLength:100})}{field('roll_no','Roll number',{maxLength:20,autoCapitalize:'none'})}
      <Select label="Class" options={classes} value={values.class_id} onChange={value=>update('class_id',value)}/>
      {field('username','Username',{maxLength:80,autoCapitalize:'none'})}{field('password','Initial password (8 characters or more)',password)}
    </>}
    {type==='reset' && <><Text style={styles.muted}>{item.name} will need to sign in again.</Text>{field('password','New password (8 characters or more)',password)}</>}
    {type==='delete' && <Text style={styles.muted}>Remove {item.name}’s sign-in access and enrolled biometric data? Their class, subjects, and attendance will be preserved under Former students as “No longer enrolled”.</Text>}
    {type==='deleteSubject' && <Text style={styles.muted}>Remove {item.subject_name}? Subjects with attendance history must be reassigned.</Text>}
    {type==='subject' && <>
      {item?<Text style={styles.muted}>{item.subject_name} · {item.class_name}</Text>:<>
        {field('subject_name','Subject name',{maxLength:100})}{field('subject_code','Subject code',{maxLength:30})}
        <Select label="Class" options={classes} value={values.class_id} onChange={value=>update('class_id',value)}/>
      </>}
      <Select label="Teacher" options={teachers} value={values.teacher_id} onChange={value=>update('teacher_id',value)}/>
    </>}
    {type==='profile' && <Profile person={item} role="Student"/>}
    <Notice error>{error}</Notice>
    {buttons[type] && <Button label={busy?'Saving…':buttons[type][0]} kind={type.startsWith('delete')?'danger':'primary'} disabled={busy || !valid[type]} onPress={()=>run(actions[type],buttons[type][1])}/>}
  </Sheet>;
}

function Biometrics({students,refresh}) {
  const [pending,setPending]=useState([]),[pendingQuery,setPendingQuery]=useState(''),[page,setPage]=useState(0);
  const [expanded,setExpanded]=useState(null),[query,setQuery]=useState(''),[studentId,setStudentId]=useState(null);
  const [logs,setLogs]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const lock=useRef(false);
  const student=students.find(item=>item.id===studentId);
  const loadPending=async()=>setPending(await api('/api/biometrics/pending'));
  useEffect(()=>{loadPending().catch(error=>setError(error.message));},[]);
  async function run(action,success,reload) {
    if(lock.current)return;
    lock.current=true;setBusy(true);setError('');setNotice('');
    try {
      if(await action()===false)return;
      if(success)setNotice(success);
      if(reload)await reload();
      if(logs && studentId)await loadLogs();
    }catch(error){setError(error.message);}finally{lock.current=false;setBusy(false);}
  }
  async function loadLogs() {
    setLogs(await api('/api/biometrics/logs?student_id='+studentId));
  }
  async function upload(type) {
    const result=await Picker.launchImageLibraryAsync({mediaTypes:['images'],quality:0.9});
    if(result.canceled)return false;
    const asset=result.assets[0];
    const body=form({photo_type:type});
    body.append('photo',{uri:asset.uri,type:asset.mimeType || 'image/jpeg',name:asset.fileName || type+'.jpg'});
    await api('/api/biometrics/'+studentId+'/upload',{method:'POST',body});
  }
  const groups=Object.values(pending.reduce((result,item)=>{
    const id=item.student_id ?? item.roll_no;
    (result[id] ||= {id,name:item.name,roll:item.roll_no,photos:[]}).photos.push(item);
    return result;
  },{}));
  const filtered=groups.filter(group=>matches(pendingQuery,group.name,group.roll));
  const currentPage=Math.min(page,Math.max(0,Math.ceil(filtered.length/8)-1));
  const roster=students.filter(item=>matches(query,item.name,item.roll_no));
  return <>
    <Notice error>{error}</Notice><Notice>{notice}</Notice>
    {!!pending.length && <View style={styles.card}>
      <Text style={styles.heading}>Pending approvals</Text>
      <Text style={styles.muted}>{groups.length} students · {pending.length} photos</Text>
      <Field placeholder="Find a student or roll number…" value={pendingQuery} onChangeText={text=>{setPendingQuery(text);setPage(0);}}/>
      {filtered.slice(currentPage*8,(currentPage+1)*8).map(group=><View key={group.id} style={styles.stack}>
        <Row title={group.name} description={group.roll+' · '+group.photos.length+' photos'} onPress={()=>setExpanded(expanded===group.id?null:group.id)}><Badge>{expanded===group.id?'Hide':'Review'}</Badge></Row>
        {expanded===group.id && group.photos.length>1
          && group.photos.every(photo=>photo.student_id!=null)
          && new Set(group.photos.map(photo=>photo.photo_type)).size===group.photos.length && (
            <Button label="Approve all" kind="primary" disabled={busy} onPress={()=>run(async()=>{
              const result=await api('/api/biometrics/'+group.id+'/approve-all',json('POST',{pending_ids:group.photos.map(photo=>photo.id)}));
              setPending(previous=>previous.filter(photo=>!result.approved_ids.includes(photo.id)));
              if(result.approved_ids.length)setNotice(result.approved_ids.length+' photos approved.');
              if(result.errors.length)setError(result.errors.map(issue=>issue.photo_type+': '+issue.message).join(' '));
              return true;
            },'',()=>Promise.all([loadPending(),refresh()]))}/>
        )}
        {expanded===group.id && [...group.photos].sort((a,b)=>['front','left','right'].indexOf(a.photo_type)-['front','left','right'].indexOf(b.photo_type) || b.id-a.id).map(photo=><View key={photo.id} style={styles.card}>
          <Text style={styles.label}>{photo.photo_type}</Text><Photo url={photo.url} style={{height:185,width:'100%'}} resizeMode="contain"/>
          {photo.validation && <Text style={styles.muted}>{photo.validation.notes?.length ? photo.validation.notes.join('\n') : photo.validation.message}</Text>}
          <View style={styles.wrap}>
            <Button label="Approve" kind="primary" disabled={busy} onPress={()=>run(()=>api('/api/biometrics/pending/'+photo.id+'/approve',{method:'POST'}),'Biometric approved.',()=>Promise.all([loadPending(),refresh()]))}/>
            <Button label={photo.validation?.status==='needs_retake'?'Retake':'Reject'} disabled={busy} onPress={()=>run(()=>api('/api/biometrics/pending/'+photo.id+'/reject',{method:'POST',body:form(photo.validation?.status==='needs_retake'?{reason:photo.validation.message.slice(0,200)}:{})}),'Biometric rejected.',loadPending)}/>
          </View>
        </View>)}
      </View>)}
      {!filtered.length && <Text style={styles.muted}>No pending students match your search.</Text>}
      {filtered.length>8 && <View style={styles.wrap}><Button label="Previous" disabled={currentPage===0} onPress={()=>setPage(currentPage-1)}/><Button label="Next" disabled={(currentPage+1)*8>=filtered.length} onPress={()=>setPage(currentPage+1)}/></View>}
    </View>}
    {student ? <>
      <Button label="Back to enrollment status" disabled={busy} onPress={()=>{setStudentId(null);setLogs(null);}}/>
      <View style={styles.card}>
        <Profile person={student} role="Student"/>
        {!student.consent_given && <Notice>Waiting for this student to give biometric consent.</Notice>}
        <Text style={styles.heading}>Enrolled photos</Text>
        {['front','left','right'].map(type=>{
          const photo=student.photos?.find(item=>item.type===type);
          return <View key={type} style={styles.stack}><Text style={styles.label}>{type}</Text>
            <Photo url={photo?.url} style={{width:108,height:108}}/>
            <View style={styles.wrap}>
              <Button label={photo?'Replace':'Upload'} disabled={busy || !student.consent_given} onPress={()=>run(()=>upload(type),'Enrollment photo saved.',refresh)}/>
              {photo && <Button label="Remove" kind="danger" disabled={busy} onPress={()=>Alert.alert('Remove enrolled photo?',type+' · '+student.name,[{text:'Cancel',style:'cancel'},{text:'Remove',style:'destructive',onPress:()=>run(()=>api('/api/biometrics/'+studentId+'/photos/'+type,{method:'DELETE'}),'Enrollment photo removed.',refresh)}])}/>}
            </View>
          </View>;
        })}
      </View>
      <Button label={logs?'Hide audit log':'Show audit log'} onPress={()=>logs?setLogs(null):loadLogs().catch(error=>setError(error.message))}/>
      {logs && <View style={styles.card}>{logs.length?logs.map((item,index)=><Row key={index} title={item.action} description={[item.performed_by,item.detail,item.performed_at && new Date(item.performed_at).toLocaleString()].filter(Boolean).join('\n')}/>):<Text style={styles.muted}>No logs yet.</Text>}</View>}
    </>:<View style={styles.card}>
      <Text style={styles.heading}>Enrollment status</Text>
      <Field placeholder="Search student name or roll number…" value={query} onChangeText={setQuery}/>
      <Text style={styles.muted}>{roster.length} of {students.length} students</Text>
      {roster.map(item=><Row key={item.id} title={item.name} description={item.roll_no} onPress={()=>setStudentId(item.id)}><Badge>{!item.has_embeddings?'Needs enrollment':item.consent_given?'Ready for recognition':'Consent required'}</Badge></Row>)}
    </View>}
  </>;
}

function FormerStudentRecord({student,close}) {
  const [record,setRecord]=useState(null),[error,setError]=useState('');
  useEffect(()=>{
    let active=true;
    api('/api/admin/former-students/'+student.id).then(value=>{if(active)setRecord(value);}).catch(error=>{if(active)setError(error.message);});
    return ()=>{active=false;};
  },[student.id]);
  return <Sheet title={student.name} close={close}>
    <Text style={styles.muted}>Roll no. {student.roll_no}</Text>
    <Badge>No longer enrolled</Badge>
    <Text style={styles.muted}>Since {new Date(student.archived_at).toLocaleDateString('en-IN')}</Text>
    <Notice error>{error}</Notice>
    {!record && !error && <ActivityIndicator color={colors.green}/>}
    {record && <>
      <Text style={styles.heading}>Enrollment at departure</Text>
      <Text style={styles.label}>{record.enrollment_at_departure?.class_name || 'Class not recorded'}</Text>
      {record.enrollment_at_departure?.subjects.map(subject=><Row key={subject.code} title={subject.name} description={subject.code}/>)}
      <Text style={styles.heading}>Attendance history</Text>
      {!record.attendance.length && <Notice>No attendance on record.</Notice>}
      {record.attendance.map(row=><Row key={row.session_id} title={row.subject_name || 'Subject not recorded'} description={[row.subject_code,row.class_name,new Date(row.date).toLocaleDateString('en-IN'),row.periods+' periods',row.status,row.manual_reason].filter(Boolean).join(' · ')}/>)}
    </>}
  </Sheet>;
}
