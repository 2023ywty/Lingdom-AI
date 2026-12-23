// The real Core encoder and subprocess protocol, synthetic SSE, no subscription.
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {existsSync,mkdirSync,mkdtempDisposableSync,readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import {core,root,runtime} from '../server/entry.ts'
import {actions,type WorkerFactory} from '../server/actions.ts'
import {storage,presets,modelCatalog} from '../server/store.ts'
import {theater} from '../server/theater/index.ts'
import type {Performance} from '../server/theater/contract.ts'

const exe=join(core,'cache/core-research-0.177.1/single_step.exe')
assert.ok(existsSync(exe),'请先构建 single_step 离线探针')
mkdirSync(runtime,{recursive:true})
using local=mkdtempDisposableSync(join(runtime,'mail-fixture-theater-'))
const cwd=join(local.path,'codex-core'),home=join(local.path,'home'),data=join(local.path,'灵域·AI-数据')
mkdirSync(cwd);mkdirSync(home)
const store=storage(data,root)
let officeProbe:'theater'|'theater_pause'|'theater_resume'|'theater_cut'|'theater_retry'='theater'
const worker:WorkerFactory=(_,args,branch)=>{
  return spawn(exe,['--ignored','--exact','mail_worker::run','--nocapture','--quiet'],{
    cwd,windowsHide:true,stdio:['pipe','pipe','pipe'],timeout:30000,
    env:{...process.env,TEMP:home,TMP:home,CODEX_HOME:home,CODEX_TEST_ENVIRONMENT:'local',
      NO_PROXY:'localhost,127.0.0.1,::1',OPENAI_API_KEY:'',CODEX_API_KEY:'',OPENAI_BASE_URL:'',
      CODEX_ACCESS_TOKEN:'',RUST_MIN_STACK:'8388608',TEST_ACTION:JSON.stringify(args),
      TEST_REPLY:branch?officeProbe:'0',LINGYU_STAGE_ROOT:branch}
  })
}
const stage=theater(store,core,worker),original=actions(store,cwd,worker)
try{
  const script=stage.act({op:'theater',do:'save',script:{
    title:'分支联演',scene:'TEST',system:'',seconds:1,model:presets[0],skipIdle:false,retries:2
  }})
  const id=stage.act({op:'theater',do:'prepare',script,seats:['甲','乙'].map(name=>({name,fields:{}}))})
  // The loopback client and production preview must see exactly the same model profile.
  const profile=JSON.parse(readFileSync(modelCatalog,'utf8')).models.find((m:{slug:string})=>m.slug===presets[0].model)
  writeFileSync(join(cwd,'model.json'),JSON.stringify(profile))
  const preview=await stage.preview(id)
  assert.equal(preview.seats.length,2)
  stage.act({op:'theater',do:'open',id})
  for(let i=0;i<300&&stage.busy();i++)await wait(100)
  const show=stage.view(id).show!
  assert.equal(show.phase,'ended',show.reason)
  assert.equal(show.queued,0)
  assert.equal(show.runs.length,6)
  assert.equal(show.events.filter(e=>e.kind==='letter'&&e.public).length,2)
  assert.deepEqual(store.names(),[])
  assert.deepEqual(store.mail.list(),[])
  type Run=Performance['runs'][number]
  const folder=(r:Run,showId=id)=>join(data,'小剧场','场次',showId,'分支',r.actor,'行动','唤醒-'+r.id)
  const record=(r:Run,file:string)=>JSON.parse(readFileSync(join(folder(r),file+'.json'),'utf8'))
  const wire=(r:Run,n:number,showId=id)=>{
    const events=readFileSync(join(folder(r,showId),'事件-'+String(n).padStart(2,'0')+'.jsonl'),'utf8')
    const encoded=events.trimEnd().split('\n').map(line=>JSON.parse(line).event).filter(e=>e[0]==='wire')
    assert.equal(encoded.length,1)
    return encoded[0][3]
  }
  const checkRead=(input:any[],call:string,links:string[])=>{
    const read=input.find(item=>item.type==='function_call'&&item.call_id===call)
    assert.equal(read.namespace,'correspondence')
    assert.equal(read.name,'read_letters')
    assert.deepEqual(JSON.parse(read.arguments).来信,links)
    const {结果}=JSON.parse(input.find(item=>item.type==='function_call_output'&&item.call_id===call).output)
    assert.deepEqual(结果.map((row:any)=>row.地址),links)
    return 结果.map((row:any)=>row.正文) as string[]
  }
  const sessions=new Set<string>()
  for(const c of show.cast){
    const runs=show.runs.filter(r=>r.actor===c.id)
    assert.deepEqual(runs.map(r=>r.kind),['opening','mail','wake'])
    for(const run of runs)assert.equal(run.status,'done',run.error)
    const [open,mail,wake]=runs
    const seat=preview.seats.find(p=>p.actor===c.id)!
    assert.ok(seat.request,seat.error)
    const {at,thread_id,...first}=record(open,'请求-01')
    // The new action has its own key. No model input or tool definition is normalized.
    const normalize=(r:typeof first)=>({...r,keys:r.keys.map((k:string)=>k.startsWith('stage/')?'stage':k),
      parts:r.parts.map((p:{key:string})=>p.key.startsWith('stage/')?{...p,key:'stage'}:p)})
    assert.deepEqual(normalize(first),normalize(seat.request))
    assert.deepEqual(wire(open,1).input,seat.request.input)
    assert.equal(open.tick,0)
    assert.equal(mail.tick,1)
    assert.ok(wake.tick>mail.tick)
    assert.equal(wake.thought,'启蒙')
    assert.notEqual(mail.thought,wake.thought)
    const mother=record(open,'请求-02'),reply=record(open,'回执-02'),child=record(mail,'请求-01')
    assert.ok(mother.tools.visible.includes('stage_action'))
    assert.ok(mother.tools.visible.includes('read_letters'))
    assert.equal(record(open,'行动').toolEdition,'lingyu')
    const tools=wire(open,1).input[0].tools
    for(const [group,name] of [['scene','stage_action'],['correspondence','read_letters'],['correspondence','send_letter'],['mind','inspect_context']])
      assert.ok(tools.find((g:any)=>g.name===group)?.tools.some((f:any)=>f.name===name),group+'.'+name)
    assert.notEqual(child.thread_id,mother.thread_id)
    assert.equal(child.session_id,mother.thread_id)
    const prefix=[...mother.input,...reply.items]
    assert.deepEqual(child.input.slice(0,prefix.length),prefix)
    // The parent's own send_letter arguments already contain its own letter.
    // Only the new material must contain the links and summaries, never bodies.
    const added=JSON.stringify(child.input.slice(prefix.length))
    assert.match(added,/开场短讯/)
    assert.equal(added.match(/正文\.md/g)?.length,2)
    assert.doesNotMatch(added,/开场正文/)
    const before=wire(open,2),after=wire(mail,1)
    assert.equal(after.prompt_cache_key,before.prompt_cache_key)
    assert.equal(after.prompt_cache_key,child.session_id)
    sessions.add(after.prompt_cache_key)
    assert.deepEqual(after.input.slice(0,before.input.length),before.input)
    assert.equal(after.text.format.strict,true)
    assert.equal(after.text.format.type,'json_schema')
    assert.equal(child.corrections_left,2)
    const afterRead=record(mail,'请求-02')
    assert.equal(afterRead.corrections_left,2)
    assert.deepEqual(afterRead.input.slice(0,child.input.length),child.input)
    assert.deepEqual(wire(mail,2).input.slice(0,after.input.length),after.input)
    const links=JSON.parse(after.input.at(-1).content[0].text).事项.trimEnd().split('\n').map((line:string)=>JSON.parse(line).地址)
    assert.equal(links.length,2)
    assert.deepEqual(checkRead(wire(mail,2).input,'letter-read',links),['开场正文','开场正文'])
    assert.equal(record(mail,'请求-03').corrections_left,1)
    assert.deepEqual(record(mail,'判断'),{target:'启蒙',judgment:'已阅',delivery:'append'})
    const next=wire(wake,1).input.at(-1).content[0].text
    assert.doesNotMatch(next,/开场正文/)
    const [notice]=JSON.parse(JSON.parse(next).事项).消息
    assert.equal(notice.判断,'已阅')
    assert.deepEqual(notice.脉络.本批来信.map((row:any)=>row.地址),links)
    assert.deepEqual(checkRead(wire(wake,2).input,'source-read',links),['开场正文','开场正文'])
  }
  assert.equal(sessions.size,2)
  console.log('两席离线预览与实际首请求、回环输入一致。双灵开幕、公开信合并、母输入和回执前缀、独立缓存键、按需读取正文、续发前缀、严格判断与补正、后续唤醒及自然落幕通过')

  const nativeScript=stage.act({op:'theater',do:'save',script:{
    dialogue:'native',title:'直接交流',scene:'COMMON',system:'SYSTEM',seconds:60,model:presets[0],skipIdle:false,retries:0
  }})
  const chat=stage.act({op:'theater',do:'prepare',script:nativeScript,seats:['甲','乙'].map(name=>({name,fields:{},entry:name+'-ENTRY'}))})
  const initial=await stage.preview(chat)
  for(const seat of initial.seats){
    assert.ok(seat.request?.tools?.visible.includes('stage_action'),seat.error)
    assert.ok(!seat.request?.tools?.visible.includes('speak'))
    assert.ok(!seat.request?.tools?.visible.includes('send_letter'))
  }
  for(let tick=0;tick<3;tick++){
    stage.act({op:'theater',do:tick?'step':'open',id:chat})
    for(let i=0;i<300&&stage.busy();i++)await wait(50)
    const live=stage.view(chat).show!
    assert.equal(live.phase,tick===2?'ended':'paused',live.reason)
    assert.equal(live.runs.length,tick+1)
    const r=live.runs[tick]
    assert.equal(r.status,'done',r.error)
    assert.equal(r.round,tick===2?1:2)
    assert.equal(live.next,undefined)
    assert.deepEqual(live.events.filter(e=>e.kind==='dialogue').map(e=>e.text),['甲的回答','乙的回答'].slice(0,tick+1))
    const req=wire(r,1,chat)
    assert.equal(req.instructions,undefined)
    assert.equal(req.input[0].role,'developer')
    assert.equal(req.input[0].content[0].text,'SYSTEM')
    const input=req.input.slice(1)
    if(tick<2)assert.deepEqual(tick?input.slice(0,-1):input,initial.seats[tick].request!.input)
    if(tick){
      assert.equal(input.at(-1).role,'user')
      assert.equal(input.at(-1).content[0].text,tick===1?'甲的回答':'乙的回答')
    }
    if(tick===1)assert.doesNotMatch(JSON.stringify(input),/甲-ENTRY|自己的过程|function_call_output/)
    if(tick===2){
      assert.equal(input.at(-2).role,'assistant')
      assert.equal(input.at(-2).content[0].text,'甲的回答')
      assert.equal(JSON.stringify(input).split('COMMON').length,2)
      assert.ok(input.some((item:any)=>item.type==='function_call_output'))
      assert.equal(live.events.filter(e=>e.kind==='silence').length,1)
    }
  }
  console.log('原生对话 · 双方首请求预览、工具后最终回答、双方历史、手动交接与主动沉默通过')

  if(process.argv.includes('--dialogue-fixture')){
    const show=stage.view(chat).show!
    const captures=show.runs.map(({id})=>{
      const {summary,requests,receipts,events}=stage.detail(chat,id)
      const {name,model,effort,status,started,mode,thought}=summary
      return {summary:{name,model,effort,status,started,mode,thought},requests,receipts,
        events:events.map(rows=>rows.filter((r:any)=>['wire','tool_begin','tool_end'].includes(r.event[0])))}
    })
    const clean=JSON.stringify({show,captures},(key,value)=>
      ['client_metadata','prompt_cache_key','installation_id','thread_id','session_id'].includes(key)?undefined:value)
    assert.doesNotMatch(clean,/authorization|C:\\\\|D:\\\\|Bearer |"encrypted_content":/i)
    writeFileSync(join(root,'test/fixtures/dialogue.json'),clean+'\n')
  }

  // Both branches start from the same historical action, not today's self.
  const name='丙'
  original.act({op:'create',name,fields:{}})
  const write=(text:string)=>original.act({op:'select_context',name,thought:'启蒙',args:{op:'document',path:'自我.md',text}})
  write('SELF-THEN')
  const version=original.act({op:'run',name,mode:'first',...presets[0],origin:store.profile(name).origin})
  for(let i=0;i<300&&original.active(version);i++)await wait(100)
  const old=store.detail(version)
  assert.equal(old.summary.status,'done',old.summary.error)
  assert.ok(store.history.list(name).some(v=>v.id===version))
  write('SELF-NOW')
  const replay=stage.act({op:'theater',do:'prepare',script,seats:[{name,version},{name,version}]})
  stage.act({op:'theater',do:'open',id:replay})
  for(let i=0;i<300&&stage.busy();i++)await wait(100)
  const second=stage.view(replay).show!
  assert.equal(second.phase,'ended',second.reason)
  assert.equal(second.runs.length,2)
  const threads=new Set<string>()
  for(const run of second.runs){
    assert.equal(run.status,'done',run.error)
    const request=stage.detail(replay,run.id).requests[0]
    assert.notEqual(request.thread_id,old.requests[0].thread_id)
    threads.add(request.thread_id!)
    // Entering the scene adds tools. Every original item after the declaration is intact.
    const prior=[...old.requests[0].input.slice(1),...old.receipts[0].items]
    assert.deepEqual(request.input.slice(1,prior.length+1),prior)
    assert.match(JSON.stringify(request.input),/SELF-THEN/)
    assert.doesNotMatch(JSON.stringify(request.input),/SELF-NOW/)
  }
  assert.equal(threads.size,2)
  assert.equal(store.part(name,'自我.md'),'SELF-NOW')
  console.log('完整行动历史入场、同名双分支和原灵保留通过')

  const clock=stage.act({op:'theater',do:'prepare',script,seats:[{name,version}]})
  const cast=stage.view(clock).show!.cast[0]
  stage.act({op:'theater',do:'tool',id:clock,actor:cast.id,args:{op:'prop',text:JSON.stringify({
    name:'钟',rules:[{at:1,text:'报时',wake:cast.address},{at:5,every:1,text:'装饰'}]
  })}})
  stage.act({op:'theater',do:'open',id:clock})
  for(let i=0;i<300&&stage.busy();i++)await wait(100)
  const ended=stage.view(clock).show!
  assert.equal(ended.phase,'ended',ended.reason)
  assert.deepEqual(ended.runs.map(r=>[r.kind,r.status]),[['opening','done'],['mail','done'],['wake','done']])
  assert.ok(ended.events.some(e=>e.kind==='prop'&&e.public&&e.tick===1&&e.text==='报时'))
  assert.match(ended.reason!,/集体沉默/)
  console.log('道具报时、临时观察、传递判断及装饰计时下的自然落幕通过')

  const office=stage.act({op:'theater',do:'office'})
  const view=()=>stage.view(office).show!
  const ready=view()
  assert.equal(ready.phase,'ready')
  assert.equal(ready.runs.length,0)
  ready.script.seconds=1 // speed up only the disposable fixture
  officeProbe='theater_pause'
  stage.act({op:'theater',do:'open',id:office})
  assert.equal(view().runs.length,4)
  stage.act({op:'theater',do:'pause',id:office})
  assert.throws(()=>stage.act({op:'theater',do:'resume',id:office}),/在途/)
  for(let i=0;i<300&&stage.busy();i++)await wait(100)
  const held=view()
  assert.equal(held.phase,'paused')
  assert.equal(held.tick,0)
  for(const r of held.runs){
    assert.equal(r.status,'paused',r.error)
    assert.equal(r.round,1)
    const req=stage.detail(office,r.id).requests[0]
    const text=JSON.stringify(req.input)
    assert.match(text,/23:40/)
    assert.match(text,/terminal/)
    assert.doesNotMatch(text,/小剧场|唤醒祈愿/)
    for(const c of held.cast)assert.equal(text.includes(c.entry!),r.actor===c.id)
  }
  assert.deepEqual(held.office!.positions,Array(4).fill('茶水间'))
  assert.deepEqual(held.events.find(e=>e.kind==='open')!.positions,held.office!.seats)
  officeProbe='theater_resume'
  stage.act({op:'theater',do:'resume',id:office})
  officeProbe='theater'
  for(let i=0;i<300&&stage.busy();i++)await wait(100)
  const final=view()
  assert.equal(final.phase,'ended',final.reason)
  assert.equal(final.tick,20)
  assert.equal(final.runs.length,13)
  assert.equal(final.runs.reduce((n,r)=>n+r.round!,0),29)
  assert.equal(final.events.filter(e=>e.public&&e.kind==='letter').length,4)
  assert.doesNotMatch(JSON.stringify(final.events.filter(e=>e.public)),/私下/)
  assert.equal(final.runs.at(-1)!.actor,final.cast[1].id)
  for(const r of final.runs){
    assert.equal(r.status,'done',r.error)
    assert.equal(r.model,'gpt-6-luna')
    assert.equal(r.effort,'low')
    if(r.kind==='wake'&&r.tick<20){
      const current=wire(r,1,office).input.at(-1).content[0].text
      const [notice]=JSON.parse(JSON.parse(current).事项).消息
      const letters=notice.脉络.本批来信
      const recipient=r.actor===final.cast[1].id
      assert.equal(letters.length,recipient?5:4)
      assert.equal(current.includes('私下留言'),recipient)
      assert.doesNotMatch(current,/开场正文|私下正文/)
      const bodies=checkRead(wire(r,2,office).input,'source-read',letters.map((l:any)=>l.地址))
      assert.equal(bodies.filter(t=>t==='开场正文').length,4)
      assert.equal(bodies.includes('私下正文'),recipient)
    }
    if(r.kind!=='mail')continue
    const req=stage.detail(office,r.id).requests[0]
    const text=JSON.stringify(req.input.at(-1))
    assert.equal(text.includes('私下留言'),r.actor===final.cast[1].id)
    assert.match(text,/信件\//)
    assert.doesNotMatch(text,/小剧场|开场正文/)
  }
  console.log('首场四位分支、独立视野、全员暂停与续发、移动回放、公开及私信、午夜唤醒通过')

  // A tool and a letter have already been committed when the stream breaks.
  // Neither the first manual retry nor a second failure may replay them.
  const cut=stage.act({op:'theater',do:'prepare',script,seats:[{name:'重发',fields:{}}]})
  const here=()=>stage.view(cut).show!
  const settle=async()=>{for(let i=0;i<300&&here().runs.some(r=>r.status==='running');i++)await wait(50)}
  officeProbe='theater_cut'
  stage.act({op:'theater',do:'open',id:cut})
  await settle()
  const first=here().runs[0]
  assert.equal(first.status,'failed')
  assert.equal(first.round,2)
  assert.equal(first.received,1)
  assert.equal(first.unknown,1)
  const confirm={op:'theater',do:'resume',id:cut,retryInterrupted:true} as const
  const selected=here().retryRequests!
  assert.deepEqual(selected,[{actor:first.actor,run:first.id,round:2}])
  assert.throws(()=>stage.act(confirm),/刷新/)
  assert.throws(()=>stage.act({...confirm,retryRequests:[{...selected[0],round:1}]}),/刷新/)
  assert.equal(here().runs.length,1)
  stage.act({...confirm,retryRequests:selected})
  await settle()
  assert.equal(here().phase,'paused')
  assert.equal(here().runs.length,2)
  assert.equal(here().runs[1].retryOf,first.id)
  assert.equal(here().runs[1].round,1)
  assert.throws(()=>stage.act({...confirm,retryRequests:selected}),/刷新/)
  officeProbe='theater_retry'
  stage.act({...confirm,retryRequests:here().retryRequests})
  await settle()
  const complete=here()
  assert.equal(complete.phase,'running',complete.reason)
  assert.equal(complete.runs.length,3)
  assert.equal(complete.events.filter(e=>e.kind==='sent').length,1)
  assert.equal(complete.queued,1)
  const request=stage.detail(cut,first.id).requests[1]
  for(const r of complete.runs.slice(1)){
    const next=stage.detail(cut,r.id).requests[0]
    assert.equal(next.thread_id,request.thread_id)
    assert.deepEqual(next.input,request.input)
    assert.deepEqual(next.tools,request.tools)
  }
  stage.act({op:'theater',do:'end',id:cut})
  console.log('断流前的工具和信件只执行一次、旧确认无效、二次断流无自动重开、恢复同一请求通过')
}finally{await stage.close();await original.close()}
