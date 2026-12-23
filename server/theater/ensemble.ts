import {randomUUIDv7 as uuid} from 'node:crypto'
import {existsSync,lstatSync,mkdirSync,readFileSync,readdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {storage,put,presets,type Store,type Model} from '../store.ts'
import type {Envelope,Letter,Source} from '../letters.ts'
import {period} from '../heart.ts'
import type {Cast,Performance,Production,Seat,RetryRequest} from './contract.ts'
import {seat,type Disturb,type Preferences} from './config.ts'
import type {Prop} from './props.ts'
import type {Office} from './office.ts'

export type Job={actor:string,thought:string,kind:'opening'|'mail'|'wake',text:string,attempt:number,choice?:Model,interrupt?:boolean,appended?:Record<string,Notice[]>,retry?:RetryRequest,batch?:string[],blockedRun?:string,ack?:[string,string][]}
export type Run=Performance['runs'][number]&{attempt:number,branches?:string[],resultPending?:boolean,missingEvidence?:true}
export type Notice={actor:string,thought:string,due:number,text:string,delivery:Disturb,batch?:string[],failed?:true}
export type Post=Envelope&{recipients:{actor:string,thought:string}[],sentTick:number,deliveryLink?:string}
export type Prior=Model&{id:string,round:number,tick:number,mode:string,ended:number}
export type State=Omit<Performance,'runs'|'office'>&{office?:Office,runs:Run[],prefs:Record<string,Preferences>,letters:Post[],notices:Notice[],props:Prop[],jobs:Record<string,Job>,prior:Record<string,Prior>,blocked:Job[],outbox?:Job[],opened:boolean,cursor:number}
export const uuidPattern=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/
export const branchRoot=(dir:string,id:string)=>join(dir,'分支',id)
export const read=<T>(file:string):T=>JSON.parse(readFileSync(file,'utf8'))
export const save=(dir:string,s:State)=>put(join(dir,'场次.json'),JSON.stringify(s))
export const summary=({id,title,phase,created,tick}:State)=>({id,title,phase,created,tick})
export const actor=(s:State,id:string)=>{
  const person=s.cast.find(c=>c.id===id)
  if(!person)throw Error('本场无此分支')
  return person
}
export const seatAddress=(name:string,i:number)=>name+'·'+(i+1)
export const officeSeats=Array.from('甲乙丙丁')
export function createShow(dir:string,id:string,script:Production,seats:Seat[],base:Store,created:number){
  if(!Array.isArray(seats)||!seats.length)throw Error('至少需要一位灵')
  if(script.dialogue&&seats.length!==2)throw Error('轮流对话需要两位灵，第一位先开口')
  const s:State={id,title:script.title,script,cast:[],created,phase:'ready',tick:0,runs:[],events:[],prefs:{},notices:[],letters:[],props:[],queued:0,skipIdle:script.skipIdle,jobs:{},prior:{},blocked:[],opened:false,cursor:0}
  for(const [i,entry] of seats.entries()){
    const item=seat(entry),branch=uuid(),root=branchRoot(dir,branch)
    if(item.fields)storage(root,base.assets,undefined,true).create(item.name,item.fields)
    else{
      item.version??=base.history.capture(item.name).id
      base.history.restore(item.name,item.version,root)
    }
    if(item.version&&existsSync(join(root,'行动'))){
      // Only complete, recoverable requests are valid parent prefixes.
      for(const folder of readdirSync(join(root,'行动'))){
        const path=join(root,'行动',folder)
        if(!/^(唤醒|收信|启蒙)-[0-9a-f-]{36}$/.test(folder))continue
        const spec=read<any>(join(path,'行动.json'))
        if(spec.status!=='done'||spec.mode==='trial'||spec.name!==item.name)continue
        const key=branch+'/'+(spec.thought??(spec.mode==='letter'?folder.slice(3):'启蒙'))
        const round=readdirSync(path).filter(f=>/^请求-\d+\.json$/.test(f)).length
        if(!round||!existsSync(join(path,'回执-'+String(round).padStart(2,'0')+'.json')))continue
        if(s.prior[key]?.ended>=spec.ended)continue
        s.prior[key]={id:folder.slice(3),mode:spec.mode,round,tick:-1,ended:spec.ended,model:spec.model,effort:spec.effort}
      }
    }
    const address=seatAddress(item.name,i)
    s.cast.push({...item,id:branch,address})
    s.prefs[branch]={base:item.model,thoughts:{},disturb:{}}
    // Original-world reservations and deadlines do not own the new clock.
    const path=join(root,'灵',item.name,'思维')
    for(const name of readdirSync(path)){
      const f=join(path,name,'心中.json')
      if(!existsSync(f))continue
      const heart=read<any>(f)
      put(f,JSON.stringify({plan:heart.plan,pending:[]}))
    }
  }
  const {model,effort}=script.model
  if(!presets.some(p=>p.model===model&&p.effort===effort))throw Error('剧场默认模型不可用')
  save(dir,s)
  return s
}
export function minds(store:Pick<Store,'root'>,c:Cast,s:State){
  const temporary=new Set(s.runs.filter(r=>r.actor===c.id&&r.kind==='mail').flatMap(r=>[r.thought,...r.branches??[]]))
  return readdirSync(join(store.root,'灵',c.name,'思维')).filter(t=>!temporary.has(t)&&(t==='启蒙'||uuidPattern.test(t)))
}
// An append is only delivered when its token appears in the saved input.
export function reconcileAppends(s:State,job:Job,requests:{keys:string[]}[]){
  if(!job.appended)return
  const keys=new Set(requests.flatMap(r=>r.keys))
  for(const [token,list] of Object.entries(job.appended)){
    if(!keys.has('inbox/'+token))for(const n of list)s.notices.push({...n,due:s.tick+1,delivery:'wait'})
  }
  delete job.appended
}
export function nextHeart(store:Store,c:Cast,s:State){
  let next=Infinity
  for(const t of minds(store,c,s)){
    const data=store.space(c.name,t).inspect(s.tick*period)
    for(const m of data.pending)next=Math.min(next,Math.max(m.tick,s.tick+1))
    for(const row of data.rows){
      const r='rule' in row&&row.rule
      if(!r)continue
      if('at' in r){if(r.at>s.tick)next=Math.min(next,r.at)}
      else if('until' in r){if(r.until>s.tick)next=Math.min(next,Math.max(s.tick+1,r.from))}
      else next=Math.min(next,r.from+Math.max(0,Math.ceil((s.tick+1-r.from)/r.every))*r.every)
    }
  }
  return next
}
export const address=(c:Cast,t:string)=>t==='启蒙'?c.address:c.address+'/'+t
// A saved link identifies the original delivery. Only the current show's tree supplies bytes.
export function letterPath(dir:string,id:string){
  if(!uuidPattern.test(id))throw Error('场内信件编号无效')
  return join(dir,'往来','信件',id,'正文.md')
}
export function letterBody(dir:string,id:string){
  const file=letterPath(dir,id)
  let folder=dir
  for(const part of ['往来','信件',id]){
    folder=join(folder,part)
    if(!lstatSync(folder).isDirectory())throw Error('场内信件目录无效')
  }
  if(!lstatSync(file).isFile())throw Error('场内信件正文不可用')
  return readFileSync(file,'utf8')
}
export function post(dir:string,s:State,from:Cast,letter:Letter,source:Source,at:number,stores:Map<string,Store>){
  if('run' in source){
    const existing=s.letters.find(l=>'run' in l.source&&l.source.run===source.run&&l.source.call===source.call)
    if(existing)return existing
  }
  const {to,body,summary}=letter
  if(typeof summary!=='string'||!summary.trim()||/[\r\n]/.test(summary)||typeof body!=='string'||!body.trim())throw Error('需要单行留言和非空正文')
  const recipients=s.cast.flatMap(c=>minds(stores.get(c.id)!,c,s)
    .filter(t=>to==='公开'?t==='启蒙':address(c,t)===to).map(thought=>({actor:c.id,thought})))
  if(!recipients.length)throw Error('收件对象不可用')
  const id=uuid(),folder=join(dir,'往来','信件',id),link=letterPath(dir,id)
  const envelope:Post={id,from:from.address,to,summary,link,source,recipients,sent:at,sentTick:s.tick,due:s.tick+1}
  mkdirSync(folder,{recursive:true})
  writeFileSync(link,body)
  put(join(folder,'信封.json'),JSON.stringify(envelope))
  // The shared document is indexed by the theater, never by the host mail queue.
  s.letters.push(envelope)
  return envelope
}
