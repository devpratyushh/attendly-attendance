import React,{useEffect,useRef,useState} from 'react';
import {Pressable,Text,View} from 'react-native';
import {Camera,Check} from 'lucide-react-native';
import {store} from './storage';
import {sync} from './api';
import {attendanceStatus,confirmationRecords,reviewReason,reviewRemaining} from './reviewRules';
import {Badge,Button,Field,Notice,Photo,Row,Select,Sheet,styles} from './ui';

const explanations = {
  needs_more_independent_photos: 'Upload a different classroom view to corroborate this identity.',
  not_detected: 'Not detected. Review this student; a missing face does not prove absence.',
  ambiguous_identity: 'The identity is not clear enough to accept automatically. Check the student or capture a clearer view.',
  conflicting_identity_evidence: 'Photos contain competing identity suggestions. Review manually.',
  inconsistent_face_embeddings: 'The matching faces disagree across photos. Review manually.',
  enrollment_required: 'Enrollment photos are needed for recognition.',
  biometric_consent_required: 'Biometric consent is required before recognition.',
  face_too_small: 'Face too small — move closer or use a clearer image.',
  face_blurred: 'Blurred face — hold the camera steady and retake.',
  face_underexposed: 'Face too dark — improve the lighting.',
  face_overexposed: 'Face overexposed — reduce glare or direct light.',
  extreme_face_angle: 'Extreme angle — take another view facing the class.',
  landmarks_unreliable_or_obstructed: 'Facial landmarks are unclear or possibly obstructed.',
  low_detection_score: 'Face detection is uncertain — take another photo.',
  face_cut_off: 'Face cut off by the image edge.',
  face_pose_unavailable: 'Face pose could not be assessed.',
};

const explain=reasons=>reasons?.map(code=>explanations[code] || code.replaceAll('_',' ')).join(' ');
const periodsOptions=[1,2,3,4].map(value=>({value,label:value+' period'+(value===1?'':'s')}));

function Evidence({photo,source,index,boxes,onOpen}) {
  const width=photo.width || 1;
  const height=photo.height || 1;
  return <View style={styles.stack}>
    <Pressable accessibilityRole="button" accessibilityLabel={'View classroom photo '+(index+1)} onPress={onOpen} style={{aspectRatio:photo.width && photo.height?width/height:1.65}}>
      <Photo url={source || (boxes && !photo.detections ? photo.annotated_url : null) || photo.url} style={{width:'100%',height:'100%'}} resizeMode={photo.width && photo.height?'stretch':'contain'}/>
      {boxes && photo.detections?.map((face,i)=>{
        if(face.bbox?.length!==4 || !face.bbox.every(Number.isFinite))return null;
        const [left,top,right,bottom]=face.bbox;
        const x=Math.max(0,left),y=Math.max(0,top);
        const color=face.status==='matched'?'#239957':'#e8aa35';
        return <View pointerEvents="none" key={i} accessible accessibilityLabel={face.label} style={{position:'absolute',left:100*x/width+'%',top:100*y/height+'%',width:100*Math.max(0,Math.min(right,width)-x)/width+'%',height:100*Math.max(0,Math.min(bottom,height)-y)/height+'%',borderWidth:2,borderColor:color}}>
          <Text numberOfLines={1} style={{fontSize:8,color:'#fff',backgroundColor:color,alignSelf:'flex-start'}}>{face.label}</Text>
        </View>;
      })}
    </Pressable>
    <Text style={styles.muted}>View {index+1}{photo.detections ? ' · '+photo.detections.length+' faces detected' : ''}</Text>
  </View>;
}

