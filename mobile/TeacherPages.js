import React,{useCallback,useState} from 'react';
import {ActivityIndicator,Pressable,Text,useWindowDimensions,View} from 'react-native';
import {ArrowLeft,ArrowRight,BookOpen,Camera,Check,Clock,Download,School} from 'lucide-react-native';
import * as FS from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import {api,request,sessionPath} from './api';
import {useResource} from './resources';
import {Badge,Button,colors,Notice,PageHeading,Photo,Row,Sheet,SoftIcon,styles} from './ui';

const metricColors=[['#2e7059','#dfefe5'],['#366b91','#e2edf8'],['#925539','#f7e7db'],['#73568f','#eee5f5']];

export const formatDate=(date,options={dateStyle:'medium'})=>new Date(date).toLocaleDateString('en-IN',options);
export const periodsLabel=periods=>periods+' period'+(periods===1?'':'s');

export function Dashboard({user,assignments,sessions,onCapture,onHistory,onSession}) {
  const {width}=useWindowDimensions();
  const data=sessions?.data || [];
  const confirmed=data.filter(session=>session.status==='confirmed').length;
  const stats=[
    ['Assigned subjects',assignments.length,BookOpen,'Ready for attendance'],
    ['Classes',new Set(assignments.map(item=>item.class_id)).size,School,'Your assigned classrooms'],
    ['Finalized sessions',sessions?.data?confirmed:'—',Check,'Safely saved attendance'],
    ['In review',sessions?.data?data.length-confirmed:'—',Clock,'Awaiting your confirmation'],
  ];
  return <>
    <PageHeading title={'Welcome back, '+user.name.split(' ')[0]} description="Your teaching activity, at a glance."/>
    <View style={[styles.card,{backgroundColor:colors.soft,padding:20}]}>
      <Text style={styles.eyebrow}>Ready for your next class</Text>
      <Text style={[styles.heading,{fontSize:23}]}>Capture now. Sync later.</Text>
      <Text style={styles.muted}>Your photos are encrypted and saved on this device before upload.</Text>
      <Button label="Take attendance" icon={Camera} kind="primary" onPress={()=>onCapture()}/>
    </View>
    {sessions?.error && !sessions.cached && <Notice>Recent activity is unavailable. You can still capture your cached classes.</Notice>}
    <View style={{flexDirection:'row',flexWrap:'wrap',gap:10}}>
      {stats.map(([label,value,Icon,detail],index)=>{
        const [ink,wash]=metricColors[index];
        return <View key={label} style={[styles.card,{flexBasis:width>700?'22%':'46%',flexGrow:1,backgroundColor:wash,borderColor:wash}]}>
        <View style={styles.row}><Text style={[styles.muted,styles.fill,{color:ink}]}>{label}</Text><Icon color={ink} size={17}/></View>
        <Text style={[styles.heading,{fontSize:29,color:ink}]}>{String(value).padStart(typeof value==='number'?2:1,'0')}</Text><Text style={[styles.muted,{paddingTop:7,borderTopWidth:1,borderColor:'#ffffffa0'}]}>{detail}</Text>
      </View>;})}
    </View>
    <View style={styles.card}>
      <View style={styles.row}><View style={styles.fill}><Text style={styles.heading}>Your subjects</Text><Text style={styles.muted}>Everything you teach, in one place.</Text></View><SoftIcon icon={BookOpen}/></View>
      {assignments.map(item=><Row key={item.id} icon={BookOpen} title={item.subject_name} description={item.subject_code+' · '+item.class_name} onPress={()=>onCapture(item.id)}><ArrowRight size={18} color={colors.green}/></Row>)}
      {!assignments.length && <Text style={styles.muted}>No subjects assigned yet. Your class teacher can assign your teaching subjects.</Text>}
    </View>
    <View style={styles.card}>
      <View style={styles.row}><View style={styles.fill}><Text style={styles.heading}>Recent sessions</Text><Text style={styles.muted}>Your latest attendance activity.</Text></View><Button kind="text" label="View all" icon={ArrowRight} onPress={onHistory}/></View>
      {data.slice(0,5).map(item=><Row key={item.session_id} icon={Clock} title={item.subject_name} description={formatDate(item.date,{day:'numeric',month:'short'})+' · '+item.class_name} onPress={()=>onSession(item.session_id)}><Badge tone={item.status==='confirmed'?'green':'amber'}>{item.status==='confirmed'?'Finalized':'In review'}</Badge></Row>)}
      {!data.length && <><Text style={styles.label}>Your next lecture starts here</Text><Text style={styles.muted}>Capture your first class to see your activity.</Text><Button label="Take attendance" onPress={()=>onCapture()}/></>}
    </View>
  </>;
}

