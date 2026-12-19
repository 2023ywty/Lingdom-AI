import {integer} from './config.ts'

type Rule={at?:number,every?:number,event?:string,state?:string,if?:string,set?:string,text?:string,wake?:string}
export type Prop={owner:string,name:string,state:string,rules:Rule[],last:number,entered:boolean}

export const guide='道具 JSON 示例 {"name":"机械钟","state":"停","rules":[{"event":"上弦","set":"走"},{"state":"走","text":"钟启动"},{"at":3,"every":4,"if":"走","text":"钟响","wake":"收件地址"}]}。同名仅创建者可重写。从下一时点起，每条规则选一种触发条件：at 未来时点（every 可选周期）、event 上一时段公开文字包含、state 首次或刚进入自身状态。if 可限定原状态。set 改自身状态，text 公开文字，wake 填一个场内地址。按书写顺序处理，最后一次 set 生效。'

const text=(v:unknown):v is string=>typeof v==='string'&&!!v.trim()
const fields=(v:unknown,keys:string[])=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).every(k=>keys.includes(k))
export function define(props:Prop[],owner:string,input:string,addresses:string[],tick:number):string{
  let doc:{name:string,state?:string,rules:Rule[]}
  try{doc=JSON.parse(input)}catch{throw Error('道具需要 JSON 文本')}
  if(!fields(doc,['name','state','rules'])||!text(doc.name)||doc.name!==doc.name.trim()||
      doc.state!==undefined&&!text(doc.state)||!Array.isArray(doc.rules))throw Error('道具需要名称、可选的初始状态和规则数组')
  const pos=props.findIndex(p=>p.name===doc.name)
  if(pos>=0&&props[pos].owner!==owner)throw Error('同名道具已有其他创造者')
  for(const r of doc.rules){
    if(!fields(r,['at','every','event','state','if','set','text','wake'])||
       [r.at,r.event,r.state].filter(x=>x!==undefined).length!==1||
       r.at!==undefined&&!integer(r.at,tick+1)||r.every!==undefined&&(r.at===undefined||!integer(r.every))||
       [r.event,r.state,r.if,r.set,r.text,r.wake].some(x=>x!==undefined&&!text(x))||
       r.state&&r.if&&r.state!==r.if||!(r.set||r.text||r.wake))throw Error('道具的触发条件或行为无效。'+guide)
    if(r.wake&&!addresses.includes(r.wake))throw Error('道具唤醒地址不在本场')
  }
  const item={owner,name:doc.name,state:doc.state??props[pos]?.state??'',rules:doc.rules,last:tick,entered:true}
  props[pos<0?props.length:pos]=item
  return (pos<0?'创造':'修改')+'道具「'+item.name+'」'
}

function next(r:Rule,tick:number){
  if(r.at===undefined)return
  if(r.at>tick)return r.at
  if(r.every){
    const n=tick+(r.every-(tick-r.at)%r.every)
    if(Number.isSafeInteger(n))return n
  }
}
const output=(p:Prop,r:Rule)=>r.text??(r.set?p.name+' → '+r.set:p.name+' 发出提醒')
const enabled=(p:Prop,r:Rule)=>!r.if||r.if===p.state
const triggered=(p:Prop,r:Rule,events:string[])=>r.event?events.some(e=>e.includes(r.event!)):p.entered&&p.state===r.state

// Each rule reads the same pre-tick state. Produced text and new states
// become inputs on the following tick, never recursively within this call.
export function advance(props:Prop[],tick:number,events:string[]){
  const results:{text:string,wake?:string}[]=[]
  for(const p of props){
    if(tick<=p.last)continue
    let state=p.state
    for(const r of p.rules){
      if(!enabled(p,r)||!(r.at!==undefined?next(r,tick-1)===tick:triggered(p,r,events)))continue
      if(r.set)state=r.set
      if(r.text||r.wake||r.set!==p.state)results.push({text:output(p,r),...(r.wake?{wake:r.wake}:{})})
    }
    p.entered=state!==p.state
    p.state=state
    p.last=tick
  }
  return results
}

// Follow possible incoming events and state changes, then trace backwards
// from reachable wake rules. Waiting cycles and decorative timers don't count.
export function nextWake(props:Prop[],tick:number,events:string[]=[]):number|undefined{
  const inputs=props.flatMap(p=>p.rules.map(r=>{
    const at=r.at!==undefined?next(r,tick):triggered(p,r,events)?tick+1:undefined
    return {p,r,at,trigger:at!==undefined,allowed:enabled(p,r)}
  })).filter(({r,at})=>!r.at||at!==undefined)
  if(!inputs.some(i=>i.r.wake))return
  const possible=new Set(inputs.filter(i=>i.allowed&&i.trigger))
  const edges=new Map(inputs.map(i=>[i,new Set<typeof i>()]))
  // A future reset can trigger an entry into today's state, but only after
  // some other rule first changes it. Keep that departure in the forecast.
  const resets=new Set(inputs.filter(({p,r})=>r.set===p.state&&r.state!==p.state&&r.if!==p.state).map(i=>i.p))
  for(const source of possible){
    const {p,r}=source
    for(const target of inputs){
      const event=target.r.event&&output(p,r).includes(target.r.event)
      const change=target.p===p&&r.set&&r.set!==p.state
      const state=change&&(r.set===target.r.state||target.r.state===p.state&&resets.has(p))
      if(!event&&!state&&!(change&&target.r.if))continue
      edges.get(target)!.add(source)
      if(event||state)target.trigger=true
      if(change&&r.set===target.r.if)target.allowed=true
      if(target.trigger&&target.allowed)possible.add(target)
    }
  }
  const needed=new Set([...possible].filter(i=>i.r.wake))
  for(const target of needed){
    for(const source of edges.get(target)!)needed.add(source)
  }
  let first:number|undefined
  for(const {p,r,at} of needed){
    if(at===undefined||!enabled(p,r)||!r.wake&&!r.text&&r.set===p.state)continue
    if(first===undefined||at<first)first=at
  }
  return first
}
