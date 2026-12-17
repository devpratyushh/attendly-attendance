import React,{useEffect,useState} from 'react';
import {AppState,Text,View} from 'react-native';
import {useNetInfo} from '@react-native-community/netinfo';
import {isOnline,origin} from './api';
import {colors,styles} from './ui';

export function useConnectionStatus() {
  const network=useNetInfo();
  const connected=isOnline(network);
  const [reachable,setReachable]=useState(null);
  useEffect(()=>{
    if(!connected)return;
    let active=true,controller;
    async function check(){
      if(controller)return;
      const request=new AbortController();
      controller=request;
      const timeout=setTimeout(()=>request.abort(),5000);
      try{
        const response=await fetch(origin+'/api/healthz',{signal:request.signal,cache:'no-store'});
        if(active)setReachable(response.ok);
      }catch{
        if(active)setReachable(false);
      }finally{
        clearTimeout(timeout);
        controller=null;
      }
    }
    setReachable(null);
    check();
    const interval=setInterval(check,20000);
    const sub=AppState.addEventListener('change',state=>{if(state==='active')check();});
    return ()=>{active=false;clearInterval(interval);sub.remove();controller?.abort();};
  },[connected]);
  if(!connected)return network.isConnected===null?'Checking connection':'Offline';
  return reachable===null?'Checking connection':reachable?'Online':'Server unavailable';
}

export default function ConnectionStatus({status}){
  return <View style={[styles.row,{paddingHorizontal:16,paddingVertical:6}]}>
    <View style={{width:8,height:8,borderRadius:4,backgroundColor:status==='Online'?colors.green:'#a96823'}}/>
    <Text accessibilityLiveRegion="polite" style={styles.label}>{status}</Text>
  </View>;
}
