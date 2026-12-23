import type {FinishedAction} from './trail.ts'
import {lstatSync,existsSync,mkdirSync,readFileSync,readdirSync} from 'node:fs'
import {join} from 'node:path'
import {randomUUID,createHash} from 'node:crypto'
import {interval as period} from './letters.ts'

export {period}
export const reviewer='梳理印象'
export const tickAt=(ms:number)=>Math.floor(ms/period)
export type Ref={slot:string,path:string}
export type Reminder={id:string,tick:number,text:string}
export type Plan={refs:Ref[],events:string}
export type StageHeart={
  readLetter?:(path:string)=>string|undefined
  acceptTarget?:(target:string)=>boolean
}
export type HeartInput=
  |{op:'heart'}
  |{op:'compose',refs:Ref[],events?:string,revision?:string}
  |{op:'arrange',revision?:string,add?:Ref[],move?:{index:number,slot:string}[],remove?:number[],events?:string}
  |{op:'document',path:string,text?:string,version?:string}
  |{op:'remind',target:string,text:string}
export type Matter={text:string,at:number}|{text:string,from:number,until:number}|{text:string,from:number,every:number}
const validTick=(n:unknown):n is number=>Number.isSafeInteger(n)&&Number(n)>=0
export function matter(text:string):Matter{
  const r=JSON.parse(text)
  const exact=(...keys:string[])=>Object.keys(r).sort().join()===keys.sort().join()
  if(typeof r?.text==='string'&&r.text.trim()){
    if(exact('text','at')&&validTick(r.at))return r
    if(validTick(r.from)){
      if(exact('text','from','until')&&validTick(r.until)&&r.until>=r.from)return r
      if(exact('text','from','every')&&validTick(r.every)&&r.every>0)return r
    }
  }
  throw Error('事项需要 text 和 at、from + until 或 from + every，刻度为非负整数，周期间隔至少为 1')
}
export function due(r:Matter,tick:number){
  if('at' in r)return r.at===tick
  return tick>=r.from&&('until' in r?tick<=r.until:(tick-r.from)%r.every===0)
}
function slot(s:string){
  if(typeof s!=='string'||!/^[a-z][0-9]{2}$/.test(s))throw Error('位置须在 a00 到 z99 之间')
  return s
}
export const ordered=<T extends {slot:string}>(rows:T[])=>rows.toSorted((a,b)=>a.slot<b.slot?-1:a.slot>b.slot?1:0)
const hash=(s:string)=>createHash('sha256').update(s).digest('hex')
const planVersion=(plan?:Plan)=>hash(JSON.stringify(plan??null))
const matters=(refs:Ref[])=>new Set(refs.map(r=>r.path).filter(p=>p.startsWith('事项/')))

