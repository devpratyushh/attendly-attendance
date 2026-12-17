import React,{useCallback,useEffect,useRef,useState} from 'react';
import {ActivityIndicator,Alert,AppState,BackHandler,Linking,Pressable,RefreshControl,ScrollView,StatusBar,Text,View} from 'react-native';
import {SafeAreaProvider,SafeAreaView} from 'react-native-safe-area-context';
import {BookOpen,Camera,ChevronDown,Clock,Grid2X2,KeyRound,LogOut,ScanFace,Search,Shield,Users} from 'lucide-react-native';
import {useNetInfo} from '@react-native-community/netinfo';
import {CameraView,useCameraPermissions} from 'expo-camera';
import * as Picker from 'expo-image-picker';
import * as FS from 'expo-file-system/legacy';
import * as Crypto from 'expo-crypto';
import * as Keys from 'expo-secure-store';
import {api,isOnline,json,listAssignments,listRoster,listSessions,origin,sessionPath,sync} from './api';
import {cacheResource,savedClassCount,useResource} from './resources';
import Management,{managementPages,Profile} from './Management';
import Review from './Review';
import OnlinePortal from './OnlinePortal';
import StudentApp from './StudentApp';
import ConnectionStatus,{useConnectionStatus} from './ConnectionStatus';
import {Dashboard,formatDate,periodsLabel,SessionHistory} from './TeacherPages';
import {Avatar,Badge,Button,ConnectionContext,colors,Field,Notice,PageHeading,Photo,Row,Select,Sheet,SoftIcon,styles} from './ui';
import {store,transaction} from './storage';

const mainNav=[['overview','Home',Grid2X2,'Overview'],['attendance','Capture',Camera,'Take attendance'],['history','History',Clock,'Session history']];
const periodsOptions=[1,2,3,4].map(value=>({value,label:periodsLabel(value)}));
const captureModes=[['single','Single Shot','One clear classroom photo'],['panorama','3-Shot Panorama','Left, center, and right views']];
const slots=['Left','Center','Right'];
const empty=[];
const identityKey='workspace';

export default function App() {
  return <SafeAreaProvider>{process.env.EXPO_PUBLIC_ATTENDLY_VARIANT==='student'?<StudentApp/>:<Workspace/>}</SafeAreaProvider>;
}

