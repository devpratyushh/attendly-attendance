import React from 'react';
import {Image, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View} from 'react-native';
import {Check, ChevronDown, X} from 'lucide-react-native';
import {origin,request} from './api';

export const ConnectionContext=React.createContext(false);

export const colors = {background:'#f5f4f0', white:'#fff', ink:'#252e2b', muted:'#5c6b64', border:'#e4e9e6', green:'#2e7059', soft:'#dfefe5', tint:'#f1f7f3', danger:'#a33636'};
export const styles = StyleSheet.create({
  stack:{gap:12},
  row:{flexDirection:'row',alignItems:'center',gap:10},
  wrap:{flexDirection:'row',flexWrap:'wrap',alignItems:'center',gap:8},
  card:{backgroundColor:colors.white,borderColor:colors.border,borderWidth:1,borderRadius:20,padding:16,gap:10},
  title:{color:colors.ink,fontSize:26,fontWeight:'600',letterSpacing:-0.8},
  heading:{color:colors.ink,fontSize:17,fontWeight:'600'},
  label:{color:colors.ink,fontSize:13,fontWeight:'600'},
  muted:{color:colors.muted,fontSize:13,lineHeight:20},
  eyebrow:{color:colors.muted,fontSize:10,fontWeight:'600',letterSpacing:1.1,textTransform:'uppercase'},
  line:{borderBottomWidth:1,borderColor:colors.border,paddingVertical:10},
  fill:{flex:1},
});

export function Button({label,iconOnly=false,onPress,icon:Icon,kind='secondary',disabled,style}) {
  const primary=kind==='primary';
  const color=primary?colors.white:kind==='danger'?colors.danger:colors.green;
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{disabled:Boolean(disabled)}} disabled={disabled} onPress={onPress} style={({pressed})=>[
    styles.row,{minHeight:44,justifyContent:'center',paddingHorizontal:13,paddingVertical:8,borderRadius:12,
      backgroundColor:primary?colors.green:kind==='text'?'transparent':colors.white,
      borderWidth:kind==='text'?0:1,borderColor:primary?colors.green:colors.border,opacity:disabled?0.45:pressed?0.72:1},style]}>
    {Icon && <Icon color={color} size={18}/>}{!iconOnly && <Text style={[styles.label,{color}]}>{label}</Text>}
  </Pressable>;
}

export function Field({label,...props}) {
  return <View style={{gap:5}}>{label && <Text style={styles.label}>{label}</Text>}
    <TextInput accessibilityLabel={label || props.placeholder} placeholderTextColor={colors.muted} style={{borderWidth:1,borderColor:colors.border,borderRadius:12,paddingHorizontal:12,paddingVertical:10,minHeight:48,color:colors.ink,fontSize:16,backgroundColor:colors.white}} {...props}/>
  </View>;
}

export function Sheet({title,close,children}) {
  return <Modal animationType="fade" transparent onRequestClose={close}>
    <View style={{flex:1,backgroundColor:'#182b2370',padding:18,justifyContent:'center'}}>
      <View accessibilityViewIsModal style={[styles.card,{maxHeight:'86%',width:'100%',maxWidth:540,alignSelf:'center'}]}>
        <View style={styles.row}><Text style={[styles.heading,styles.fill]}>{title}</Text><Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={close} hitSlop={12}><X color={colors.muted} size={22}/></Pressable></View>
        <ScrollView keyboardShouldPersistTaps="handled" bounces={false} contentContainerStyle={styles.stack}>{children}</ScrollView>
      </View>
    </View>
  </Modal>;
}

export function Select({label,options,value,onChange}) {
  const [open,setOpen]=React.useState(false);
  const [query,setQuery]=React.useState('');
  const matches=options.filter(item=>String(item.label).toLowerCase().includes(query.trim().toLowerCase()));
  const selected=options.find(item=>item.value===value);
  return <View style={{gap:5}}>
    <Text style={styles.label}>{label}</Text>
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityValue={{text:selected?.label}} onPress={()=>{setQuery('');setOpen(true);}} style={[styles.row,{minHeight:48,paddingHorizontal:12,borderColor:colors.border,borderWidth:1,borderRadius:12,backgroundColor:colors.white}]}>
      <Text style={[styles.fill,styles.label]}>{selected?.label || 'Select an option'}</Text><ChevronDown size={17} color={colors.muted}/>
    </Pressable>
    {open && <Sheet title={label} close={()=>setOpen(false)}>
      {options.length>8 && <Field label={'Search '+label} value={query} onChangeText={setQuery} autoCorrect={false}/>}
      {!matches.length && <Text style={styles.muted}>{options.length?'No matches. Try a different search.':'No options available.'}</Text>}
      {matches.map(item=><Pressable key={item.value} accessibilityRole="button" accessibilityState={{selected:value===item.value}} onPress={()=>{onChange(item.value);setOpen(false);}} style={[styles.row,styles.line]}>
      <Text style={[styles.fill,styles.label]}>{item.label}</Text>{value===item.value && <Check color={colors.green} size={18}/>}
    </Pressable>)}</Sheet>}
  </View>;
}

