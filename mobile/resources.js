import {useCallback,useEffect,useState} from 'react';
import {store} from './storage';

export function useResource(owner,key,load,online) {
  const [state,setState]=useState(null);
  const [revision,setRevision]=useState(0);
  const refresh=useCallback(()=>setRevision(value=>value+1),[]);
  useEffect(()=>{
    if(!owner || !key)return;
    let active=true;
    let cached=null;
    (async()=>{
      try {
        const db=await store();
        const row=await db.getFirstAsync('SELECT data FROM workspace_cache WHERE owner=? AND key=?',owner,key);
        cached=row?JSON.parse(row.data):null;
        if(active && cached!==null)setState({owner,key,data:cached,cached:true});
      } catch {
        // The online request can still succeed when device storage is unavailable.
      }
      if(!online) {
        if(active)setState({owner,key,data:cached,cached:cached!==null});
        return;
      }
      if(!active)return;
      try {
        const data=await load();
        if(!active)return;
        setState({owner,key,data});
        await cacheResource(owner,key,data).catch(()=>{});
      } catch(error) {
        if(active)setState({owner,key,data:cached,cached:cached!==null,error});
      }
    })();
    return ()=>{active=false;};
  },[owner,key,load,online,revision]);
  return [state?.key===key && state?.owner===owner?state:null,refresh];
}

export async function cacheResource(owner,key,data) {
  await (await store()).runAsync('INSERT OR REPLACE INTO workspace_cache(owner,key,data) VALUES(?,?,?)',owner,key,JSON.stringify(data));
}

export async function savedClassCount(owner,assignments) {
  const rows=await (await store()).getAllAsync("SELECT key FROM workspace_cache WHERE owner=? AND key LIKE 'roster:%'",owner);
  const keys=new Set(rows.map(row=>row.key));
  return [...new Set(assignments.map(item=>item.class_id))].filter(id=>keys.has('roster:'+id)).length;
}
