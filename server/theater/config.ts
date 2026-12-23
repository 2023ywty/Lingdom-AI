import {presets,validName,type Model} from '../store.ts'
import type {Script,Seat} from './contract.ts'

export const integer=(v:unknown,lo=1,hi=Number.MAX_SAFE_INTEGER):v is number=>Number.isSafeInteger(v)&&Number(v)>=lo&&Number(v)<=hi
export function model(m:Model){
  const selected=presets.find(p=>p.model===m?.model&&p.effort===m.effort)
  if(!selected)throw Error('模型或思考强度不可用，原配置已保留')
  return selected
}
function text(v:unknown){
  if(typeof v!=='string')throw Error('请填写文字')
  return v
}
export function script(input:Script):Script{
  const {scene,system,seconds,retries,skipIdle,endTick}=input
  const title=text(input.title).trim()
  if(!title||title.length>100)throw Error('剧场名称需 1 到 100 字')
  if(!integer(seconds,1,86400)||!integer(retries,0,10)||typeof skipIdle!=='boolean'||(endTick!==undefined&&!integer(endTick)))throw Error('请检查时点长度、重试次数与落幕条件')
  const seen=new Set<number>()
  const phases=input.phases?.map(({from,seconds})=>{
    if(!integer(from)||!integer(seconds,1,86400)||seen.has(from))throw Error('各阶段需从不同的正整数时点开始')
    seen.add(from)
    return {from,seconds}
  }).sort((a,b)=>a.from-b.from)
  if(input.dialogue!==undefined&&typeof input.dialogue!=='boolean'&&input.dialogue!=='native')throw Error('未知的对话方式')
  return {...(input.dialogue?{dialogue:input.dialogue}:{}),title,scene:text(scene),system:text(system),seconds,retries,skipIdle,endTick,phases,model:model(input.model)}
}
export function seat(s:Seat):Seat{
  if(!validName(s.name))throw Error('请填写分支灵名，不能使用保留名')
  if(s.fields!==undefined&&(!s.fields||typeof s.fields!=='object'||Array.isArray(s.fields)||s.version))throw Error('入场来源不一致')
  return {name:s.name,entry:text(s.entry??''),fields:s.fields,model:s.model===undefined?undefined:model(s.model),version:s.version}
}
export type Disturb='wait'|'append'|'interrupt'
export type Preferences={base?:Model,next?:Model,mail?:Model,thoughts:Record<string,Model>,inherit?:boolean,retries?:number,disturb:Record<string,Disturb>}
const levels:Disturb[]=['wait','append','interrupt']
export function allowed(want:Disturb,limit:Disturb='append'){
  return levels[Math.min(levels.indexOf(want),levels.indexOf(limit))]??'wait'
}
export function settings(p:Preferences,thought:string,input:any,fallback:Model){
  const {scope='default',model:slug,effort,retries,disturb,inherit}=input
  if(!['default','thought','mail','next'].includes(scope)||retries!=null&&!integer(retries,0,10)||
    disturb!=null&&!levels.includes(disturb)||inherit!=null&&typeof inherit!=='boolean')throw Error('参数不在允许范围，原配置已保留')
  if(slug!=null||effort!=null){
    const selected=model({model:slug??fallback.model,effort:effort??fallback.effort})
    if(scope==='thought')p.thoughts[thought]=selected
    else if(scope==='default')p.base=selected
    else if(scope==='mail')p.mail=selected
    else p.next=selected
  }
  if(retries!=null)p.retries=retries
  if(disturb!=null)p.disturb[thought]=disturb
  if(inherit!=null)p.inherit=inherit
  return p
}
export function select(p:Preferences,thought:string,fallback:Model,parent?:Model){
  const base=p.base??fallback
  // Never pair a newly changed default effort with an unrelated parent model.
  const inherited=parent&&p.inherit!==false?parent:base
  const chosen=model(p.next??(parent&&p.mail)??p.thoughts[thought]??inherited)
  delete p.next
  return chosen
}
