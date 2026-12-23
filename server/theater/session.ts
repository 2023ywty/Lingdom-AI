import {expression} from './dialogue.ts'
import {binding,opening,planAction} from './plan.ts'
import {existsSync} from 'node:fs'
import {join} from 'node:path'
import {isDeepStrictEqual} from 'node:util'
import {actions,type WorkerFactory} from '../actions.ts'
import {storage,presets,type Store,type Model} from '../store.ts'
import {period} from '../heart.ts'
import {allowed,integer,settings} from './config.ts'
import {actor,branchRoot,letterBody,letterPath,minds,nextHeart,post,read,reconcileAppends,save,type State,type Job,type Run,type Notice,type Post} from './ensemble.ts'
import {advance,define,guide,nextChange,nextWake} from './props.ts'
import {officeView,officeAct,officeGuide,officeNext,officeTick} from './office.ts'
import {readDesk} from './office-data.ts'
import {blockedSource,counts,recovery} from './recovery.ts'
import {usage} from '../usage.ts'
import type {Cast,Performance,TheaterCommand} from './contract.ts'

const running=(s:State)=>s.phase==='opening'||s.phase==='running'
export function session(dir:string,s:State,assets:string,core:string,worker?:WorkerFactory,now=Date.now,services?:Pick<Store,'http'|'terminal'|'search'|'root'|'boxes'>){
  const stores=new Map<string,Store>(),controls=new Map<string,ReturnType<typeof actions>>()
  const tasks=new Map(Object.entries(s.jobs))
  const blocked=new Set(s.phase==='ended'?[]:s.blocked.map(j=>blockedSource(s,j)))
  for(const r of s.runs){
    if(blocked.has(r)){
      // Missing evidence must not turn a known request into a fresh opening.
      try{
        const saved=counts(dir,r)
        if(saved.round<(r.round??0)||saved.received<(r.received??0))r.missingEvidence=true
        else{
          delete r.missingEvidence
          Object.assign(r,saved,{resultPending:r.resultPending||saved.resultPending})
        }
      }catch{r.missingEvidence=true}
    }else if(r.received===undefined){
      if(r.total!=null&&r.round!=null)Object.assign(r,{received:r.round,unknown:0})
      else try{Object.assign(r,counts(dir,r))}catch{/* Missing evidence must not break archived playback. */}
    }
  }
  const outbox=s.outbox??=[]
  const dialogue=s.script.dialogue
  const starters=dialogue?s.cast.slice(0,1):s.cast
  const spoke=()=>s.events.some(e=>e.kind==='dialogue'&&e.tick===s.tick)
  const office=s.office,box=s.sandbox
  if(box&&!services)throw Error('本场缺少沙箱服务')
  const shared=box?{...services!,target:binding(s)}:services
  let stopping:Promise<void>|undefined
  const sight=(c:Cast)=>officeView(office!,s.cast.indexOf(c),s.tick)
  const linkFor=(id:string)=>office||box?'信件/'+id+'/正文.md':letterPath(dir,id)
  const delivered=(l:Post,id:string)=>l.due<=s.tick&&l.recipients.some(r=>r.actor===id)
  const reference=(l:Post)=>({来自:l.from,留言:l.summary,地址:l.deliveryLink??l.link})
  // A judgment covers a batch. Its sources neither assert that each letter was read
  // nor grant access. Resolve only the recipient's delivered envelopes, never bodies.
  function message(n:Notice){
    if(!n.batch?.length)return n.text
    const ids=new Set(n.batch)
    const letters=s.letters.filter(l=>ids.has(l.id)&&delivered(l,n.actor)).map(reference)
    return letters.length?{[n.failed?'收信失败':'判断']:n.text,脉络:{本批来信:letters}}:n.text
  }
  function forwardFailure(job:Job,detail:Record<string,unknown>){
    s.notices.push({actor:job.actor,thought:'启蒙',due:s.tick+1,delivery:'wait',batch:job.batch,failed:true,
      text:JSON.stringify({...detail,原事件:job.text})})
  }
  let timer:NodeJS.Timeout|undefined,closing=false
  const event=(kind:string,text:string,visible=false,actor?:string,run?:string)=>
    s.events.push({kind,text,public:visible,at:now(),tick:s.tick,actor,run,
      ...(visible&&office?{positions:[...office.positions]}:{})})
  const changes=()=>s.events.slice(s.cursor).filter(e=>e.public).map(e=>e.text)
  function flush(){
    s.jobs=Object.fromEntries(tasks)
    s.queued=s.phase==='ended'?0:s.notices.length+s.letters.filter(l=>l.due>s.tick).length+s.blocked.length+outbox.length
    save(dir,s)
  }
  function suspend(reason:string){
    clearTimeout(timer)
    delete s.next
    s.phase='paused'
    s.reason=reason
    event('pause',reason)
    flush()
    if(box)pauseWorkers()
  }
  function pauseWorkers(){
    for(const control of controls.values())for(const live of control.running())
      if(!live.stopping&&!live.pausing)control.act({op:'pause',id:live.id})
  }
  function guard(run:()=>void){
    try{run()}catch(e){if(s.phase!=='ended')suspend(String(e));else console.error(e)}
  }
  const active=()=>s.runs.filter(r=>r.status==='running')
  const targets=(c:Cast)=>minds(stores.get(c.id)!,c,s)
  function team(c:Cast){
    const store=storage(branchRoot(dir,c.id),assets,undefined,true,shared)
    stores.set(c.id,store)
    const control=actions(store,core,worker,now,{
      shared:!!services,
      tick:()=>s.tick,
      perception:office?()=>sight(c):undefined,
      readLetter(path){
        if(typeof path!=='string'||!path)return
        const letter=s.letters.find(l=>delivered(l,c.id)
          &&(l.link===path||l.deliveryLink===path||'信件/'+l.id+'/正文.md'===path||letterPath(dir,l.id)===path))
        if(letter)return letterBody(dir,letter.id)
      },
      acceptTarget:thought=>targets(c).includes(thought),
      branch(id,thought){
        const run=s.runs.find(r=>r.id===id)!
        ;(run.branches??=[]).push(thought)
        flush()
      },
      send(_,letter,source){
        if(s.phase==='ended'||closing)throw Error('本场已结束')
        if(dialogue)throw Error(dialogue==='native'?'本场以最终回答交流':'轮流对话请使用 scene.speak')
        const item=post(dir,s,c,letter,source,now(),stores)
        event('sent',c.address+' → '+letter.to+' · '+letter.summary,false,c.id,'run' in source?source.run:undefined)
        flush()
        return office||box?{...item,link:linkFor(item.id)}:item
      },
      tool(live,input){
        if(live.stopping)throw Error('行动已停止')
        const {title,spec}=store.scope(live)
        if(!spec.stage||!live.round)throw Error('没有场内请求')
        return tool(c,title,spec,live.id,input)
      },
      finished(id){guard(()=>finished(id))}
    })
    controls.set(c.id,control)
  }
  function tool(c:Cast,title:string,spec:Model,run:string|undefined,raw:unknown){
    if(closing||s.phase==='ended')throw Error('行动已结束')
    const a=raw as Record<string,any>,p=s.prefs[c.id]
    if(dialogue&&!['observe','settings',dialogue==='native'?'silence':'speak'].includes(a?.op))throw Error('轮流对话不安排其他唤醒')
    switch(a?.op){
      case 'silence':{
        if(dialogue!=='native'||!run||tasks.get(run)?.actor!==c.id)throw Error('仅当前原生对话行动可选择沉默')
        event('silence',c.address+' 选择沉默',false,c.id,run)
        flush()
        return {silence:true}
      }
      case 'speak':{
        if(!dialogue||s.phase==='ready'||c.id!==s.cast[s.tick%2].id||typeof a.text!=='string'||!a.text.trim())
          throw Error('仅本次对话的发言者可以发送非空文字')
        event('dialogue',a.text,true,c.id,run)
        flush()
        return {发言已记录:true,对方:s.cast[1-s.tick%2].address}
      }
      case 'observe':
        if(dialogue==='native')return {tick:s.tick,address:c.address,settings:p,models:presets,
          events:s.events.filter(e=>e.public&&e.kind==='dialogue')
            .map(e=>({tick:e.tick,from:s.cast.find(a=>a.id===e.actor)?.address,text:e.text}))}
        return {tick:s.tick,scene:office?sight(c):s.script.scene,address:c.address,
        events:s.events.filter(e=>e.public&&(!office||e.kind==='letter'||e.kind==='prop'))
          .map(e=>office?{tick:e.tick,kind:e.kind,from:s.cast.find(a=>a.id===e.actor)?.address,text:e.text}:e),
        props:s.props.map(p=>p.owner===c.address?p:{name:p.name,owner:p.owner,state:p.state}),format:guide,
        operations:office?officeGuide(s.cast.indexOf(c)):undefined,models:office?[s.script.model]:presets,settings:p}
      case 'act':{
        if(!office||typeof a.text!=='string')throw Error('没有此现场操作')
        const effect=officeAct(office,s.cast.indexOf(c),s.tick,a.text,readDesk)
        if(effect.public)event('act',effect.public,true,c.id,run)
        flush()
        return effect.result
      }
      case 'settings':
        if(office&&(a.model!=null&&a.model!==s.script.model.model||a.effort!=null&&a.effort!==s.script.model.effort))
          throw Error('本场统一使用 Luna low')
        settings(p,title,a,spec)
        event('settings',JSON.stringify(p),false,c.id,run)
        flush()
        return p
      case 'plan':
        if(!integer(a.at,s.tick+1)||typeof a.text!=='string'||!a.text.trim())throw Error('请指定未来时点与内容')
        s.notices.push({actor:c.id,thought:'启蒙',due:a.at,text:a.text,delivery:'wait'})
        event('plan',c.address+' · 第 '+a.at+' 时点 · '+a.text,false,c.id,run)
        flush()
        return {at:a.at}
      case 'prop':{
        const result=define(s.props,c.address,a.text,s.cast.map(x=>x.address),s.tick)
        event('prop',result,true,c.id,run)
        flush()
        return {result}
      }
      default:throw Error('无效的场景操作')
    }
  }
  // Persist the whole tick before starting its first worker. Each dispatch replaces
  // one outbox item with a running job in the same state-file update.
  function launchBatch(){
    if(!outbox.length)return
    flush()
    while(outbox.length){
      const job=outbox.shift()!
      try{dispatch(job)}catch(e){
        if(![...tasks.values()].includes(job))outbox.unshift(job)
        throw e
      }
    }
    flush()
  }
  function dispatch(job:Job){
    const c=actor(s,job.actor),store=stores.get(c.id)!
    // launchBatch has persisted the wake. A restart before launch can safely
    // acknowledge it again by the original reminder ids and matter hashes.
    if(job.ack){
      store.space(c.name,job.thought).delivered({delivery:JSON.parse(job.text).事项,remove:new Map(job.ack)})
      delete job.ack
    }
    if(job.retry){
      const {actor:owner,run,round}=job.retry
      const source=s.runs.find(r=>r.id===run&&r.actor===c.id&&r.status==='failed')
      if(!source||owner!==c.id||source.kind!==job.kind||source.thought!==job.thought)
        throw Error('不能重发其他行动的请求')
      const input=store.stageRetry(c.name,run,round).write()
      return launch(job,input,{retryOf:run,retryRound:round,branches:source.branches?.slice()},'重发第 '+round+' 次请求')
    }
    const plan=planAction(s,c,job,targets)
    if(!plan.create){
      forwardFailure(job,{错误:plan.reason,思维:job.thought})
      event('failure',plan.failure+'，交给持续性思维',false,c.id)
      return
    }
    launch(job,plan.create(store),{},plan.action)
  }
  function launch(job:Job,input:ReturnType<Store['stageRun']>,retry:Pick<Run,'retryOf'|'retryRound'|'branches'>,label:string){
    const c=actor(s,job.actor)
    const run:Run={actor:c.id,thought:job.retry?job.thought:input.thought,id:input.id,kind:job.kind,tick:s.tick,status:'running',attempt:job.attempt,model:input.model,effort:input.effort,...retry}
    s.runs.push(run)
    tasks.set(run.id,job)
    event('start',c.address+' · '+label,false,c.id,run.id)
    flush()
    try{controls.get(c.id)!.start(input)}catch{finished(run.id)}
  }
  function finished(id:string){
    const run=s.runs.find(r=>r.id===id)!,job=tasks.get(id)!
    const c=actor(s,run.actor),store=stores.get(c.id)!
    const d=store.detail(id),{summary:m}=d
    Object.assign(run,usage(d.requests.length,d.receipts),{final:m.final,error:m.error,status:m.status,resultPending:m.resultPending})
    if(!d.pause||closing)reconcileAppends(s,job,d.requests)
    if(s.phase==='ended'||closing||m.status==='interrupted'){
      if(s.phase!=='ended'){
        run.status='interrupted'
        if(!job.interrupt)s.blocked.push({...job,blockedRun:id})
      }
      tasks.delete(id);flush();return
    }
    if(d.pause){
      const question=d.inbox.find(x=>x.kind==='question'&&!x.answer)
      if(question?.kind==='question')run.pending={token:question.id,question:question.text}
      // The same action is resumed explicitly after exhausting its segment.
      if(d.pause.reason==='input'&&!question&&running(s)){resumeRun(run);return}
      suspend(c.address+' · '+(question?'等待答复':'行动暂停，继续后续发原行动'))
      return
    }
    tasks.delete(id)
    const judgment=join(store.root,'行动','唤醒-'+id,'判断.json')
    const result=existsSync(judgment)?read<any>(judgment):undefined
    if(job.kind==='mail'&&m.status==='done'){
      if(!targets(c).includes(result?.target)||typeof result?.judgment!=='string'||!result.judgment.trim()||!['wait','append','interrupt'].includes(result?.delivery)){
        run.status='failed';run.error='判断缺失或无效'
      }else{
        s.notices.push({actor:c.id,thought:result.target,text:result.judgment,due:s.tick+1,delivery:result.delivery,batch:job.batch})
        event('judgment',c.address+' → '+result.target+' · '+result.judgment,false,c.id,id)
      }
    }
    if(dialogue==='native'&&run.status==='done'){
      const silent=s.events.some(e=>e.kind==='silence'&&e.run===id)
      const text=silent?'':expression(d.receipts.at(-1))
      if(text)event('dialogue',text,true,c.id,id)
    }
    event('result',c.address+' · '+run.status+(run.error?' · '+run.error:''),false,c.id,id)
    if(run.status!=='done'&&!(run.status==='stopped'&&job.interrupt)){
      const retries=s.prefs[c.id].retries??s.script.retries
      // Never replay completed tools or spend a fresh retry budget on a rejected judgment.
      if(!job.retry&&run.status==='failed'&&!result&&!m.resultPending&&!d.receipts.length&&job.attempt<retries&&running(s)){
        dispatch({...job,attempt:job.attempt+1})
        return
      }
      if(job.kind==='mail'||job.thought!=='启蒙'){
        forwardFailure(job,{失败行动:id,原因:run.error??run.status})
      }else{
        s.blocked.push({...job,blockedRun:id})
        suspend(c.address+' · '+(run.error??run.status))
        return
      }
    }
    flush()
    if(dialogue&&s.phase==='paused'&&run.status==='done'&&!spoke())return end('未发言，对话停止')
    if(running(s))settle()
  }
  function resumeRun(r:Run){
    const store=stores.get(r.actor)!,pause=store.detail(r.id).pause
    if(!pause||r.pending)throw Error('请先处理待答复的问题')
    const job=store.resume(r.id,pause.after,10)
    r.status='running'
    flush()
    try{controls.get(r.actor)!.start(job)}catch{finished(r.id)}
  }
  function mail(tick:number){
    const groups=new Map<string,Job>()
    const deliveries=s.letters.filter(l=>l.due===tick).map(l=>({
      l,text:l.to==='公开'?letterBody(dir,l.id):l.summary
    }))
    const events=changes()
    s.tick=tick
    event('tick','第 '+s.tick+' 时点')
    s.cursor=s.events.length
    for(const {l,text} of deliveries){
      const publicLetter=l.to==='公开',link=linkFor(l.id)
      // The recipient may still hold this address after another relocation.
      if(link!==l.link)l.deliveryLink=link
      event('letter',text,publicLetter,s.cast.find(c=>c.address===l.from)?.id)
      for(const {actor,thought} of l.recipients){
        const key=actor+'/'+thought
        const group:Job=groups.get(key)??{actor,thought,attempt:0,kind:'mail',text:''}
        ;(group.batch??=[]).push(l.id)
        group.text+=JSON.stringify({...reference(l),收件:l.to})+'\n'
        groups.set(key,group)
      }
    }
    return {groups,events}
  }
  function deliver(c:Cast,thought:string,list:Notice[],wakes:Job[]){
    const store=stores.get(c.id)!,control=controls.get(c.id)!
    const live=control.running().find(l=>l.thought===thought)
    const accepted=list.map(n=>allowed(n.delivery,s.prefs[c.id].disturb[thought]))
    if(live){
      if(accepted.includes('interrupt')&&!live.pending&&!live.stopping){
        tasks.get(live.id)!.interrupt=true
        control.act({op:'stop',id:live.id})
        event('interrupt',c.address+' · 中止当前请求，判断保留到下一可用时点',false,c.id,live.id)
      }else if(!live.closed&&!live.stopping&&live.round){
        const append=list.filter((_,i)=>accepted[i]==='append')
        if(append.length){
          const text=append.map(message).map(m=>typeof m==='string'?m:JSON.stringify(m)).join('\n')
          const token=store.interact(live.id,{kind:'input',text},live,'stage:append')
          const job=tasks.get(live.id)!
          ;(job.appended??={})[token]=append
          event('append',c.address+' · 已排入下一自然请求 · '+token,false,c.id,live.id)
          return append
        }
      }
      return []
    }
    const hit=store.space(c.name,thought).triggers(s.tick*period)
    if(list.length||hit){
      const text=JSON.stringify({消息:list.map(message),事项:hit?.delivery})
      wakes.push({actor:c.id,thought,attempt:0,text,kind:'wake',ack:hit?[...hit.remove]:undefined})
    }
    return list
  }
  function step(){
    if(!s.opened)throw Error('开幕尚未完成')
    if(dialogue){
      if(!spoke())return end('未发言，对话停止')
      if(s.script.endTick&&s.tick+1>=s.script.endTick)return end('到达指定落幕时点')
      const c=s.cast[(s.tick+1)%2]
      stores.get(c.id)!.enforce()
      const job=opening(c)
      s.tick++
      if(s.tick>1)job.kind='wake'
      outbox.push(job)
      s.phase='running'
      delete s.reason
      event('tick','第 '+s.tick+' 时点')
      launchBatch()
      return
    }
    const next=nextTick()
    const tick=s.skipIdle&&active().length===0&&Number.isFinite(next)?next:s.tick+1
    const {groups,events}=mail(tick)
    if(office){
      const change=officeTick(office,tick)
      if(change.public)event('act',change.public,true)
      for(const i of change.wake)s.notices.push({actor:s.cast[i].id,thought:'启蒙',due:tick,
        delivery:'append',text:change.public??JSON.stringify(sight(s.cast[i]))})
    }
    for(const change of advance(s.props,s.tick,events)){
      event('prop',change.text,true)
      if(change.wake){
        const c=s.cast.find(a=>a.address===change.wake)!
        const key=c.id+'/启蒙'
        const group=groups.get(key)??{actor:c.id,thought:'启蒙',attempt:0,kind:'mail' as const,text:''}
        group.text+=JSON.stringify({观察:change.text})+'\n'
        groups.set(key,group)
      }
    }
    if(s.script.endTick&&s.tick>=s.script.endTick){end('到达指定落幕时点');return}
    const wakes:Job[]=[]
    try{for(const c of s.cast){
      const store=stores.get(c.id)!
      store.enforce()
      for(const thought of targets(c)){
        const due=s.notices.filter(n=>n.actor===c.id&&n.thought===thought&&n.due<=s.tick)
        const sent=deliver(c,thought,due,wakes)
        s.notices=s.notices.filter(n=>!sent.includes(n))
      }
    }}finally{outbox.push(...wakes,...groups.values())}
    launchBatch()
    if(running(s))settle()
  }
  function nextTick(){
    let next=office?officeNext(office,s.tick)??Infinity:Infinity
    for(const l of s.letters)if(l.due>s.tick)next=Math.min(next,l.due)
    for(const n of s.notices)next=Math.min(next,Math.max(s.tick+1,n.due))
    for(const c of s.cast)next=Math.min(next,nextHeart(stores.get(c.id)!,c,s))
    const events=changes()
    if(!Number.isFinite(next))next=nextWake(s.props,s.tick,events)??Infinity
    // A decorative change cannot keep a show alive. While it is alive, it must still be applied.
    return Number.isFinite(next)?Math.min(next,nextChange(s.props,s.tick,events)??Infinity,s.script.endTick??Infinity):Infinity
  }
  const openedAll=()=>starters.every(c=>s.runs.some(r=>r.actor===c.id&&r.kind==='opening'&&r.status==='done'))
  function settle(){
    if(!running(s)||outbox.length)return
    if(!s.opened){
      if(active().length||s.blocked.length)return
      if(!openedAll())return suspend('开幕仍有未完成的分支，请核对行动记录')
      s.opened=true;s.phase='running'
      if(!dialogue)event('ready','全部入场行动已结束')
    }
    if(dialogue){
      if(active().length)return
      if(!spoke())return end('未发言，对话停止')
      if(s.script.endTick&&s.tick+1>=s.script.endTick)return end('到达指定落幕时点')
      return suspend('等待下一步 · '+s.cast[1-s.tick%2].address+' 接话')
    }
    if(!active().length&&!Number.isFinite(nextTick())){end('集体沉默，无后续唤醒');return}
    if(s.next!==undefined){flush();return}
    const seconds=s.script.phases?.findLast(p=>p.from<=s.tick)?.seconds??s.script.seconds
    s.next=now()+seconds*1000
    timer=setTimeout(()=>guard(()=>{delete s.next;step()}),seconds*1000)
    timer.unref()
    flush()
  }
  function end(reason:string){
    clearTimeout(timer)
    delete s.next
    const started=s.phase!=='ready'
    s.phase='ended';s.reason=reason
    event('finish',reason,true)
    flush()
    for(const control of controls.values())for(const l of control.running())if(!l.stopping)control.act({op:'stop',id:l.id})
    if(box&&started)stopping=services!.boxes.stopOnEnd(box.id,s.id).catch(e=>{
      event('failure','沙箱停机未确认 · '+String(e))
      flush()
    }).finally(()=>{stopping=undefined})
  }
  function initialize(){for(const c of s.cast)if(!controls.has(c.id))team(c)}
  function recover(){
    // The action file is durable before the worker callback updates the show.
    // Recover that callback without re-running a completed tool or model request.
    if(s.phase!=='ended'){
      s.phase='paused';s.reason='服务中断，请核对行动后再继续'
      delete s.next
    }
    for(const r of s.runs)if(r.status==='running'){
      if(s.phase!=='ended'&&tasks.has(r.id)){
        const c=actor(s,r.actor)
        if(!stores.has(c.id))team(c)
        finished(r.id)
      }else{
        r.status='interrupted'
        tasks.delete(r.id)
      }
    }
    if(s.phase!=='ended'&&!s.opened){
      for(const c of starters)if(!s.runs.some(r=>r.actor===c.id&&r.kind==='opening'&&(r.status==='done'||r.status==='paused'))
          &&![...outbox,...s.blocked].some(j=>j.actor===c.id&&j.kind==='opening'))
        s.blocked.push({actor:c.id,thought:'启蒙',kind:'opening',attempt:0,text:''})
    }
    flush()
  }
  function command(input:TheaterCommand){
    if(s.phase==='ended')throw Error('本场已落幕')
    if(box&&(input.do==='open'||input.do==='resume'||input.do==='step'))services!.boxes.requireRunning(box.id)
    initialize()
    switch(input.do){
      case 'tool':{
        if(active().length||!(s.phase==='ready'||s.phase==='paused'))throw Error('仅在准备中或暂停且行动已结束时可操作')
        const c=actor(s,input.actor)
        return JSON.stringify(tool(c,'启蒙',s.prefs[c.id].base??s.script.model,undefined,input.args))
      }
      case 'open':
        if(s.phase!=='ready')throw Error('不能重复开幕')
        for(const store of stores.values())store.enforce()
        s.phase='opening'
        event('open',s.script.scene||s.title,true)
        guard(()=>{
          for(const c of starters)outbox.push(opening(c))
          launchBatch()
          settle()
        })
        break
      case 'answer':{
        const run=s.runs.find(r=>r.id===input.run)
        if(!run)throw Error('没有此行动')
        const control=controls.get(run.actor)!
        if(control.active(run.id)?.pending?.token===input.token)control.act({op:'input',id:run.id,token:input.token,text:input.text})
        else if(run.pending&&run.pending.token===input.token){
          control.act({op:'interact',id:run.id,entry:{kind:'input',token:input.token,text:input.text}})
          const other=stores.get(run.actor)!.detail(run.id).inbox.find(x=>x.kind==='question'&&!x.answer)
          if(other?.kind==='question')run.pending={question:other.text,token:other.id}
          else delete run.pending
        }else throw Error('答复已失效')
        break
      }
      case 'end':end('羽主动结束');break
      case 'pause':
        if(!running(s))throw Error('当前未运行')
        suspend('手动暂停推进')
        // Pause Core at the next request boundary too. In-flight work can still settle.
        if(office||dialogue)pauseWorkers()
        break
      case 'idle':
        if(typeof input.skip!=='boolean')throw Error('无效的空闲设置')
        s.skipIdle=input.skip
        break
      case 'step':
        if(s.phase!=='paused'||active().length||s.blocked.length||outbox.length||s.runs.some(r=>r.status==='paused'))throw Error('仅在暂停且行动已结算时可单步推进')
        if(!s.opened&&!openedAll())throw Error('首次行动尚未全部完成')
        s.opened=true
        guard(step)
        break
      case 'resume':{
        if(s.phase!=='paused'||s.runs.some(r=>r.pending))throw Error('请先处理待答复的问题或核对场次状态')
        if((office||box)&&active().length)throw Error('请等在途行动停稳')
        if(s.blocked.length&&input.retryInterrupted!==true)throw Error('请核对已发生的操作，再明确重试未完成行动')
        const {retryRequests,retryBlocked}=recovery(s)
        if(retryBlocked)throw Error(retryBlocked)
        if(!isDeepStrictEqual(input.retryRequests,retryRequests))throw Error('请刷新观演页，核对本次需要重发的请求')
        for(const {actor:owner,run,round} of retryRequests??[])
          stores.get(owner)!.stageRetry(actor(s,owner).name,run,round)
        delete s.reason
        s.phase=s.opened?'running':'opening'
        guard(()=>{
          for(const run of s.runs)if(run.status==='paused')resumeRun(run)
          for(const [i,job] of s.blocked.splice(0).entries())outbox.push({...job,attempt:0,retry:retryRequests?.[i]})
          launchBatch()
          settle()
        })
        break
      }
      default:throw Error('未知场次操作')
    }
    flush()
    return s.id
  }
  function inspect():Performance{
    const {prefs,letters,notices,props,cursor,blocked,outbox,opened,jobs,prior,office,...view}=s
    return {...view,...(office?{office:{seats:office.seats,positions:office.positions}}:{}),...recovery(s),retryRequired:blocked.length>0,runs:view.runs.map(stored=>{
      const live=controls.get(stored.actor)?.active(stored.id)
      let run=stored
      if(live?.round)try{run={...stored,...counts(dir,stored)}}catch{run={...stored,round:live.round}}
      if(s.phase==='ended')return {...run,pending:undefined}
      const pending=live?.pending
      return pending?.question?{...run,pending:{token:pending.token,question:pending.question}}:run
    })}
  }
  function detail(id:string){
    const r=s.runs.find(r=>r.id===id)
    if(!r)throw Error('行动不属于该场次')
    initialize()
    return stores.get(r.actor)!.detail(id,controls.get(r.actor)!.active(id)?.id)
  }
  function disconnect(){
    if(running(s))suspend('共享沙箱已断开，启动原沙箱后可继续')
  }
  return {recover,command,inspect,detail,disconnect,cleaning:()=>!!stopping,busy:()=>active().length>0||running(s),async close(){
    closing=true;clearTimeout(timer)
    if(running(s))suspend('服务关闭，等待手动继续')
    await Promise.all([stopping,...[...controls.values()].map(control=>control.close())])
  }}
}