function Workspace() {
  const [profile,setProfile]=useState(null),[legacyAssignments,setLegacyAssignments]=useState(null);
  const [onlinePortal,setOnlinePortal]=useState(null);
  const closePortal=useCallback(()=>setOnlinePortal(null),[]);
  const [showPassword,setShowPassword]=useState(false);
  const [name,setName]=useState(''),[password,setPassword]=useState(''),[booting,setBooting]=useState(true);
  const [page,setPage]=useState('overview'),[assignment,setAssignment]=useState(null),[selectedSession,setSelectedSession]=useState(null);
  const [periods,setPeriods]=useState(1),[mode,setMode]=useState('single'),[dialog,setDialog]=useState(null);
  const [reviewBusy,setReviewBusy]=useState(false);
  const [jobs,setJobs]=useState([]),[draft,setDraft]=useState(null),[review,setReview]=useState(null);
  const [slot,setSlot]=useState(0),[preview,setPreview]=useState(null),[cameraReady,setCameraReady]=useState(false);
  const [message,setMessage]=useState(''),[busy,setBusy]=useState(false),[savedClasses,setSavedClasses]=useState(0),[storageError,setStorageError]=useState('');
  const [permission,askPermission]=useCameraPermissions();
  const [query,setQuery]=useState(''),[currentPassword,setCurrentPassword]=useState(''),[newPassword,setNewPassword]=useState('');
  const camera=useRef(null),lock=useRef(false),content=useRef(null);
  const online=isOnline(useNetInfo());
  const connectionStatus=useConnectionStatus();
  const owner=profile?.id;
  const manager=Boolean(profile?.managed_class_ids?.length);
  const role=manager?'Teacher · Class in-charge':'Teacher';
  const [assignmentResource,refreshAssignments]=useResource(owner,'assignments',listAssignments,online);
  const assignments=assignmentResource?.data || legacyAssignments || empty;
  const selected=assignments.find(item=>item.id===assignment) || assignments[0];
  const classId=selected?.class_id;
  const loadRoster=useCallback(()=>listRoster(classId),[classId]);
  const [roster,refreshRoster]=useResource(owner,classId?'roster:'+classId:null,loadRoster,online);
  const [sessions,refreshSessions]=useResource(owner,'sessions',listSessions,online);

  const refreshJobs=useCallback(async who=>{
    if(who)setJobs(await (await store()).getAllAsync('SELECT * FROM jobs WHERE owner=? ORDER BY captured DESC',who));
  },[]);

  async function run(action) {
    if(lock.current)return;
    lock.current=true;setBusy(true);setMessage('');
    try {await action();}catch(error){setMessage(error.message);}finally{lock.current=false;setBusy(false);}
  }

  useEffect(()=>{
    (async()=>{
      try {
        const saved=JSON.parse(await Keys.getItemAsync(identityKey) || 'null');
        if(!saved || saved.origin && saved.origin!==origin)return;
        if(Date.now()>=saved.until){await Keys.deleteItemAsync(identityKey);return;}
        try {
          const user=await api('/api/auth/me');
          if(user.id!==saved.user.id || user.role!=='teacher')return;
          saved.user=user;
        }catch(error){
          if(error.status===401){await Keys.deleteItemAsync(identityKey);return;}
        }
        setProfile(saved.user);setLegacyAssignments(saved.classes || null);
        await refreshJobs(saved.user.id);
      } catch(error){setMessage(error.message);}
      finally{setBooting(false);}
    })();
  },[refreshJobs]);

  useEffect(()=>{
    if(!owner || !assignmentResource?.data)return;
    let active=true;
    const data=assignmentResource.data;
    const update=async()=>{
      try {
        if(active)setSavedClasses(await savedClassCount(owner,data));
        if(online && !assignmentResource.cached) {
          for(const id of new Set(data.map(item=>item.class_id))){
            if(!active)return;
            try{await cacheResource(owner,'roster:'+id,await listRoster(id));}catch{/* Retain any saved roster. */}
          }
          if(active)setSavedClasses(await savedClassCount(owner,data));
        }
      }catch(error){if(active)setStorageError(error.message);}
    };
    update();
    return ()=>{active=false;};
  },[owner,assignmentResource,online]);

  const syncPending=useCallback(async()=>{
    const db=await store();
    const pending=await db.getAllAsync("SELECT jobs.* FROM jobs LEFT JOIN reviews ON jobs.id=reviews.job WHERE owner=? AND (state='queued' OR (state='review' AND confirmation IS NOT NULL)) ORDER BY captured",owner);
    let failure;
    for(const job of pending){
      try{await sync(job);}catch(error){failure ||= error;if(error.status===401)break;}
    }
    await refreshJobs(owner);
    if(pending.length)refreshSessions();
    if(failure)throw failure;
  },[owner,refreshJobs,refreshSessions]);

  useEffect(()=>{
    if(!owner || !online || draft || review || busy || reviewBusy)return;
    const retry=async()=>{
      if(AppState.currentState!=='active' || lock.current)return;
      lock.current=true;
      try{await syncPending();}catch(error){
        if(error.status===401)setMessage('Sign in again to sync the captures saved on this device.');
      }finally{lock.current=false;}
    };
    retry();
    const timer=setInterval(retry,30000);
    const sub=AppState.addEventListener('change',state=>{if(state==='active')retry();});
    return ()=>{clearInterval(timer);sub.remove();};
  },[owner,online,draft,review,busy,reviewBusy,syncPending]);

  function navigate(next) {
    setPage(next);setDialog(null);setSelectedSession(null);setDraft(null);setReview(null);setMessage('');
    content.current?.scrollTo({y:0,animated:false});
  }
  useEffect(()=>{
    if(!profile)return;
    const subscription=BackHandler.addEventListener('hardwareBackPress',()=>{
      if(busy || reviewBusy)return true;
      if(draft || review){setDraft(null);setReview(null);return true;}
      if(selectedSession){setSelectedSession(null);return true;}
      if(page!=='overview'){navigate('overview');return true;}
      return false;
    });
    return ()=>subscription.remove();
  },[profile,page,draft,review,selectedSession,busy,reviewBusy]);

  function openCapture(id) {
    if(id)setAssignment(id);
    navigate('attendance');
  }
  function openSession(id) {
    navigate('history');setSelectedSession(id);
  }
  async function login(){
    if(!online)return;
    const user=await api('/api/auth/login',json('POST',{username:name.trim(),password,portal:'teacher'}));
    if(user.role!=='teacher')throw Error('This app is for teacher accounts.');
    await Keys.setItemAsync(identityKey,JSON.stringify({user,until:Date.now()+12*3600000,origin}));
    setLegacyAssignments(null);setProfile(user);setPassword('');setShowPassword(false);navigate('overview');
    await refreshJobs(user.id);
  }
  async function clearIdentity(){
    await Keys.deleteItemAsync(identityKey);
    setProfile(null);setLegacyAssignments(null);setAssignment(null);setJobs([]);setSavedClasses(0);setStorageError('');
    setCurrentPassword('');setNewPassword('');navigate('overview');
  }
  async function logout(){
    if(!online)return;
    try {await api('/api/auth/logout',{method:'POST'});}
    catch(error){if(error.status!==401)throw error;}
    await clearIdentity();
  }
  async function changePassword(){
    if(!online)return;
    await api('/api/auth/password',json('POST',{current_password:currentPassword,new_password:newPassword}));
    await clearIdentity();setMessage('Password updated. Sign in again.');
  }
  async function start(){
    const job={id:Crypto.randomUUID(),owner,assignment:selected.id,periods,mode,captured:new Date().toISOString(),state:'draft'};
    await (await store()).runAsync('INSERT INTO jobs(id,owner,assignment,periods,mode,captured,state) VALUES(?,?,?,?,?,?,?)',job.id,owner,job.assignment,periods,mode,job.captured,job.state);
    await selectSlot(job,0);
    await refreshJobs(owner);
  }
  async function selectSlot(job,index){
    const row=await (await store()).getFirstAsync('SELECT jpeg FROM frames WHERE job=? AND slot=?',job.id,index);
    setCameraReady(false);setDraft(job);setSlot(index);setPreview(row?.jpeg || null);
  }
  async function save(base64){
    if(!base64)throw Error('Image unavailable. Please retake.');
    if(!draft.extra)await (await store()).runAsync('INSERT OR REPLACE INTO frames(job,slot,jpeg) VALUES(?,?,?)',draft.id,slot,base64);
    setPreview(base64);
  }
  async function capture(){
    if(!camera.current || !cameraReady)return;
    const photo=await camera.current.takePictureAsync({quality:0.9,base64:true});
    try{await save(photo.base64);}finally{await FS.deleteAsync(photo.uri,{idempotent:true});}
  }
  async function importPhoto(){
    const result=await Picker.launchImageLibraryAsync({mediaTypes:['images'],base64:true,quality:0.9});
    if(!result.canceled)await save(result.assets[0].base64);
  }
  async function showOfflineSaved() {
    navigate('overview');
    setDialog('offlineSaved');
  }
  async function saveAndSync(){
    const db=await store();
    if(draft.extra && !preview)throw Error('Capture or import another view first.');
    if(!draft.extra){
      const count=await db.getFirstAsync('SELECT COUNT(*) AS n FROM frames WHERE job=?',draft.id);
      if(count.n!==(draft.mode==='single'?1:3))throw Error('Capture each view first.');
    }
    await transaction(async connection=>{
      if(draft.extra)await connection.runAsync('INSERT INTO frames(job,slot,jpeg) VALUES(?,?,?)',draft.id,slot,preview);
      await connection.runAsync("UPDATE jobs SET state='queued' WHERE id=?",draft.id);
    });
    setDraft(null);setReview(null);
    await refreshJobs(owner);
    if(online)await syncAndReview(draft);
    else await showOfflineSaved();
  }
  async function syncAndReview(job) {
    try {
      const id=await sync(job);
      const updated=await (await store()).getFirstAsync('SELECT * FROM jobs WHERE id=? AND owner=?',job.id,owner);
      if(updated?.state==='review')setReview(updated);
      else if(!updated)openSession(id);
    }catch(error){
      if(error.connectionUnavailable)await showOfflineSaved();
      else setMessage('Capture saved on this device. '+error.message);
    }
    finally{await refreshJobs(owner);refreshSessions();}
  }
  async function openJob(job){
    setAssignment(job.assignment);navigate('attendance');
    if(job.state==='draft')await selectSlot(job,0);
    else if(job.state==='review')setReview(job);
    else await syncAndReview(job);
  }
  async function resumeSession(session) {
    if(!online)return;
    const db=await store();
    let job=await db.getFirstAsync('SELECT * FROM jobs WHERE owner=? AND session=?',owner,session.session_id);
    if(!job) {
      const analysis=await api(sessionPath(session.session_id)+'/analysis');
      job={id:Crypto.randomUUID(),owner,assignment:session.assignment_id,session:session.session_id,periods:session.periods,mode:session.capture_mode,captured:session.date,state:'review'};
      await transaction(async connection=>{
        await connection.runAsync('INSERT INTO jobs(id,owner,assignment,periods,mode,captured,session,state) VALUES(?,?,?,?,?,?,?,?)',job.id,owner,job.assignment,job.periods,job.mode,job.captured,job.session,job.state);
        await connection.runAsync("INSERT INTO reviews(job,analysis,overrides) VALUES(?,?,'{}')",job.id,JSON.stringify(analysis));
      });
      await refreshJobs(owner);
    }
    await openJob(job);
  }
  async function addView() {
    const last=await (await store()).getFirstAsync('SELECT MAX(slot) AS slot FROM frames WHERE job=?',review.id);
    await selectSlot({...review,extra:true},(last.slot ?? -1)+1);
  }
  async function discard(job) {
    await transaction(async connection=>{
      await connection.runAsync('DELETE FROM reviews WHERE job=?',job.id);
      await connection.runAsync('DELETE FROM frames WHERE job=?',job.id);
      await connection.runAsync('DELETE FROM jobs WHERE id=? AND owner=?',job.id,owner);
    });
    await refreshJobs(owner);
  }

  const title=mainNav.find(([id])=>page===id)?.[3] || managementPages.find(([id])=>page===id)?.[1];
  const pending=jobs.length;
  const classCount=new Set(assignments.map(item=>item.class_id)).size;
  const available=Boolean(assignmentResource?.data || legacyAssignments) && savedClasses===classCount;
  const activeAssignment=assignments.find(item=>item.id===(draft || review)?.assignment) || selected;
  const onlineOnlyPage=managementPages.some(([id])=>id===page);
  const onlineOnlyDialog=['search','manage','account','profile','password'].includes(dialog);
  const navigation=[...mainNav.map(([id,,Icon,label])=>[id,label,Icon]),...(manager && online?managementPages:[])];

  useEffect(()=>{
    if(online)return;
    if(onlineOnlyPage)setPage('overview');
    if(onlineOnlyDialog){
      setDialog(null);
      setCurrentPassword('');
      setNewPassword('');
    }
  },[online,onlineOnlyPage,onlineOnlyDialog]);
  const refresh=()=>{refreshAssignments();refreshRoster();refreshSessions();if(online)run(syncPending);};

  if(!profile && onlinePortal)return <OnlinePortal role={onlinePortal} close={closePortal} online={online} status={connectionStatus}/>;
  return <ConnectionContext.Provider value={online}><SafeAreaView style={{flex:1,backgroundColor:colors.background}}>
    <StatusBar barStyle="dark-content"/>
    <ConnectionStatus status={connectionStatus}/>
    {booting?<ActivityIndicator style={{flex:1}} color={colors.green}/>:!profile?
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{padding:24,flexGrow:1,justifyContent:'center'}}>
        <View style={[styles.card,{padding:22,width:'100%',maxWidth:440,alignSelf:'center'}]}>
          <View style={styles.row}><SoftIcon icon={ScanFace}/><Text style={styles.heading}>Attendly</Text></View>
          <Text style={styles.eyebrow}>Your school workspace</Text><Text style={styles.title}>Welcome back.</Text>
          <Text style={styles.muted}>{online?'Sign in to your teacher account to continue.':'Connect to the internet to sign in.'}</Text>
          <Field label="Username" autoCapitalize="none" autoCorrect={false} autoComplete="username" placeholder="Enter your username" value={name} onChangeText={setName}/>
          <Field label="Password" autoComplete="current-password" placeholder="Enter your password" secureTextEntry={!showPassword} value={password} onChangeText={setPassword} onSubmitEditing={()=>{if(name.trim() && password)run(login);}}/>
          <Button label={showPassword?'Hide password':'Show password'} kind="text" onPress={()=>setShowPassword(!showPassword)}/>
          <Notice error>{message}</Notice>
          <Button label={busy?'Signing in…':'Sign in'} kind="primary" disabled={!online || busy || !name.trim() || !password} onPress={()=>run(login)}/>
          <View style={styles.wrap}>
            <Button label="Student portal" onPress={()=>setOnlinePortal('student')}/>
            <Button label="Admin portal" onPress={()=>setOnlinePortal('admin')}/>
          </View>
          <Text style={styles.muted}>Accounts are provided by your school. Need access? Contact your class teacher or admin.</Text>
        </View>
      </ScrollView>:
      <>
        <View style={[styles.row,{paddingHorizontal:16,minHeight:62,borderBottomWidth:1,borderColor:colors.border}]}>
          <View style={{width:7,height:7,borderRadius:4,backgroundColor:colors.green}}/><Text style={styles.muted}>Teacher portal</Text><Text style={styles.muted}>/</Text><Text numberOfLines={1} style={[styles.label,styles.fill]}>{title}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Find a page" disabled={!online || busy || reviewBusy} hitSlop={8} onPress={()=>{setQuery('');setDialog('search');}}><Search size={20} color={online?colors.muted:'#a3aba6'}/></Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Account menu" disabled={!online || busy || reviewBusy} style={{opacity:online?1:0.45}} onPress={()=>setDialog('account')}><Avatar person={profile}/></Pressable>
        </View>
        <ScrollView ref={content} keyboardShouldPersistTaps="handled" refreshControl={online && !draft && !review?<RefreshControl refreshing={busy} onRefresh={refresh}/>:undefined} contentContainerStyle={{padding:16,paddingBottom:24,gap:14,width:'100%',maxWidth:920,alignSelf:'center'}}>
          <View style={[styles.card,styles.row,{backgroundColor:online?colors.tint:'#fff7e8',padding:13}]}>
            <Shield size={20} color={colors.green}/><View style={styles.fill}>
              <Text style={styles.label}>{storageError?'Storage needs attention':!online?'You’re offline':available?'Available offline':'Preparing this device'}</Text>
              <Text style={styles.muted}>{storageError || savedClasses+'/'+classCount+' classes saved · '+pending+' pending capture'+(pending===1?'':'s')+'. '+(online?'Recognition and confirmation need the server.':'You can take attendance and view saved history.')}</Text>
            </View>{pending>0 && <Badge>{pending}</Badge>}
          </View>
          <Notice error>{message}</Notice>
          {page==='overview' && <><Notice error>{assignmentResource?.error && !assignments.length?assignmentResource.error.message:null}</Notice><Dashboard user={profile} assignments={assignments} sessions={sessions} onCapture={openCapture} onHistory={()=>navigate('history')} onSession={openSession}/></>}
          {page==='history' && <SessionHistory owner={owner} online={online} sessions={sessions} selected={selectedSession} onSelect={id=>{setSelectedSession(id);content.current?.scrollTo({y:0,animated:false});}} onResume={session=>run(()=>resumeSession(session))} refresh={refreshSessions}/>}
          {page==='attendance' && <>
            <PageHeading title="Take attendance" description="A clear photo. A quick review. Back to teaching."/>
            {(selected || activeAssignment) && <View style={[styles.card,{backgroundColor:'#f0f5fb',borderColor:'#dfe8f1',padding:18}]}>
              {draft || review?<Row icon={BookOpen} title="Subject & class" description={activeAssignment?.subject_name+' · '+activeAssignment?.class_name}/>:<Select label="Subject & class" options={assignments.map(item=>({value:item.id,label:item.subject_name+' · '+item.subject_code+' · '+item.class_name}))} value={selected?.id} onChange={setAssignment}/>}
              {!draft && !review && !!roster?.data && <View style={[styles.row,{alignSelf:'flex-start',backgroundColor:colors.white,borderRadius:20,paddingVertical:8,paddingHorizontal:12}]}><Users size={16} color="#366b91"/><Text style={[styles.muted,{color:'#366b91'}]}>{roster.data.length} students</Text></View>}
            </View>}
            {draft?<View style={styles.card}>
              <Text style={styles.heading}>{draft.extra?'Capture another view':draft.mode==='single'?'Classroom photo':slots[slot]+' view'}</Text>
              {draft.mode==='panorama' && !draft.extra && <View style={styles.wrap}>{slots.map((item,index)=><Button key={item} label={item} kind={slot===index?'primary':'secondary'} disabled={busy} onPress={()=>run(()=>selectSlot(draft,index))}/>)}</View>}
              {preview?<Photo url={'data:image/jpeg;base64,'+preview} resizeMode="contain" style={{height:300,width:'100%',backgroundColor:colors.background}}/>:permission?.granted?<CameraView ref={camera} facing="back" style={{height:300}} onCameraReady={()=>setCameraReady(true)} onMountError={error=>setMessage(error.message)}/>:permission?.canAskAgain===false?<View style={styles.stack}>
                <Text style={styles.muted}>Camera access is off. Enable it in your phone settings, or choose a classroom photo from your gallery.</Text>
                <Button label="Open app settings" icon={Camera} onPress={()=>run(()=>Linking.openSettings())}/>
              </View>:<Button label="Allow camera" icon={Camera} onPress={askPermission}/>}
              <View style={styles.wrap}>
                {preview?<Button label="Retake" disabled={busy} onPress={()=>{setCameraReady(false);setPreview(null);}}/>:<Button label="Capture" icon={Camera} kind="primary" disabled={busy || !cameraReady} onPress={()=>run(capture)}/>}
                <Button label="Import photo" disabled={busy} onPress={()=>run(importPhoto)}/>
              </View>
              <Button label={online?'Save attendance':'Save offline'} kind="primary" disabled={busy} onPress={()=>run(saveAndSync)}/>
              <Button label={draft.extra?'Back to review':'Return to saved captures'} disabled={busy} onPress={()=>setDraft(null)}/>
            </View>:review?<Review key={review.id} job={review} close={()=>setReview(null)} confirmed={id=>{openSession(id);refreshJobs(owner).catch(error=>setMessage(error.message));refreshSessions();}} onCaptureMore={addView} onBusy={setReviewBusy} online={online} onOfflineSaved={showOfflineSaved}/>:
              <>
                {assignmentResource?.error && !selected && <Notice error>{assignmentResource.error.message}</Notice>}
                {roster?.error && !roster.data && <Notice error>{roster.error.message}</Notice>}
                {selected && !roster && <ActivityIndicator color={colors.green}/>}
                {selected && roster?.data?.length===0 && <Notice>This class is waiting for its students. Ask your class teacher to add students before taking attendance.</Notice>}
                {!selected && assignmentResource && !assignmentResource.error && <Notice>Your subjects will appear here once they are assigned.</Notice>}
                {!!roster?.data?.length && <View style={[styles.card,{paddingVertical:25,paddingHorizontal:20,backgroundColor:'#fffbf4',borderColor:'#eddfc9'}]}>
                  <View style={{alignItems:'center',gap:14,marginBottom:10}}>
                    <View style={{padding:7,borderRadius:28,backgroundColor:'#fcf1e4'}}><View style={{width:70,height:70,borderRadius:20,backgroundColor:'#f7e5d2',alignItems:'center',justifyContent:'center'}}><Camera color="#925539" size={30}/></View></View><Text style={styles.heading}>Take attendance</Text><Text style={[styles.muted,{textAlign:'center'}]}>One clear classroom photo is enough for confident matches. Unclear identities and missing detections need your review.</Text></View>
                  <Select label="Number of periods (maximum 4)" options={periodsOptions} value={periods} onChange={setPeriods}/>
                  <View style={[styles.row,{gap:1,marginTop:10}]}><Button label="Take Attendance" style={[styles.fill,{minHeight:54,borderTopRightRadius:0,borderBottomRightRadius:0}]} icon={Camera} kind="primary" disabled={busy} onPress={()=>run(start)}/><Button label="Choose capture mode" iconOnly icon={ChevronDown} kind="primary" style={{minHeight:54,borderTopLeftRadius:0,borderBottomLeftRadius:0}} onPress={()=>setDialog('modes')}/></View>
                  <Text style={[styles.muted,{textAlign:'center'}]}>{captureModes.find(([id])=>id===mode)?.[1]} · private capture · offline ready</Text>
                </View>}
                <View style={[styles.card,{backgroundColor:'#f3f7fc',borderColor:'#dfe7f2',padding:20}]}>
                  <Text style={styles.heading}>On this device</Text>
                  {jobs.some(job=>job.state==='queued') && <Text style={styles.muted}>Saved sessions upload automatically when you’re back online.</Text>}
                  {!jobs.length && <Text style={styles.muted}>No captures waiting on this device.</Text>}
                  {jobs.map(job=><View key={job.id} style={styles.stack}>
                    <Row title={assignments.find(item=>item.id===job.assignment)?.subject_name || 'Classroom capture'} description={formatDate(job.captured)+' · '+periodsLabel(job.periods)}>
                      <Badge tone={job.state==='review'?'green':'amber'}>{job.state==='draft'?'Draft':job.state==='review'?'In review':online?'Waiting to upload':'Saved offline'}</Badge>
                    </Row>
                    <View style={styles.wrap}>
                      {(job.state!=='queued' || online) && <Button label={job.state==='queued'?'Upload now':job.state==='draft'?'Continue capture':'Review attendance'} disabled={busy} onPress={()=>run(()=>openJob(job))}/>}
                      {job.state!=='review' && <Button label="Discard capture" kind="danger" disabled={busy} onPress={()=>Alert.alert('Discard saved capture?','This removes the saved photos from this device.',[{text:'Cancel',style:'cancel'},{text:'Discard',style:'destructive',onPress:()=>run(()=>discard(job))}])}/>}
                    </View>
                  </View>)}
                </View>
              </>}
          </>}
          {online && manager && onlineOnlyPage && <Management key={page} user={profile} page={page}/>}
        </ScrollView>
        <View style={[styles.row,{gap:4,padding:8,borderTopWidth:1,borderColor:colors.border,backgroundColor:colors.white}]}>
          {[...mainNav,...(manager?[['manage','Manage',Grid2X2]]:[])].map(([id,label,Icon])=>{
            const active=page===id || (id==='manage' && managementPages.some(([key])=>key===page));
            const offlineDisabled=id==='manage' && !online;
            const disabled=busy || reviewBusy || offlineDisabled;
            return <Pressable key={id} accessibilityRole="tab" accessibilityLabel={id==='attendance' && pending ? label+', '+pending+' saved on this device' : label} accessibilityState={{selected:active,disabled}} disabled={disabled} onPress={()=>id==='manage'?setDialog('manage'):navigate(id)} style={{flex:1,alignItems:'center',justifyContent:'center',minHeight:52,borderRadius:14,gap:5,opacity:offlineDisabled?0.45:1,backgroundColor:active?colors.tint:colors.white}}>
              <View><Icon size={22} color={active?colors.green:colors.muted}/>
                {id==='attendance' && pending>0 && <View style={{position:'absolute',top:-3,right:-5,width:10,height:10,borderRadius:5,backgroundColor:colors.green,borderWidth:1,borderColor:colors.white}}/>}
              </View><Text style={{fontSize:11,color:active?colors.green:colors.muted,fontWeight:active?'600':'400'}}>{label}</Text>
            </Pressable>;
          })}
        </View>
      </>}
    {profile && dialog && (online || !onlineOnlyDialog) && <Sheet title={{search:'Find a page',manage:'Class management',account:profile.name,profile:'My profile',password:'Change your password',modes:'Choose capture mode',offlineSaved:'Session saved offline'}[dialog]} close={()=>{if(!busy)setDialog(null);}}>
      {dialog==='search' && <>
        <Field label="Search pages" placeholder="Attendance, classes, biometrics…" value={query} onChangeText={setQuery} autoFocus/>
        {!!query && <Button label="Clear search" kind="text" onPress={()=>setQuery('')}/>}
        {navigation.filter(([,label])=>label.toLowerCase().includes(query.trim().toLowerCase())).map(([id,label,Icon])=><Row key={id} title={label} icon={Icon} onPress={()=>navigate(id)}/>)}
        {!navigation.some(([,label])=>label.toLowerCase().includes(query.trim().toLowerCase())) && <Text style={styles.muted}>No pages match “{query.trim()}”.</Text>}
      </>}
      {dialog==='offlineSaved' && <>
        <Text style={styles.muted}>You’re offline. Your session is saved on this device and will upload automatically when your internet connection returns.</Text>
        <Button label="Got it" kind="primary" onPress={()=>setDialog(null)}/>
      </>}
      {dialog==='manage' && managementPages.map(([id,label])=><Row key={id} title={label} onPress={()=>navigate(id)}/>)}
      {dialog==='account' && <>
        <Text style={styles.muted}>{role}</Text><Row icon={Users} title="My profile" onPress={()=>setDialog('profile')}/>
        <Row icon={KeyRound} title="Change password" onPress={()=>{setCurrentPassword('');setNewPassword('');setDialog('password');}}/>
        <Button label="Sign out" icon={LogOut} disabled={busy} onPress={()=>run(logout)}/>
        <Notice error>{message}</Notice>
      </>}
      {dialog==='profile' && <Profile person={profile} role={role}/>}
      {dialog==='password' && <>
        <Text style={styles.muted}>Use at least 8 characters. You’ll sign in again afterward.</Text>
        <Field label="Current password" value={currentPassword} onChangeText={setCurrentPassword} secureTextEntry autoComplete="current-password"/>
        <Field label="New password" value={newPassword} onChangeText={setNewPassword} secureTextEntry autoComplete="new-password"/>
        <Notice error>{message}</Notice>
        <Button label="Update password" kind="primary" disabled={busy || !currentPassword || newPassword.length<8} onPress={()=>run(changePassword)}/>
      </>}
      {dialog==='modes' && captureModes.map(([id,label,description])=><Row key={id} title={label} description={description} onPress={()=>{setMode(id);setDialog(null);}}>{id===mode && <Badge>Selected</Badge>}</Row>)}
    </Sheet>}
  </SafeAreaView></ConnectionContext.Provider>;
}