export function SessionHistory({owner,online,sessions,selected,onSelect,onResume,refresh}) {
  const load=useCallback(()=>api(sessionPath(selected)),[selected]);
  const [session,reload]=useResource(owner,selected?'session:'+selected:null,load,online);
  const [message,setMessage]=useState('');
  const [sending,setSending]=useState(false);
  const [photo,setPhoto]=useState(null);
  const detail=session?.data;
  async function perform(action) {
    setSending(true);setMessage('');
    try {await action();}catch(error){setMessage(error.message);}finally{setSending(false);}
  }
  async function exportCsv() {
    if(!online)return;
    if(!await Sharing.isAvailableAsync())throw Error('File sharing is unavailable on this device.');
    const path=FS.cacheDirectory+selected+'.csv';
    try {
      const response=await request(sessionPath(selected)+'/export');
      if(!response.ok)throw Error('Could not export attendance. Sign in and try again.');
      await FS.writeAsStringAsync(path,await response.text());
      await Sharing.shareAsync(path,{mimeType:'text/csv',dialogTitle:'Export attendance CSV',UTI:'public.comma-separated-values-text'});
    } finally {await FS.deleteAsync(path,{idempotent:true});}
  }
  const present=detail?.students?.filter(student=>student.status==='present') || [];
  const absent=detail?.students?.filter(student=>student.status!=='present') || [];
  return <>
    <PageHeading title="Session history" description="Your saved lectures and finalized attendance."/>
    <Notice error>{message}</Notice>
    {selected ? <>
      <View style={[styles.row,{justifyContent:'space-between'}]}><Button label="Back" icon={ArrowLeft} onPress={()=>{setMessage('');onSelect(null);}}/>{detail?.status==='confirmed' && <Button label="Export CSV" icon={Download} kind="primary" disabled={!online || sending} onPress={()=>perform(exportCsv)}/>}</View>
      {!session && <ActivityIndicator color={colors.green}/>}
      {session?.error && <><Notice error={!detail}>{detail?'Showing saved session details.':session.error.message}</Notice>{online && <Button label="Refresh session" onPress={reload}/>}</>}
      {!online && session && !detail && <Notice>This session’s details haven’t been saved to this device. Open it when you’re online.</Notice>}
      {detail && <View style={styles.card}>
        <Text style={styles.heading}>{detail.status==='active'?'Attendance still needs review':detail.session_id}</Text>
        <Text style={styles.muted}>{detail.status==='active'?detail.session_id+' · '+detail.photos.length+' saved classroom photos. No attendance has been finalized.':new Date(detail.date).toLocaleString()+' · '+periodsLabel(detail.periods)}</Text>
        {detail.status==='active'?<Button label="Resume review" kind="primary" disabled={!online || sending} onPress={()=>perform(()=>onResume(detail))}/>:<Badge>Confirmed</Badge>}
      </View>}
      {detail?.status==='confirmed' && <>
        {detail.photos.map((item,index)=><Pressable key={item.id} accessibilityRole="button" onPress={()=>setPhoto(item)} style={styles.card}><Text style={styles.heading}>Class photo {index+1}</Text><Photo url={item.annotated_url || item.url} style={{width:'100%',height:210}} resizeMode="contain"/></Pressable>)}
        <View style={[styles.card,styles.row]}><Badge>{present.length} present</Badge><Badge tone="danger">{absent.length} absent</Badge></View>
        {[[present,'Present'],[absent,'Absent']].map(([students,label])=>students.length>0 && <View key={label} style={styles.card}>
          <Text style={styles.heading}>{label}</Text>
          {students.map(student=><View key={student.student_id} style={[styles.line,styles.stack]}>
            <Row title={student.name} description={student.roll_no}>
              {label==='Present' && <Badge>{student.method==='manual'?'Manual':'Auto'}</Badge>}
            </Row>
            {student.no_longer_enrolled && <Badge>No longer enrolled</Badge>}
            {!!student.confidence && <Text style={styles.muted}>Score {student.confidence.toFixed(3)}</Text>}
            {!!student.manual_reason && <Text style={styles.muted}>Reason{' '}{student.manual_reason}</Text>}
            <View style={styles.row}>{[[student.enrolled_photo_url,'Enrolled'],[student.crop_url,'Detected']].map(([uri,name])=>uri && <View key={name}><Photo url={uri} label={name} style={{width:70,height:70}}/><Text style={styles.muted}>{name}</Text></View>)}</View>
          </View>)}
        </View>)}
      </>}
    </>:<>
      {!sessions && <ActivityIndicator color={colors.green}/>}
      {sessions?.error && <><Notice error={!sessions.data}>{sessions.data?'Showing saved session history.':sessions.error.message}</Notice>{online && <Button label="Refresh history" onPress={refresh}/>}</>}
      {!online && sessions && !sessions.data && <Notice>No session history has been saved to this device yet.</Notice>}
      {sessions?.data?.length===0 && <View style={styles.card}><Text style={styles.muted}>No sessions yet. Take attendance to create one.</Text></View>}
      {sessions?.data?.map(item=><View key={item.session_id} style={[styles.card,{paddingVertical:4}]}><Row icon={item.status==='confirmed'?Check:Clock} title={item.subject_name+' · '+item.class_name} description={item.session_id+'\n'+formatDate(item.date)+' · '+periodsLabel(item.periods)} onPress={()=>onSelect(item.session_id)}>
        <Badge tone={item.status==='confirmed'?'green':'amber'}>{item.status==='confirmed'?`${item.present_count}/${item.total_students} present`:'In review'}</Badge>
      </Row></View>)}
    </>}
    {photo && <Sheet title="Class photo" close={()=>setPhoto(null)}><Photo url={photo.url} style={{width:'100%',height:350}} resizeMode="contain"/></Sheet>}
  </>;
}
