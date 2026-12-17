import React,{useCallback,useEffect,useRef,useState} from 'react';
import {BackHandler,Text,View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {WebView} from 'react-native-webview';
import {origin} from './api';
import ConnectionStatus from './ConnectionStatus';
import {Button,colors,Notice,styles} from './ui';

export default function OnlinePortal({role,close,online,status,privateSession=false}) {
  const browser=useRef(null);
  const [canGoBack,setCanGoBack]=useState(false);
  const [failure,setFailure]=useState('');
  const [progress,setProgress]=useState(0);
  const [attempt,setAttempt]=useState(0);
  const entry=origin+'/login/'+role;
  const lastPage=useRef(entry);
  const [start,setStart]=useState(entry);
  const back=useCallback(()=>{
    if(canGoBack && !failure)browser.current?.goBack();
    else close();
    return true;
  },[canGoBack,failure,close]);
  useEffect(()=>{
    const sub=BackHandler.addEventListener('hardwareBackPress',back);
    return ()=>sub.remove();
  },[back]);
  function retry(){
    setStart(lastPage.current);setCanGoBack(false);setProgress(0);setFailure('');setAttempt(value=>value+1);
  }
  return <SafeAreaView style={{flex:1,backgroundColor:colors.white}}>
    <View style={[styles.row,{paddingHorizontal:12,justifyContent:'space-between'}]}>
      <Button label="Back" kind="text" onPress={back}/>
      <Text style={styles.label}>Attendly</Text>
      <Button label="Close portal" kind="text" onPress={close}/>
    </View>
    {status && <ConnectionStatus status={status}/>}
    {!online && <Notice>You’re offline. Reconnect to send changes.</Notice>}
    {failure?<View style={[styles.card,{margin:16}]}>
      <Text accessibilityRole="header" style={styles.heading}>Portal unavailable</Text>
      <Notice error>{failure}</Notice>
      <Button label="Try again" disabled={!online} onPress={retry}/>
    </View>:<>
      {progress<1 && <View accessibilityRole="progressbar" accessibilityLabel="Loading portal" accessibilityValue={{min:0,max:100,now:Math.round(progress*100)}} style={{height:3,backgroundColor:colors.soft}}>
        <View style={{height:3,width:(progress*100)+'%',backgroundColor:colors.green}}/>
      </View>}
      <WebView incognito={privateSession} key={attempt} ref={browser} source={{uri:start}} originWhitelist={['*']}
        onShouldStartLoadWithRequest={({url})=>url===origin || url.startsWith(origin+'/')}
        onNavigationStateChange={({canGoBack:hasHistory,url})=>{
          setCanGoBack(hasHistory);
          if(url.startsWith(origin+'/'))lastPage.current=url;
        }}
        onLoadProgress={({nativeEvent})=>setProgress(nativeEvent.progress)}
        onError={()=>setFailure('Check your connection and try loading this page again.')}
        onHttpError={({nativeEvent})=>{
          if(nativeEvent.statusCode>=400 && (nativeEvent.url===lastPage.current || nativeEvent.url===start))
            setFailure('The server returned HTTP '+nativeEvent.statusCode+'. Try again or share this code with your school admin.');
        }}/>
    </>}
  </SafeAreaView>;
}
