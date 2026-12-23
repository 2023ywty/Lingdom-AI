import {randomUUIDv7 as uuid} from 'node:crypto'
import type {Live,Model,Store} from '../store.ts'
import {period} from '../heart.ts'
import type {Cast} from './contract.ts'
import {select} from './config.ts'
import {address,type Job,type State} from './ensemble.ts'
import {officeGuide,officeView} from './office.ts'

export function opening(c:Cast):Job{
  return {actor:c.id,thought:'启蒙',kind:'opening',text:'',attempt:0}
}

export function binding(s:State){
  return s.sandbox?{id:s.sandbox.id,show:s.id}:undefined
}

export const recipients=(s:Pick<State,'script'|'cast'>,targets:(c:Cast)=>string[])=>
  s.script.dialogue?[]:['公开',...s.cast.flatMap(a=>targets(a).map(t=>address(a,t)))]

// The real clock consumes a one-shot model choice. Preview runs this on a snapshot.
export function planAction(s:State,c:Cast,job:Job,targets:(c:Cast)=>string[]){
  const {office,sandbox:box}=s,p=s.prefs[c.id]
  const temporary=job.kind==='mail',mother=job.thought,thought=temporary?uuid():mother
  const parent=s.runs.findLast(r=>r.actor===c.id&&r.kind!=='mail'&&r.status==='done'&&(r.thought===mother||r.branches?.includes(mother))&&r.round)??s.prior[c.id+'/'+mother]
  if(temporary&&!parent)return {failure:'目标缺少已完成的母行动',reason:'目标缺少已完成的母行动'}
  let choice:Model
  try{choice=job.choice??select(p,thought,s.script.model,temporary?parent:undefined)}
  catch(e){
    if(!temporary)throw e
    return {failure:'无法使用指定模型',reason:String(e)}
  }
  job.choice=choice
  const people=recipients(s,targets)
  const action=({opening:'入场唤醒',mail:'临时判断',wake:'唤醒'})[job.kind]
  const native=s.script.dialogue==='native'
  const workspace=box?{共享沙箱:box.name,目录:'/workspace',终端:'Linux · Bash',网络:'仅沙箱回环，订阅搜索按需加载'}:undefined
  const other=s.cast.find(a=>a.id!==c.id)
  const peer=native?s.events.findLast(e=>e.kind==='dialogue'&&e.public&&e.tick===s.tick-1&&e.actor===other?.id)?.text:undefined
  if(native&&s.phase!=='ready'&&s.tick>0&&!peer)throw Error('缺少对方已完成的表达')
  // Each participant receives the opening once. Subsequent turns only append the peer's message.
  const context=native?(job.kind==='opening'?JSON.stringify({
    本灵:c.address,对话对象:other!.address,先开口:s.cast[0].address,
    共同背景:s.script.scene||undefined,本次唤醒:c.entry||undefined,工作区:workspace
  }):''):JSON.stringify({场景:office?officeView(office,s.cast.indexOf(c),s.tick):s.script.scene,时点:s.tick,本灵:c.address,思维:thought,
    本次行动:box?action:undefined,
    工作区:workspace,
    操作:office?officeGuide(s.cast.indexOf(c))+' 每个时点为现场一分钟。send_letter 发往公开为公开发言，发往单个地址为私信，下一时点送达。':undefined,
    入场:job.kind==='opening'?c.entry:undefined,
    事项:box&&job.text?(temporary?job.text.trimEnd().split('\n').map(line=>JSON.parse(line)):JSON.parse(job.text)):job.text,
    对话:s.script.dialogue?{对方:s.cast.find(a=>a.id!==c.id)!.address,发言工具:'scene.speak',对方发言:s.events.filter(e=>e.kind==='dialogue'&&e.tick===s.tick-1&&e.actor!==c.id).map(e=>e.text)}:undefined,
    收件地址:s.script.dialogue?undefined:people,
    公开变化:s.events.filter(e=>e.public&&e.kind==='prop'&&(!parent||e.tick>=parent.tick)).map(e=>[e.tick,e.text])})
  const previous=parent?{id:parent.id,round:parent.round!,mode:'mode' in parent?parent.mode:undefined}:undefined
  const stage={context,peer,dialogue:s.script.dialogue,office:office?true:undefined,parent:previous,
    judge:temporary?{targets:targets(c),retries:p.retries??s.script.retries}:undefined}
  return {action,parent:previous,create:(store:Store)=>store.stageRun(c.name,thought,choice,s.script.system,people,stage)}
}

export function stageFrame(store:Store,live:Live,tick:number,round:number){
  const {heart,spec}=store.scope(live)
  // Office entry continues an existing life. Perception is independent of origin loading.
  const frame=heart.frame(tick*period,undefined,undefined,round===1,!spec.stage?.office&&round===1&&heart.needsOrigin())
  return {...frame,tick}
}
