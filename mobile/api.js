import {fetch as networkState} from '@react-native-community/netinfo';
import * as FS from 'expo-file-system/legacy';
import {store,transaction} from './storage';
export const origin=(process.env.EXPO_PUBLIC_ATTENDLY_ORIGIN || 'https://attendly.devpratyush.cv').replace(/\/$/,'');
export const isOnline=state=>state.isConnected===true && state.isInternetReachable!==false;

function connectionError(message) {
  return Object.assign(new Error(message),{connectionUnavailable:true});
}

export async function request(path, options={}) {
  if(!isOnline(await networkState()))throw connectionError('You’re offline.');
  return fetch(origin+path,{credentials:'include',...options});
}

export async function api(path, options={}) {
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),options.body instanceof FormData?120000:15000);
  let response;
  try {
    response=await request(path,{signal:controller.signal,...options});
  } catch(error) {
    if(error.connectionUnavailable)throw error;
    throw connectionError(error.name==='AbortError'?'The server took too long to respond.':'Could not connect to the server.');
  } finally {
    clearTimeout(timer);
  }
  if(!response.ok) {
    const body=await response.json().catch(()=>({}));
    const detail=body.detail;
    const unavailable=[502,503,504,530].includes(response.status);
    const fallback=unavailable
      ? 'Attendly is temporarily unavailable. Try again in a minute. If this continues, ask your admin to check the server and tunnel (HTTP '+response.status+').'
      : 'Server returned '+response.status;
    const error=new Error(typeof detail==='string'?detail:Array.isArray(detail)?detail.map(item=>item.msg).join('. '):detail?.message || fallback);
    error.status=response.status;
    throw error;
  }
  return response.json();
}
export function form(values) {
  const body=new FormData();
  for(const [key,value] of Object.entries(values)) body.append(key,String(value));
  return body;
}
export const json=(method,data)=>({method,headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
export const sessionPath=id=>'/api/sessions/'+encodeURIComponent(id);
export const listSessions=()=>api('/api/sessions');
export const listAssignments=()=>api('/api/assignments');
export async function listRoster(classId) {
  const students=await api('/api/students?class_id='+classId);
  return students.map(({photos,profile_photo_url,...student})=>student);
}

export async function sync(job) {
  const db=await store();
  const user=await api('/api/auth/me');
  if(user.id!==job.owner) throw Error('Sign in as the teacher who captured this class.');
  let sid=job.session;
  if(!sid) {
    const session=await api('/api/sessions/create',{method:'POST',body:form({assignment_id:job.assignment,periods:job.periods,capture_mode:job.mode,client_request_id:job.id,captured_at:job.captured})});
    sid=session.session_id;
    await db.runAsync('UPDATE jobs SET session=? WHERE id=?',sid,job.id);
  }
  const frames=await db.getAllAsync('SELECT slot,server_photo_id FROM frames WHERE job=? ORDER BY slot',job.id);
  const receipt=await api(sessionPath(sid));
  const hasReceipt=({slot,server_photo_id})=>receipt.processed_photos?.some(photo=>
    photo.client_photo_id===job.id+'_'+slot || photo.id===server_photo_id);
  if(receipt.status!=='confirmed') {
    for(const row of frames) {
      if(hasReceipt(row))continue;
      const {slot}=row;
      const id=job.id+'_'+slot;
      const frame=await db.getFirstAsync('SELECT jpeg FROM frames WHERE job=? AND slot=?',job.id,slot);
      const uri=FS.cacheDirectory+id+'.jpg';
      let uploaded;
      try {
        await FS.writeAsStringAsync(uri,frame.jpeg,{encoding:FS.EncodingType.Base64});
        const body=form({client_photo_id:id,background:true});
        body.append('photo',{uri,type:'image/jpeg',name:id+'.jpg'});
        uploaded=await api(sessionPath(sid)+'/upload',{method:'POST',body});
      } finally { await FS.deleteAsync(uri,{idempotent:true}); }
      if(uploaded?.job_id){
        const statusPath=sessionPath(sid)+'/photo-jobs/'+uploaded.job_id;
        const deadline=Date.now()+120000;
        while(uploaded.status==='queued' && Date.now()<deadline){
          await new Promise(resolve=>setTimeout(resolve,1500));
          uploaded=await api(statusPath);
        }
      }
      if(!uploaded?.class_photo_id)throw Error('The server has not confirmed processing for this photo yet. Your capture is retained for retry.');
      await db.runAsync('UPDATE frames SET server_photo_id=? WHERE job=? AND slot=?',uploaded.class_photo_id,job.id,slot);
    }
    const analysis=await api(sessionPath(sid)+'/analysis');
    await db.runAsync("INSERT INTO reviews(job,analysis,overrides) VALUES(?,?,'{}') ON CONFLICT(job) DO UPDATE SET analysis=excluded.analysis",job.id,JSON.stringify(analysis));
    await db.runAsync("UPDATE jobs SET state='review' WHERE id=?",job.id);
    const review=await db.getFirstAsync('SELECT confirmation,confirmation_periods FROM reviews WHERE job=?',job.id);
    if(review.confirmation){
      await api('/api/sessions/'+sid+'/confirm',{method:'POST',body:form({records:review.confirmation,periods:review.confirmation_periods ?? job.periods})});
      return sync({...job,session:sid});
    }
  } else {
    if(!frames.every(hasReceipt)) throw Error('Awaiting photo receipts.');
    await transaction(async connection=>{
      await connection.runAsync('DELETE FROM reviews WHERE job=?',job.id);
      await connection.runAsync('DELETE FROM frames WHERE job=?',job.id);
      await connection.runAsync('DELETE FROM jobs WHERE id=?',job.id);
    });
  }
  return sid;
}