// All indices belong to the same saved plan. Slot ties keep residents first,
// followed by explicit moves, then new references in their submitted order.
function arrange(before:Plan,args:Extract<HeartInput,{op:'arrange'}>,validate:(r:Ref)=>Ref){
  const {add=[],move=[],remove=[],events=before.events}=args
  if(![add,move,remove].every(Array.isArray))throw Error('放入、移动、放下均须使用数组')
  if(Object.keys(args).some(k=>!['op','revision','add','move','remove','events'].includes(k)))throw Error('未知思绪变更')
  const taken=new Set<number>()
  const take=(index:number)=>{
    if(!Number.isInteger(index)||!before.refs[index])throw Error('思绪编号无效，请重新查看')
    if(taken.has(index))throw Error('同一引用不能重复移动或放下')
    taken.add(index)
    return before.refs[index]
  }
  const removed=remove.map(index=>({index,...take(index)}))
  const moved=move.map(row=>{
    if(!row||Object.keys(row).length!==2)throw Error('移动需要编号和位置')
    const {index,slot:to}=row,{slot:from,path}=take(index)
    return {index,from,...validate({slot:to,path})}
  })
  const added=add.map(r=>{
    if(!r||Object.keys(r).length!==2)throw Error('放入需要文档和位置')
    if(r.path==='自我.md')throw Error('自我固定在 a01，无需额外选取')
    return validate(r)
  })
  const kept=before.refs.filter((_,i)=>!taken.has(i))
  const refs=ordered([...kept,...moved.map(({slot,path})=>({slot,path})),...added])
  const plan={refs,events:slot(events)}
  const old=matters(before.refs),next=matters(refs)
  const changes={added,moved,removed,
    events:before.events===events?undefined:{from:before.events,to:events},
    matters:{included:[...next].filter(p=>!old.has(p)),excluded:[...old].filter(p=>!next.has(p))}}
  return {plan,changes}
}
const fileText=(p:string)=>readFileSync(p,'utf8')
const validTitle=(s:string)=>typeof s==='string'&&/^(启蒙|梳理印象|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/.test(s)
function directory(p:string){
  if(!lstatSync(p).isDirectory())throw Error('无效目录')
  return p
}
const checked=(p:string)=>{
  if(!lstatSync(p).isFile())throw Error('无效文件')
  return p
}
const subdirs=['意象','印象','经历','关系','能力','造物','认识','见闻','事项']
const validPart=(v:string)=>v&&!/[<>:"\\|?*\x00-\x1f]/.test(v)&&!/[. ]$/.test(v)&&!/^(con|aux|nul|prn|com\d|lpt\d)(\.|$)/i.test(v)
function resolve(base:string,path:string,write=false){
  if(typeof path!=='string'||!path.split('/').every(validPart))throw Error('请使用灵目录内的相对路径')
  const parts=path.split('/'),name=parts.pop()!
  const head=parts[0]
  if(head==='经历'&&write)throw Error('经历只读')
  if(!(parts.length?subdirs.includes(head):/^(原点|自我|算力)\.md$/.test(name))||
    !(head==='经历'?/\.(md|txt|json|jsonl)$/.test(name):name.endsWith(head==='事项'?'.json':'.md'))||write&&path==='原点.md')throw Error('此路径不属于可操作的文档，原点只读')
  let dir=directory(base)
  for(const part of parts){
    dir=join(dir,part)
    if(write&&!existsSync(dir))mkdirSync(dir)
    directory(dir)
  }
  const p=join(dir,name)
  return write&&!lstatSync(p,{throwIfNoEntry:false})?p:checked(p)
}
function catalog(base:string,dir='',trial=false):string[]{
  return readdirSync(join(base,dir),{withFileTypes:true}).flatMap(f=>{
    const path=dir+f.name
    if(trial&&f.isSymbolicLink())throw Error('试跑重试不接受链接 '+path)
    if(trial&&!dir&&f.name==='经历')return []
    if(f.isDirectory()&&(dir||subdirs.includes(f.name)))return catalog(base,path+'/',trial)
    if(!f.isFile())return []
    try{resolve(base,path);return [path]}catch{return []}
  })
}

export type Delivery={tick:number,actions?:FinishedAction[],events:{path:string,text:string}[],messages:Reminder[]}
export type Trigger={delivery:Delivery,remove:Map<string,string>}
type Memory={completed?:{id:string,tick:number}[],enrolled?:boolean,plan?:Plan,pending:Reminder[],blocked?:number,last?:number,run?:string}
// The first retry request reuses the recorded brain verbatim. Subsequent
// requests weave from this independent copy of the failed thought's documents.
export function trialSnapshot(base:string,title:string,brain:string){
  if(!validTitle(title)||title===reviewer)throw Error('试跑思维名称无效')
  function mindAt(root:string,name:string){
    const minds=directory(join(directory(root),'思维'))
    return directory(join(minds,name))
  }
  const mind=mindAt(base,title)
  function read(path:string){
    const stat=lstatSync(path)
    if(!stat.isFile()||stat.nlink!==1)throw Error('试跑重试只接受无链接的普通文件')
    return fileText(path)
  }
  if(read(join(mind,'脑海.json'))!==brain)throw Error('重试前脑海已变化')
  const {plan}:Memory=JSON.parse(read(join(mind,'心中.json')))
  const files=new Map(catalog(base,'',true).map(path=>[path,read(resolve(base,path))]))
  if(plan){
    slot(plan.events)
    if(!Array.isArray(plan.refs))throw Error('试跑思绪无效')
    for(const ref of plan.refs){
      slot(ref.slot)
      if(!files.has(ref.path))throw Error('试跑思绪引用不在文档目录内')
    }
  }
  files.delete('原点.md')
  files.delete('意象/世界意象.md')
  return (target:string,put:(path:string,value:string)=>void)=>{
    for(const [path,text] of files)put(resolve(target,path,true),text)
    if(plan)put(join(mindAt(target,'启蒙'),'心中.json'),JSON.stringify({plan,pending:[]},null,2))
  }
}
export function heartSpace(base:string,title:string,put:(path:string,value:string)=>void,linkedFile?:(link:string)=>string,completedAction?:(id:string)=>FinishedAction|undefined){
  if(!validTitle(title))throw Error('思维名称无效')
  const minds=directory(join(directory(base),'思维'))
  const dir=directory(join(minds,title)),file=join(dir,'心中.json')
  const raw=existsSync(file)?fileText(checked(file)):''
  const data:Memory=raw?JSON.parse(raw):{pending:[]}
  const fixed=(first:boolean)=>[
    ...(first?[{slot:'a00',path:'原点.md',text:doc('原点.md')}]:[]),
    {slot:'a01',path:'自我.md',text:doc('自我.md')}
  ]
  const revision=planVersion(data.plan)
  const save=()=>{
    if((existsSync(file)?fileText(checked(file)):'')!==raw)throw Error('心中已变化，请重新查看')
    put(file,JSON.stringify(data,null,2))
  }
  const doc=(path:string)=>fileText(resolve(base,path))
  function validateRef(r:Ref){
    const text=doc(r.path)
    if(r.path.startsWith('事项/'))matter(text)
    return {slot:slot(r.slot),path:r.path}
  }
  function inspect(now:number){
    const tick=tickAt(now)
    const rows=(data.plan?.refs??[]).map(({path,slot},index)=>{
      const ref={path,slot,index}
      try{
        const text=doc(ref.path)
        let rule:Matter|undefined
        if(ref.path.startsWith('事项/')){
          try{rule=matter(text)}catch{return {...ref,text,warning:'格式无效，不触发'}}
        }
        return {...ref,text,rule,due:!!rule&&due(rule,tick)}
      }catch(e){return {...ref,error:String(e)}}
    })
    return {title,tick,period,next:(tick+1)*period,revision,...data,rows}
  }
  const brain=join(dir,'脑海.json')
  const needsOrigin=()=>title==='启蒙'&&(!existsSync(brain)||fileText(checked(brain)).trim()==='null')
  const view=(now:number)=>({...inspect(now),fixed:fixed(needsOrigin()),catalog:catalog(base),thoughts:readdirSync(minds).filter(validTitle)})
  function apply(args:HeartInput,now:number,scope?:StageHeart|'trial'){
    const stage=scope==='trial'?undefined:scope
    const schedule=(thought:string,enrolled?:boolean)=>scope==='trial'?'独立试跑，不自动唤醒':
      stage?stage.acceptTarget?.(thought)?'场内时点':'不参与场内唤醒':enrolled?'已接入刻度':'未接入刻度'
    if(args.op==='heart'){
      const current={...view(now),schedule:schedule(title,data.enrolled)}
      if(!stage)return current
      // A theater tick is a sequence number. The host's wall clock doesn't apply.
      const {period,next,thoughts,enrolled,...rest}=current
      return {...rest,thoughts:thoughts.filter(t=>stage.acceptTarget?.(t))}
    }
    if(args.op==='document'){
      const {path,text}=args
      if(text===undefined){
        const value=stage?.readLetter?.(path)??(linkedFile&&path.startsWith('行动/')?linkedFile(path):doc(path))
        return {path,text:value,version:hash(value)}
      }
      if(typeof text!=='string')throw Error('文档正文需要字符串')
      if(path.startsWith('事项/'))matter(text)
      const file=resolve(base,path,true)
      if(args.version!==undefined&&args.version!==(existsSync(file)?hash(fileText(file)):''))throw Error('原文件已变化')
      put(file,text)
      return {path,version:hash(text)}
    }
    if(args.op==='arrange'){
      const append=args.revision===undefined&&args.add?.length&&!args.move&&!args.remove&&args.events===undefined
      if(!append&&args.revision!==revision)throw Error('需要最新心中版本，请重新查看')
      if(!args.add?.length&&!args.move?.length&&!args.remove?.length&&args.events===undefined)throw Error('没有指定要调整的思绪')
      const {plan,changes}=arrange(data.plan??{refs:[],events:'z99'},args,validateRef)
      data.plan=plan
      save()
      return {title,plan,revision:planVersion(plan),changes}
    }
    if(args.op==='compose'){
      if(args.revision!==undefined&&revision!==args.revision)throw Error('心中已变化，请重新查看')
      if(!Array.isArray(args.refs))throw Error('需要 refs 数组')
      const refs=ordered(args.refs.map(validateRef).filter(r=>r.path!=='自我.md'))
      data.plan={refs,events:slot(args.events??data.plan?.events??'z99')}
      save()
      return {title,plan:data.plan}
    }
    if(args.op==='remind'){
      if(typeof args.text!=='string'||!args.text.trim())throw Error('提醒不能为空')
      if(stage&&!stage.acceptTarget?.(args.target))throw Error('请指定本场可提醒的常规思维')
      const target=heartSpace(base,args.target,put)
      const message={id:randomUUID(),text:args.text,tick:tickAt(now)+1}
      target.queue(message)
      return {...message,queued:true,schedule:schedule(args.target,target.enrolled)}
    }
    throw Error('未知构思操作')
  }
  function triggers(now:number,opening=true,warn:(message:string)=>void=console.error){
    const tick=tickAt(now)
    if(Math.max(data.last??-1,data.blocked??-1)>=tick)return
    const messages=data.pending.filter(m=>m.tick<=tick)
    const remove=new Map<string,string>()
    const events:Delivery['events']=[]
    for(const path of matters(data.plan?.refs??[])){
      let rule:Matter,text:string
      try{text=doc(path);rule=matter(text)}catch{continue}
      if(!due(rule,tick))continue
      if('until' in rule)remove.set(path,hash(text))
      events.push({path,text:rule.text})
    }
    const actions:FinishedAction[]=[]
    if(opening&&title===reviewer&&completedAction){
      for(const source of data.completed??[]){
        if(source.tick>tick)continue
        try{
          const action=completedAction(source.id)
          if(action)actions.push(action)
          else warn('待梳理行动缺少可交接的思考 '+source.id)
        }catch(e){warn('待梳理行动无法读取 '+source.id+' '+String(e))}
      }
    }
    if(!events.length&&!messages.length&&!actions.length)return
    const delivery:Delivery={tick,events,messages,...(actions.length?{actions}:{})}
    return {delivery,remove}
  }
  function frame(now:number,delivery?:Delivery|Delivery[],remove?:Map<string,string>,opening=true,first=false){
    const {rows,plan}=inspect(now)
    const onlyImpressions=title===reviewer&&opening
    const materials=rows.flatMap(r=>{
      if(r.path==='自我.md'||first&&r.path==='原点.md'||onlyImpressions&&!r.path.startsWith('印象/'))return []
      if('error' in r)throw Error('心中文档无法读取 '+r.path+' '+r.error)
      if(remove?.has(r.path)&&remove.get(r.path)===hash(r.text))return []
      return [{slot:r.slot,path:r.path,text:r.text}]
    })
    const deliveries=Array.isArray(delivery)?delivery:delivery?[delivery]:[]
    for(const entry of deliveries)materials.push({slot:plan?.events??'z99',path:'新事件/'+entry.tick,text:JSON.stringify(entry)})
    return {active:true,planned:true,rows:ordered([...fixed(first),...materials])}
  }
  return {apply,inspect,view,triggers,frame,needsOrigin,exists:!!raw,enrolled:data.enrolled,blocked:data.blocked,last:data.last,
    block(n:number){data.blocked=n;save()},
    configure(enrolled?:boolean,blocked?:number){
      data.enrolled=enrolled
      if(blocked!==undefined)data.blocked=Math.max(data.blocked??-1,blocked)
      save()
    },
    collect(id:string,ended:number){
      if(title!==reviewer||!data.enrolled||data.completed?.some(a=>a.id===id))return
      ;(data.completed??=[]).push({id,tick:tickAt(ended)+1})
      save()
    },
    queue(message:Reminder){data.pending.push(message);save()},
    reserve(tick:number,id:string){
      if(data.last!==undefined&&data.last>=tick)throw Error('此刻度已处理')
      data.last=tick
      data.run=id
      save()
    },
    delivered({delivery,remove}:Trigger){
      const ids=new Set(delivery.messages.map(m=>m.id))
      const completed=new Set(delivery.actions?.map(a=>a.trail.id))
      if(!ids.size&&!remove.size&&!completed.size)return
      if(completed.size)data.completed=data.completed?.filter(a=>!completed.has(a.id))
      data.pending=data.pending.filter(m=>!ids.has(m.id))
      if(data.plan)data.plan.refs=data.plan.refs.filter(({path})=>{
        if(!remove.has(path))return true
        // A new version may have been written while Core was preparing this request.
        try{return remove.get(path)!==hash(doc(path))}catch{return true}
      })
      save()
    }}
}
