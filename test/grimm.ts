// Four disposable spirits, real Core encoding and host tools. The responses and clock are controlled.
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {mkdirSync,mkdtempDisposableSync} from 'node:fs'
import {join} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import {actions} from '../server/actions.ts'
import {storage,presets} from '../server/store.ts'
import {core,root,runtime} from '../server/entry.ts'
import {period,tickAt,reviewer} from '../server/heart.ts'

mkdirSync(runtime,{recursive:true})
using local=mkdtempDisposableSync(join(runtime,'mail-fixture-grimm-'))
const cwd=join(local.path,'codex-core'),home=join(local.path,'home')
mkdirSync(cwd);mkdirSync(home)
const exe=join(core,'cache/core-research-0.177.1/single_step.exe')
const s=storage(join(local.path,'灵域·AI-数据'),root)
const start=tickAt(Date.now())
let at=start*period+1000
const c=actions(s,cwd,(_,args)=>{
  const id=args[1],d=s.detail(id,id),{mode,name}=d.summary
  const scenario=d.segments.length?'continue':mode==='letter'?'grimm_open':
    mode==='first'?({'甲':'grimm_post','乙':'grimm_branch'}[name]??'0'):name==='丙'?'grimm_note':'0'
  return spawn(exe,['--ignored','--exact','mail_worker::run','--nocapture','--quiet'],{
    cwd,windowsHide:true,stdio:['pipe','pipe','pipe'],timeout:30000,
    env:{...process.env,CODEX_HOME:home,CODEX_TEST_ENVIRONMENT:'local',NO_PROXY:'localhost,127.0.0.1,::1',
      OPENAI_API_KEY:'',CODEX_API_KEY:'',OPENAI_BASE_URL:'',CODEX_ACCESS_TOKEN:'',RUST_MIN_STACK:'8388608',
      TEST_ACTION:JSON.stringify(args),TEST_REPLY:scenario,
      TEST_REVISION:scenario==='grimm_note'?s.space(name,reviewer).inspect(at).revision:undefined}
  })
},()=>at)
const people=['甲','乙','丙','丁']
const records=()=>s.state(c.active(),c.running()).records
async function settle(){
  for(let i=0;i<500&&c.running().some(l=>!l.waitingTick);i++)await wait(20)
  for(const r of records())assert.ok(['done','paused','running'].includes(r.status),r.name+' '+r.error)
  assert.ok(c.running().every(l=>l.waitingTick===tickAt(at)+1))
  console.log('刻度 +'+(tickAt(at)-start),records().map(r=>[r.name,r.mode,'thought' in r&&r.thought===reviewer?'印象':'',r.status,r.rounds].join(' ')))
}
async function tick(){at+=period;c.schedule();await settle()}
try{
  for(const name of people){
    c.act({op:'create',name,fields:{domain:'格林童话'}})
    c.act({op:'experiment',name,thought:'启蒙',on:true})
    c.act({op:'select_context',name,thought:'启蒙',args:{op:'document',path:'自我.md',text:'SELF-'+name}})
  }
  assert.equal(records().length,0)
  const ids=people.map(name=>c.act({op:'run',name,mode:'first',...presets[0],steps:name==='甲'?1:3,origin:s.profile(name).origin}))
  await settle()
  const [letter]=s.pending()
  assert.equal(letter.to,'乙')
  assert.equal(letter.due,(start+1)*period)
  assert.equal(s.detail(ids[0]).summary.status,'paused')
  assert.equal(s.impressions('甲').pending.length,0)
  assert.equal(records().length,4)
  c.act({op:'resume',id:ids[0],after:1,steps:1})
  await settle()
  assert.equal(c.active(ids[0])?.waitingTick,start+1)
  assert.throws(()=>c.act({op:'pause',id:ids[0]}),/刻度/)
  await tick()
  assert.equal(c.running().filter(l=>l.name==='乙').length,2)
  assert.equal(s.detail(letter.id,letter.id).requests.length,1)
  assert.equal(s.mail.list().length,1)
  assert.equal(s.part('丙','印象/验收.md'),'CHECK-01')
  await tick()
  assert.equal(s.detail(letter.id).summary.bodyAt,2)
  assert.equal(s.impressions('乙').pending.length,2)
  await tick()
  assert.equal(c.running().length,0)
  assert.equal(records().length,9)
  const reviews=records().filter(r=>'thought' in r&&r.thought===reviewer)
  assert.equal(reviews.length,4)
  const combined=s.detail(reviews.find(r=>r.name==='乙')!.id).summary.delivery!.actions!
  assert.deepEqual(combined.map(a=>a.trail.id).sort(),[ids[1],letter.id].sort())
  const branch=s.detail(ids[1]).requests
  assert.notEqual(branch[0].thought,branch[1].thought)
  assert.equal(branch[1].thought,branch[2].thought)
  assert.ok(branch[2].keys.includes('原点.md'))
  const review=s.detail(reviews.find(r=>r.name==='丙')!.id).requests
  const methods=[...review[0].base.matchAll(/mind\.([a-z_]+)/g)].map(m=>m[1])
  assert.ok(methods.includes('arrange_thoughts')&&methods.includes('write_document'))
  for(const name of methods)assert.ok(review[0].tools?.visible.includes(name),name+' 未在梳理首轮声明')
  const reply=(round:number,call:string)=>JSON.parse(String(review[round-1].input.find(i=>i.call_id===call&&i.type==='function_call_output')?.output))
  const arrange=review[2].input.find(i=>i.call_id==='arrange'&&i.type==='function_call')!
  assert.equal(JSON.parse(arrange.arguments!).版本,reply(2,'heart').版本)
  assert.deepEqual(reply(3,'arrange').plan.refs,[{slot:'c02',path:'印象/验收.md'}])
  assert.ok(review[2].keys.some(k=>k.startsWith('心中/c02/')&&k.endsWith('/印象/验收.md')))
  const seen=new Set<string>()
  let requests=0
  for(const r of records()){
    assert.equal(r.status,'done')
    const d=s.detail(r.id)
    assert.equal(d.requests.length,d.receipts.length)
    assert.equal(s.impressions(r.name).pending.length,0)
    for(const [i,req] of d.requests.entries()){
      const key=[r.name,req.thought,req.tick].join('/')
      assert.ok(!seen.has(key),key)
      seen.add(key);requests++
      const file='经历/'+r.id+'/事件-'+String(i+1).padStart(2,'0')+'.jsonl'
      const events=s.part(r.name,file).trimEnd().split('\n').map(line=>JSON.parse(line))
      const wires=events.filter(e=>e.event[0]==='wire')
      assert.equal(wires.length,1)
      const users=wires[0].event[3].input.filter((x:{role:string})=>x.role==='user').map((x:{content:{text:string}[]})=>x.content[0].text)
      assert.equal(users.filter((t:string)=>t==='SELF-'+r.name).length,1)
      if(r.mode==='first'&&!i)assert.deepEqual(users,[s.profile(r.name).origin,'SELF-'+r.name])
      if(r.mode==='letter'){
        const output=req.input.find(item=>item.type==='function_call_output'&&item.call_id==='read')
        if(!i)assert.doesNotMatch(JSON.stringify(req.input),/只投递一次/)
        else assert.equal(JSON.parse(String(output?.output)).结果[0].正文,'只投递一次')
      }
      if('thought' in r&&r.thought===reviewer&&!i)assert.ok(JSON.parse(users[1]).actions.length)
    }
  }
  assert.equal(requests,15)
  console.log('四灵同刻、暂停续发、分支与来信并行、合并梳理、经历和编码输入通过，共',requests,'次离线请求')
}finally{await c.close()}
