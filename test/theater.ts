// The real Core encoder and subprocess protocol, synthetic SSE, no subscription.
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {existsSync,mkdirSync,mkdtempDisposableSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import {core,root,runtime} from '../server/entry.ts'
import {actions,type WorkerFactory} from '../server/actions.ts'
import {storage,presets} from '../server/store.ts'
import {theater} from '../server/theater/index.ts'
import type {Performance} from '../server/theater/contract.ts'

const exe=join(core,'cache/core-research-0.177.1/single_step.exe')
assert.ok(existsSync(exe),'请先构建 single_step 离线探针')
mkdirSync(runtime,{recursive:true})
using local=mkdtempDisposableSync(join(runtime,'mail-fixture-theater-'))
const cwd=join(local.path,'codex-core'),home=join(local.path,'home'),data=join(local.path,'灵域·AI-数据')
mkdirSync(cwd);mkdirSync(home)
const store=storage(data,root)
const worker:WorkerFactory=(_,args,branch)=>{
  return spawn(exe,['--ignored','--exact','mail_worker::run','--nocapture','--quiet'],{
    cwd,windowsHide:true,stdio:['pipe','pipe','pipe'],timeout:30000,
    env:{...process.env,TEMP:home,TMP:home,CODEX_HOME:home,CODEX_TEST_ENVIRONMENT:'local',
      NO_PROXY:'localhost,127.0.0.1,::1',OPENAI_API_KEY:'',CODEX_API_KEY:'',OPENAI_BASE_URL:'',
      CODEX_ACCESS_TOKEN:'',RUST_MIN_STACK:'8388608',TEST_ACTION:JSON.stringify(args),
      TEST_REPLY:branch?'theater':'0',LINGYU_STAGE_ROOT:branch}
  })
}
const stage=theater(store,cwd,worker),original=actions(store,cwd,worker)
try{
  const script=stage.act({op:'theater',do:'save',script:{
    title:'分支联演',scene:'TEST',system:'',seconds:1,model:presets[0],skipIdle:false,retries:2
  }})
  const id=stage.act({op:'theater',do:'prepare',script,seats:['甲','乙'].map(name=>({name,fields:{}}))})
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
  const folder=(r:Run)=>join(data,'小剧场','场次',id,'分支',r.actor,'行动','唤醒-'+r.id)
  const record=(r:Run,file:string)=>JSON.parse(readFileSync(join(folder(r),file+'.json'),'utf8'))
  const wire=(r:Run,n:number)=>{
    const events=readFileSync(join(folder(r),'事件-'+String(n).padStart(2,'0')+'.jsonl'),'utf8')
    const encoded=events.trimEnd().split('\n').map(line=>JSON.parse(line).event).filter(e=>e[0]==='wire')
    assert.equal(encoded.length,1)
    return encoded[0][3]
  }
  const sessions=new Set<string>()
  for(const c of show.cast){
    const runs=show.runs.filter(r=>r.actor===c.id)
    assert.deepEqual(runs.map(r=>r.kind),['opening','mail','wake'])
    for(const run of runs)assert.equal(run.status,'done',run.error)
    const [open,mail,wake]=runs
    assert.equal(open.tick,0)
    assert.equal(mail.tick,1)
    assert.ok(wake.tick>mail.tick)
    assert.equal(wake.thought,'启蒙')
    assert.notEqual(mail.thought,wake.thought)
    const mother=record(open,'请求-02'),reply=record(open,'回执-02'),child=record(mail,'请求-01')
    assert.ok(mother.tools.visible.includes('stage_action'))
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
    const body=afterRead.input.find((item:any)=>item.type==='function_call_output'&&item.call_id==='letter-read')
    assert.match(JSON.stringify(body?.output)??'',/开场正文/)
    assert.equal(record(mail,'请求-03').corrections_left,1)
    assert.deepEqual(record(mail,'判断'),{target:'启蒙',judgment:'已阅',delivery:'append'})
    assert.match(JSON.stringify(record(wake,'请求-01').input),/已阅/)
  }
  assert.equal(sessions.size,2)
  console.log('双灵开幕、公开信合并、母输入和回执前缀、独立缓存键、按需读取正文、续发前缀、严格判断与补正、后续唤醒及自然落幕通过')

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
}finally{await stage.close();await original.close()}
