import React,{useCallback,useEffect,useRef,useState} from 'react';
import {ActivityIndicator,Alert,AppState,RefreshControl,ScrollView,Text,View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import * as Keys from 'expo-secure-store';
import {api,json,origin} from './api';
import ConnectionStatus,{useConnectionStatus} from './ConnectionStatus';
import OnlinePortal from './OnlinePortal';
import {store} from './storage';
import {Badge,Button,colors,Field,Notice,Row,styles} from './ui';

const identityKey='student.workspace';
const cacheKey='student.attendance:'+origin;
const offlineAccess=7*24*60*60*1000;

async function deleteAttendance(id){
  const db=await store();
  await db.runAsync('DELETE FROM workspace_cache WHERE owner=? AND key=?',id,cacheKey);
}

export default function StudentApp(){
  const status=useConnectionStatus();
  const online=status==='Online';
  const [identity,setIdentity]=useState(null),[records,setRecords]=useState(null);
  const [username,setUsername]=useState(''),[password,setPassword]=useState(''),[showPassword,setShowPassword]=useState(false);
  const [booting,setBooting]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [portal,setPortal]=useState(false);
  const lock=useRef(false);
  const closePortal=useCallback(()=>setPortal(false),[]);
  async function run(action){
    if(lock.current)return;
    lock.current=true;setBusy(true);setError('');
    try{await action();}catch(failure){setError(failure.message);}finally{lock.current=false;setBusy(false);}
  }
  useEffect(()=>{
    (async()=>{
      try{
        const saved=JSON.parse(await Keys.getItemAsync(identityKey) || 'null');
        if(!saved || saved.origin!==origin)return;
        if(saved.until<=Date.now()){
          await Keys.deleteItemAsync(identityKey);
          await deleteAttendance(saved.id);
          return;
        }
        setIdentity(saved);
        const row=await (await store()).getFirstAsync('SELECT data FROM workspace_cache WHERE owner=? AND key=?',saved.id,cacheKey);
        if(row)setRecords(JSON.parse(row.data));
      }catch{setError('Saved attendance could not be opened. Connect and sign in again to refresh it.');}
      finally{setBooting(false);}
    })();
  },[]);
  async function clear(user){
    setIdentity(null);setRecords(null);setPortal(false);
    await Keys.deleteItemAsync(identityKey);
    await deleteAttendance(user.id);
  }
  async function sync(user){
    try{
      const account=await api('/api/auth/me');
      if(account.id!==user.id || account.role!=='student' || account.roll_no!==user.roll_no){
        await clear(user);
        throw Error('Sign in to your student account again.');
      }
      const data=await api('/api/students/'+encodeURIComponent(user.roll_no)+'/attendance');
      const next={
        updated:Date.now(),total:data.total_periods,attended:data.attended_periods,percentage:data.percentage,
        sessions:data.sessions.map(({session_id,date,periods,status,subject_name})=>({session_id,date,periods,status,subject_name})).reverse(),
      };
      setRecords(next);
      const db=await store();
      await db.runAsync('INSERT OR REPLACE INTO workspace_cache(owner,key,data) VALUES(?,?,?)',user.id,cacheKey,JSON.stringify(next));
    }catch(failure){
      if(failure.status===401){
        if(user.until<=Date.now())await clear(user);
        throw Error('Your sign-in expired. Sign in again to refresh your attendance.');
      }
      if(failure.status===403 || failure.status===404)await clear(user);
      throw failure;
    }
  }
  async function login(){
    const account=await api('/api/auth/login',json('POST',{username:username.trim(),password,portal:'student'}));
    const saved={id:account.id,name:account.name,roll_no:account.roll_no,origin,until:Date.now()+offlineAccess};
    if(identity && identity.id!==saved.id)await clear(identity);
    await Keys.setItemAsync(identityKey,JSON.stringify(saved));
    setIdentity(saved);setPassword('');setShowPassword(false);
    await sync(saved);
  }
  useEffect(()=>{
    if(booting || !identity)return;
    const refresh=()=>{
      if(identity.until<=Date.now())run(()=>clear(identity));
      else if(online)run(()=>sync(identity));
    };
    refresh();
    const subscription=AppState.addEventListener('change',state=>{if(state==='active')refresh();});
    return ()=>subscription.remove();
  },[booting,identity,online]);
  function signOut(){
    Alert.alert('Sign out?','This removes saved attendance from this device.',[
      {text:'Cancel',style:'cancel'},
      {text:'Sign out',style:'destructive',onPress:()=>run(async()=>{
        await clear(identity);
        if(online)await api('/api/auth/logout',{method:'POST'}).catch(()=>{});
      })},
    ]);
  }
  if(portal)return <OnlinePortal role="student" close={closePortal} online={online} status={status} privateSession/>;
  const needsSignIn=!identity || error.startsWith('Your sign-in expired');
  return <SafeAreaView style={{flex:1,backgroundColor:colors.background}}>
    <ConnectionStatus status={status}/>
    {booting?<ActivityIndicator color={colors.green}/>:<ScrollView keyboardShouldPersistTaps="handled"
      refreshControl={online && identity?<RefreshControl refreshing={busy} onRefresh={()=>run(()=>sync(identity))}/>:undefined}
      contentContainerStyle={{padding:16,gap:14,width:'100%',maxWidth:640,alignSelf:'center'}}>
      <Text accessibilityRole="header" style={styles.title}>{identity?'Your attendance':'Attendly Student'}</Text>
      <Notice error>{error}</Notice>
      {needsSignIn && <View style={styles.card}>
        <Text style={styles.muted}>{online?'Sign in with your school account.':'Connect to the internet to sign in. Previously synced records are available on this device for up to seven days after sign-in.'}</Text>
        <Field label="Username" value={username} onChangeText={setUsername} autoComplete="username" autoCapitalize="none" autoCorrect={false}/>
        <Field label="Password" value={password} onChangeText={setPassword} autoComplete="current-password" secureTextEntry={!showPassword}/>
        <Button label={showPassword?'Hide password':'Show password'} kind="text" onPress={()=>setShowPassword(!showPassword)}/>
        <Button label={busy?'Signing in…':'Sign in'} kind="primary" disabled={!online || busy || !username.trim() || !password} onPress={()=>run(login)}/>
      </View>}
      {identity && <>
        <View style={styles.card}>
          <Text style={styles.heading}>{identity.name}</Text>
          {records?<><Text style={styles.title}>{records.total?records.percentage+'%':'—'}</Text>
            <Text style={styles.muted}>{records.attended} of {records.total} periods attended</Text>
            <Text style={styles.muted}>Last synced {new Date(records.updated).toLocaleString()}</Text></>:<Notice>{busy?'Loading attendance…':'No attendance saved on this device. Connect and refresh.'}</Notice>}
          <Button label="Refresh attendance" disabled={!online || busy} onPress={()=>run(()=>sync(identity))}/>
          <Text style={styles.muted}>Photo updates and account settings open the online portal and may ask you to sign in again.</Text>
          <Button label="Photo updates and account settings" disabled={!online || busy} onPress={()=>setPortal(true)}/>
          <Button label="Sign out" disabled={busy} kind="text" onPress={signOut}/>
        </View>
        {records && <View style={styles.card}>
          <Text accessibilityRole="header" style={styles.heading}>Session history</Text>
          {!records.sessions.length && <Text style={styles.muted}>Your confirmed attendance will appear here.</Text>}
          {records.sessions.map(session=><Row key={session.session_id} title={session.subject_name || 'Class session'}
            description={new Date(session.date).toLocaleDateString()+' · '+session.periods+' period'+(session.periods===1?'':'s')}>
            <Badge tone={session.status==='present'?'green':'amber'}>{session.status==='present'?'Present':'Absent'}</Badge>
          </Row>)}
        </View>}
      </>}
    </ScrollView>}
  </SafeAreaView>;
}
