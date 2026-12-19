import {integer} from './config.ts'

type Rule={at?:number,every?:number,event?:string,state?:string,if?:string,set?:string,text?:string,wake?:string}
export type Prop={owner:string,name:string,state:string,rules:Rule[],last:number,entered:boolean}

export const guide='道具 JSON 示例 {"name":"机械钟","state":"停","rules":[{"event":"上弦","set":"走"},{"state":"走","text":"钟启动"},{"at":3,"every":4,"if":"走","text":"钟响","wake":"收件地址"}]}。同名仅创建者可重写。从下一时点起，每条规则选一种触发条件：at 未来时点（every 可选周期）、event 上一时段公开文字包含、state 首次或刚进入自身状态。if 可限定原状态。set 改自身状态，text 公开文字，wake 填一个场内地址。按书写顺序处理，只有最后一次 set 生效并公布实际变化，各条 text 和 wake 仍会触发。'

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
const enabled=(p:Prop,r:Rule)=>!r.if||r.if===p.state
const triggered=(p:Prop,r:Rule,events:string[])=>r.event?events.some(e=>e.includes(r.event!)):p.entered&&p.state===r.state

// Each rule reads the same pre-tick state. Produced text and new states
// become inputs on the following tick, never recursively within this call.
export function advance(props:Prop[],tick:number,events:string[]){
  const results:{text:string,wake?:string}[]=[]
  for(const p of props){
    if(tick<=p.last)continue
    const fired:Rule[]=[]
    for(const r of p.rules){
      if(enabled(p,r)&&(r.at!==undefined?next(r,tick-1)===tick:tick===p.last+1&&triggered(p,r,events)))fired.push(r)
    }
    const last=fired.findLast(r=>r.set)
    p.entered=!!last&&last.set!==p.state
    if(last)p.state=last.set!
    for(const r of fired){
      // A superseded set cannot publish a transition that never took effect.
      const changed=p.entered&&r===last
      if(!r.text&&!r.wake&&!changed)continue
      const text=r.text??(changed?p.name+' → '+p.state:p.name+' 发出提醒')
      results.push({text,...(r.wake?{wake:r.wake}:{})})
    }
    p.last=tick
  }
  return results
}

// While a performance is alive even a change without a wake must take effect
// before a later letter, plan or observation sees the scene.
export function nextChange(props:Prop[],tick:number,events:string[]=[]):number|undefined{
  if(tick>=Number.MAX_SAFE_INTEGER)return
  let first=Infinity
  for(const p of props)for(const r of p.rules){
    if(!enabled(p,r)||!r.wake&&!r.text&&r.set===p.state)continue
    const at=r.at!==undefined?next(r,tick):p.last===tick&&triggered(p,r,events)?tick+1:undefined
    if(at!==undefined)first=Math.min(first,at)
  }
  return Number.isFinite(first)?first:undefined
}

// Disconnected clocks cannot wake a spirit. Their independent periods should
// not mask a repeating cycle in the clocks that can.
function sources(props:Prop[],tick:number){
  const active=props.map(p=>({...p,rules:p.rules.filter(r=>!r.at||next(r,tick)!==undefined)}))
  const needed=new Set(active.filter(p=>p.rules.some(r=>r.wake)))
  const other=new Set(active.filter(p=>!needed.has(p)))
  const listeners=new Set<string>()
  for(const p of needed)for(const {event} of p.rules){
    if(!event||listeners.has(event))continue
    listeners.add(event)
    for(const q of other)if(q.rules.some(r=>(r.text??(r.set?q.name+' → '+r.set:'')).includes(event))){
      needed.add(q)
      other.delete(q)
    }
  }
  const terms=[...listeners]
  for(const p of needed)p.rules=p.rules.filter(r=>r.set||r.wake||terms.some(e=>r.text?.includes(e)))
  return [...needed]
}

// Forecast without touching the performance. Simultaneous writes, state guards
// and one-tick signal lifetimes must agree with the real clock.
export function nextWake(props:Prop[],tick:number,events:string[]=[]):number|undefined{
  const copy=sources(props,tick)
  const first=nextChange(copy,tick,events)
  if(first===undefined)return
  const rules=copy.flatMap(p=>p.rules),timers=rules.filter(r=>r.at!==undefined)
  const seen=new Set<string>(),prior=new Map<string,number>()
  // Bound speculative work on the server thread. Inconclusive cases keep
  // their next actual change rather than silently dropping a possible wake.
  const budget=Math.min(512,Math.ceil(16384/rules.length))
  for(let i=0;i<budget;i++){
    const at=nextChange(copy,tick,events)
    if(at===undefined)return
    const changes=advance(copy,at,events)
    if(changes.some(c=>c.wake))return first
    tick=at
    events=changes.map(c=>c.text)
    const state=JSON.stringify(copy.map(p=>[p.state,p.rules.map(r=>!r.at&&triggered(p,r,events))]))
    const key=state+timers.map(r=>(next(r,tick)??Infinity)-tick).join()
    if(seen.has(key))return
    seen.add(key)
    const previous=prior.get(state)
    prior.set(state,tick)
    if(previous===undefined)continue
    // Skip full cycles until a new or out-of-phase timer could intervene.
    const period=tick-previous
    let boundary=Infinity
    for(const r of timers){
      if(r.at!<=previous&&r.every&&period%r.every===0)continue
      boundary=Math.min(boundary,next(r,previous)??Infinity)
    }
    if(boundary<=tick+period)continue
    if(!Number.isFinite(boundary))return
    tick+=Math.floor((boundary-1-tick)/period)*period
    for(const p of copy)p.last=tick
    prior.clear()
  }
  return first
}