export function Badge({children,tone='green'}) {
  return <Text style={{alignSelf:'flex-start',overflow:'hidden',borderRadius:14,paddingVertical:6,paddingHorizontal:9,fontSize:11,fontWeight:'600',color:tone==='amber'?'#805419':tone==='danger'?colors.danger:colors.green,backgroundColor:tone==='amber'?'#fff3df':tone==='danger'?'#f9e8e8':colors.soft}}>{children}</Text>;
}
export function Notice({children,error=false}) {
  if(!children)return null;
  return <View style={{borderRadius:14,padding:12,backgroundColor:error?'#f9e8e8':colors.tint}}><Text accessibilityLiveRegion="polite" style={[styles.muted,{color:error?colors.danger:colors.green}]}>{children}</Text></View>;
}
export function PageHeading({title,description,management=false}) {
  return <View style={{gap:6,marginBottom:6}}>
    <View style={[styles.row,{gap:7}]}><View style={{width:6,height:6,borderRadius:3,backgroundColor:'#c98859'}}/><Text style={styles.eyebrow}>{management?'Class management':'Your classroom'}</Text></View>
    <Text accessibilityRole="header" style={styles.title}>{title}</Text>
    <Text style={styles.muted}>{description}</Text>
  </View>;
}
export function SoftIcon({icon:Icon}) {
  return <View style={{padding:9,backgroundColor:colors.soft,borderRadius:12}}><Icon color={colors.green} size={18}/></View>;
}
export function Row({title,description,icon,children,onPress}) {
  const Body=onPress?Pressable:View;
  return <Body onPress={onPress} accessibilityRole={onPress?'button':undefined} style={[styles.row,styles.line]}>
    {icon && <SoftIcon icon={icon}/>}
    <View style={[styles.fill,{gap:4}]}><Text style={styles.label}>{title}</Text>{!!description && <Text style={styles.muted}>{description}</Text>}</View>
    {children}
  </Body>;
}
export function Avatar({person,size=36}) {
  const initials=person.name?.trim().split(/\s+/).slice(0,2).map(word=>word[0]).join('').toUpperCase();
  const url=person.profile_photo_url || person.photos?.find(photo=>photo.type==='front')?.url;
  return <View style={{width:size,height:size,borderRadius:size/2,overflow:'hidden',backgroundColor:colors.soft,alignItems:'center',justifyContent:'center'}}>
    <Text style={{color:colors.green,fontWeight:'700',fontSize:size/3}}>{initials}</Text>
    {url && person.consent_given!==false && <Photo url={url} label={person.name} style={StyleSheet.absoluteFillObject}/>}
  </View>;
}
function readImage(blob) {
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(reader.result);
    reader.onerror=()=>reject(reader.error || Error('Image unavailable.'));
    reader.readAsDataURL(blob);
  });
}

export function Photo({url,label,style,resizeMode='cover'}) {
  const online=React.useContext(ConnectionContext);
  const remote=url?.startsWith('/') || url?.startsWith(origin+'/');
  const [loaded,setLoaded]=React.useState(null);
  React.useEffect(()=>{
    if(!remote || !online)return;
    let active=true;
    const controller=new AbortController();
    (async()=>{
      const response=await request(url.startsWith('/')?url:url.slice(origin.length),{signal:controller.signal});
      if(!response.ok)throw Error('Image unavailable.');
      const blob=await response.blob();
      try {
        const value=await readImage(blob);
        if(active)setLoaded({url,value});
      } finally {
        blob.close?.();
      }
    })().catch(()=>{if(active)setLoaded({url,value:null});});
    return ()=>{active=false;controller.abort();};
  },[url,remote,online]);

  const uri=remote?(loaded?.url===url?loaded.value:null):url;
  if(!url)return null;
  if(!uri)return <View style={[{borderRadius:10,backgroundColor:colors.background,alignItems:'center',justifyContent:'center'},style]}>
    {loaded?.url===url && !!label && <Text style={{color:colors.muted,fontSize:10,textAlign:'center'}}>Photo unavailable</Text>}
  </View>;
  return <Image accessibilityLabel={label} source={{uri}} resizeMode={resizeMode} style={[{borderRadius:10},style]}/>;
}