export default function Review({job,close,confirmed,onCaptureMore,onBusy,online,onOfflineSaved}) {
  const [data,setData]=useState(null),[choices,setChoices]=useState({}),[message,setMessage]=useState(''),[busy,setBusy]=useState(false);
  const [frames,setFrames]=useState([]),[pending,setPending]=useState(false),[periods,setPeriods]=useState(job.periods);
  const [showResolved,setShowResolved]=useState(false),[boxes,setBoxes]=useState(true),[photo,setPhoto]=useState(null);
  const [showQuality,setShowQuality]=useState(false),[confirmFailed,setConfirmFailed]=useState(false);
  const [manual,setManual]=useState(null),[note,setNote]=useState('');
  const lock=useRef(false);
  useEffect(()=>{
    let active=true;
    (async()=>{
      const db=await store();
      const row=await db.getFirstAsync('SELECT * FROM reviews WHERE job=?',job.id);
      if(!row)throw Error('The saved review is unavailable.');
      const images=await db.getAllAsync('SELECT slot,jpeg,server_photo_id FROM frames WHERE job=? ORDER BY slot',job.id);
      if(!active)return;
      setData(JSON.parse(row.analysis));setChoices(JSON.parse(row.overrides));setPending(!!row.confirmation);
      setPeriods(row.confirmation_periods ?? job.periods);setFrames(images);
    })().catch(error=>{if(active)setMessage(error.message);});
    return ()=>{active=false;};
  },[job.id,job.periods]);

  async function action(fn){
    if(lock.current)return;
    lock.current=true;setBusy(true);onBusy(true);setMessage('');
    try{await fn();}catch(error){setMessage(error.message);}finally{lock.current=false;setBusy(false);onBusy(false);}
  }
  async function saveChoices(next){
    await (await store()).runAsync('UPDATE reviews SET overrides=? WHERE job=?',JSON.stringify(next),job.id);
    setChoices(next);
  }
  function mark(id,status,reason=reviewReason(status)){
    return saveChoices({...choices,[id]:{status,reason}});
  }
  async function confirm(){
    const records=confirmationRecords(data.results,choices);
    await (await store()).runAsync('UPDATE reviews SET confirmation=?, confirmation_periods=? WHERE job=?',JSON.stringify(records),periods,job.id);
    setPending(true);
    if(!online){await onOfflineSaved();return;}
    try{const session=await sync(job);confirmed(session);}
    catch(error){
      if(error.connectionUnavailable){await onOfflineSaved();return;}
      setConfirmFailed(error.status===400 || error.status===409);
      setMessage('Confirmation saved on this device. '+error.message);
    }
  }
  const rows=data?.results || [];
  const present=rows.filter(row=>attendanceStatus(row,choices)==='present').length;
  const absent=rows.filter(row=>attendanceStatus(row,choices)==='absent').length;
  const unresolved=rows.length-present-absent;
  const photos=data?.photos || [];
  const disabled=busy || pending;
  const validPeriods=periodsOptions.some(item=>item.value===periods);
  return <>
    <Button label="Back to capture" onPress={close} disabled={busy}/>
    <Notice error>{message}</Notice>
    {data && <>
      <View style={styles.card}>
        <Row title={job.session} description={photos.length+' classroom views analyzed · each student counts once'}><Badge tone="amber">In review</Badge></Row>
        {!pending && <Select label="Number of periods (maximum 4)" options={periodsOptions} value={periods} onChange={setPeriods}/>}
        {!validPeriods && <Notice error>Choose between 1 and 4 periods before confirming.</Notice>}
        {pending && <Notice>Confirmation is saved on this device and will upload automatically when you’re back online.</Notice>}
        {confirmFailed && <Button label="Reopen review" disabled={busy} onPress={()=>action(async()=>{
          await (await store()).runAsync('UPDATE reviews SET confirmation=NULL, confirmation_periods=NULL WHERE job=?',job.id);
          setPending(false);setConfirmFailed(false);
        })}/>}
      </View>
      {data.retake_recommended && <Notice>Some faces are missing or unclear. Take a closer, steady photo with even lighting and visible faces.</Notice>}
      {data.unprocessed_photo_count>0 && <Notice>{data.unprocessed_photo_count} older photos have no quality analysis. Upload new views or review students manually.</Notice>}
      {data.unknown_face_count>0 && <Notice>{data.unknown_face_count} faces remain unknown.</Notice>}
      {data.quality_rejections?.length>0 && <View style={styles.card}>
        <Button kind="text" label={(showQuality?'Hide':'Show')+' detection notes ('+data.quality_rejections.length+')'} onPress={()=>setShowQuality(!showQuality)}/>
        {showQuality && data.quality_rejections.map((item,index)=><Text key={index} style={styles.muted}>Photo {photos.findIndex(photo=>photo.id===item.class_photo_id)+1}, face {item.face_index+1} · {explain(item.reasons)}</Text>)}
      </View>}
      <View style={styles.card}>
        <Text style={styles.heading}>Classroom photos</Text>
        {!!photos.length && <Button label={boxes?'Hide face boxes':'Show face boxes'} onPress={()=>setBoxes(!boxes)}/>}
        {photos.map((item,index)=>{
          const frame=frames.find(frame=>item.client_photo_id===job.id+'_'+frame.slot || item.id===frame.server_photo_id);
          const source=frame?'data:image/jpeg;base64,'+frame.jpeg:null;
          return <Evidence key={item.id} photo={item} index={index} boxes={boxes} source={source} onOpen={()=>setPhoto({item,source,index})}/>;
        })}
        <Button label="Capture another view" icon={Camera} disabled={disabled} onPress={()=>action(onCaptureMore)}/>
      </View>
      <View style={styles.card}>
        <Text style={styles.heading}>Review attendance</Text>
        <View style={styles.wrap}><Badge>{present} present</Badge><Badge tone="danger">{absent} absent</Badge><Badge tone="amber">{unresolved} to review</Badge></View>
        <Text style={styles.label}>{unresolved?unresolved+' to check':'Ready to confirm'}</Text>
        <Text style={styles.muted}>{present+absent} of {rows.length} resolved. Confident matches are already marked present.</Text>
        {unresolved>0 && <Button label="Review remaining as absent" disabled={disabled} onPress={()=>{setNote('');setManual({batch:true,status:'absent'});}}/>}
        {present+absent>0 && <Button kind="text" label={(showResolved?'Hide ':'Show ')+(present+absent)+' resolved students'} onPress={()=>setShowResolved(!showResolved)}/>}
      </View>
      {rows.filter(row=>showResolved || attendanceStatus(row,choices)==='unresolved').map(row=><View key={row.student_id} style={styles.card}>
        <Row title={row.name} description={row.roll_no}><Badge tone={attendanceStatus(row,choices)==='unresolved'?'amber':attendanceStatus(row,choices)==='absent'?'danger':'green'}>{attendanceStatus(row,choices)==='unresolved'?'Needs review':attendanceStatus(row,choices)}</Badge></Row>
        <View style={styles.row}>{[[row.enrolled_photo_url,'Enrolled'],[row.crop_url,'Detected']].map(([uri,label])=>uri && <View key={label}><Photo url={uri} style={{width:72,height:72}} label={label}/><Text style={styles.muted}>{label}</Text></View>)}</View>
        <Text style={styles.muted}>Matched in {row.support_count || 0} views{row.confidence!=null?' · match score '+row.confidence.toFixed(3):''}</Text>
        {!choices[row.student_id] && row.status!=='matched' && <Text style={styles.muted}>{explain(row.reasons)}</Text>}
        {!!choices[row.student_id]?.reason && <Text style={styles.muted}>{choices[row.student_id].reason}</Text>}
        <View style={styles.wrap}>
          {['present','absent'].map(status=><Button key={status} label={'Mark '+status} disabled={disabled} onPress={()=>action(()=>mark(row.student_id,status))}/>)}
          <Button label="Add note" kind="text" disabled={disabled} onPress={()=>{setNote(choices[row.student_id]?.reason || '');setManual({row,status:choices[row.student_id]?.status || 'present'});}}/>
          {choices[row.student_id] && <Button label="Undo review" kind="text" disabled={disabled} onPress={()=>action(()=>{const next={...choices};delete next[row.student_id];return saveChoices(next);})}/>}
        </View>
      </View>)}
      {!pending && <Button label={unresolved?'Review '+unresolved+' remaining students':'Confirm attendance · '+present+' present, '+absent+' absent'} icon={Check} kind="primary" disabled={busy || !validPeriods || unresolved>0 || !rows.length} onPress={()=>action(confirm)}/>}
    </>}
    {manual && <Sheet title={manual.batch?'Review remaining as absent':'Review '+manual.row.name} close={()=>{if(!busy)setManual(null);}}>
      {manual.batch?<Text style={styles.muted}>Check the classroom photos and roster before marking the remaining {unresolved} students absent.</Text>:<Select label="Attendance status" options={[{value:'present',label:'Present'},{value:'absent',label:'Absent'}]} value={manual.status} onChange={status=>setManual({...manual,status})}/>}
      <Field label="Note (optional)" value={note} onChangeText={setNote} maxLength={200}/>
      <Button label={manual.batch?'Mark '+unresolved+' absent':'Save review'} kind="primary" disabled={busy} onPress={()=>action(async()=>{
        const reason=note.trim() || reviewReason(manual.status);
        if(manual.batch)await saveChoices(reviewRemaining(rows,choices,reason));
        else await mark(manual.row.student_id,manual.status,reason);
        setManual(null);
      })}/><Notice error>{message}</Notice>
    </Sheet>}
    {photo && <Sheet title="Classroom photo" close={()=>setPhoto(null)}><Evidence {...photo} boxes={boxes} onOpen={()=>{}}/></Sheet>}
  </>;
}
