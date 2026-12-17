import { useEffect, useState } from 'react';
import { offlineModules, readWorkspace, triggerSync } from '../offline/client';
import Icon from './Icon';

export default function DeviceStatus({ owner }) {
  const [status,setStatus]=useState({online:navigator.onLine,ready:false,pending:0,classes:0,total:0});
  const [error,setError]=useState('');
  useEffect(()=>{
    let active=true;
    const refresh=async()=>{
      try {
        let shell=false;
        if(navigator.serviceWorker?.controller){
          shell=await new Promise(resolve=>{
            const channel=new MessageChannel();
            const timer=setTimeout(()=>{channel.port1.close();resolve(false);},2000);
            channel.port1.onmessage=event=>{clearTimeout(timer);channel.port1.close();resolve(event.data.ready===true);};
            navigator.serviceWorker.controller.postMessage('OFFLINE_STATUS',[channel.port2]);
          });
        }
        const {store}=await offlineModules();
        const assignments=await readWorkspace(owner,'assignments');
        const ids=[...new Set((assignments || []).map(item=>item.class_id))];
        const rosters=await Promise.all(ids.map(id=>readWorkspace(owner,`roster:${id}`)));
        const jobs=await store.jobs(owner);
        if(active)setStatus({online:navigator.onLine,ready:shell && assignments!==null && rosters.every(Boolean),pending:jobs.filter(job=>job.state!=='completed').length,classes:rosters.filter(Boolean).length,total:ids.length});
      }catch { if(active)setError('Device storage is unavailable. Capture cannot be saved until storage is restored.'); }
    };
    refresh();const timer=setInterval(refresh,10000);
    const events=['online','offline','attendance-queue','offline-shell-change','workspace-cached'];
    events.forEach(event=>window.addEventListener(event,refresh));
    navigator.serviceWorker?.addEventListener('controllerchange',refresh);
    return()=>{active=false;clearInterval(timer);events.forEach(event=>window.removeEventListener(event,refresh));navigator.serviceWorker?.removeEventListener('controllerchange',refresh);};
  },[owner]);
  useEffect(()=>{
    let running=false;
    const sync=async()=>{
      if(running || !navigator.onLine)return;
      running=true;
      try { await triggerSync(owner); } catch { /* The queue retains failures for retry. */ }
      finally { running=false; }
    };
    sync();const timer=setInterval(sync,20000);
    window.addEventListener('online',sync);window.addEventListener('focus',sync);
    return()=>{clearInterval(timer);window.removeEventListener('online',sync);window.removeEventListener('focus',sync);};
  },[owner]);
  return <aside className={`device-status ${status.online?'':'is-offline'}`} aria-label="Device storage status"><Icon name="shield" size={19}/><div><strong>{error?'Storage needs attention':!status.online?'You’re offline':status.ready?'Available offline':'Preparing this device'}</strong><span>{error || `${status.classes}/${status.total} classes saved · ${status.pending} pending capture${status.pending===1?'':'s'}. ${status.online?'Recognition and confirmation need the server.':'Keep taking photos with your saved classes.'}`}</span></div>{status.pending>0 && <span className="device-count">{status.pending}</span>}</aside>;
}
