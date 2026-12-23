// Opt-in. At most four real Luna low requests. No server, production records or external tools.
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {randomBytes} from 'node:crypto'
import {mkdirSync,mkdtempSync} from 'node:fs'
import {join} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import {actions,type MindToolCommand} from '../server/actions.ts'
import {root,runtime,core,binary} from '../server/entry.ts'
import {storage,hostTools} from '../server/store.ts'
import {heartSpace} from '../server/heart.ts'
import {put} from '../server/store.ts'

assert.equal(process.argv[2],'--live','Explicit --live required')
mkdirSync(runtime,{recursive:true})
const temp=mkdtempSync(join(runtime,'abilities-')),cwd=join(temp,'codex-core')
mkdirSync(cwd)
console.log('fixture',temp)
const s=storage(join(temp,'灵域·AI-数据'),root)
const c=actions(s,cwd,(_,args)=>spawn(join(core,binary),args,{cwd,windowsHide:true,stdio:['pipe','pipe','pipe'],env:{...process.env,LINGYU_STAGE_ROOT:undefined}}))
const clock=process.argv[3]==='--clock'
const system=clock?'请读取灵域服务器此刻的 UTC 时间。只回答读取到的时间原文，保留毫秒。':
  '本次是文件引用实验。请将印象/雨.md 放在心上，位置 b01，保留已有的其他引用。等正文随思绪进入下一次请求后，只回答文中的校验码。'
async function run(){
  const name='默认'
  const id=s.prepare({name,mode:'trial',model:'gpt-6-luna',effort:'low',system,steps:clock?4:1,
    toolAccess:{...Object.fromEntries(hostTools.map(t=>[t,'off'])),clock_now:'deferred',clock_wait:'deferred'},origin:s.profile(name).origin})
  const dir=join(s.root,'行动','启蒙-'+id)
  const heart=()=>heartSpace(dir,'启蒙',put)
  const settled=async()=>{
    while(c.active(id))await wait(60)
    const d=s.detail(id)
    console.log(d.summary.status,d.summary.error,d.summary.total,d.summary.final,d.receipts.flatMap(r=>r.items.filter(i=>i.name).map(i=>[i.namespace,i.name,i.arguments])))
    return d
  }
  const start=()=>c.start({id,name,mode:'trial',model:'gpt-6-luna',effort:'low'})
  if(clock){
    start()
    const out=await settled()
    assert.equal(out.summary.status,'done')
    assert.ok(!out.requests[0].tools?.visible.includes('clock_now'))
    const load=out.receipts.findIndex(r=>r.items.some(i=>i.namespace==='ability'&&i.name==='load'))
    const read=out.receipts.findIndex(r=>r.items.some(i=>i.namespace==='interaction'&&i.name==='clock_now'))
    assert.ok(load>=0&&read>load&&out.requests[read].tools?.visible.includes('clock_now'))
    const call=out.receipts[read].items.find(i=>i.name==='clock_now')!
    const result=out.requests[read+1].input.find(i=>i.type==='function_call_output'&&i.call_id===call.call_id)
    assert.equal(typeof result?.output,'string')
    const {utc}=JSON.parse(String(result!.output))
    assert.equal(typeof utc,'string')
    assert.equal(out.summary.final.trim(),utc)
    return out
  }
  const code=randomBytes(4).toString('hex')
  for(const [path,text] of [['印象/雨.md','校验码 '+code],['印象/晴.md','晴天']])
    heart().apply({op:'document',path,text},Date.now())
  heart().apply({op:'compose',refs:[{path:'印象/晴.md',slot:'c20'}]},Date.now())
  start()
  const d=await settled()
  assert.equal(d.pause?.after,1)
  const manual=(tool:MindToolCommand['tool'],args:Record<string,unknown>={},version?:string)=>c.act({op:'mind_tool',id,after:1,tool,args,version})
  const view=await manual('inspect_context')
  assert.ok(view.result.材料.length)
  assert.ok((await manual('trace_back',{材料:[view.result.材料[0].编号]})).result.脉络.length)
  assert.ok((await manual('discover')).result.能力.some(i=>i.名称==='clock_now'&&!i.已加载))
  assert.ok((await manual('examine',{能力:['clock_now']})).result.能力.length)
  const updated=await manual('load',{能力:['clock_now','clock_wait','clock_now']},view.version)
  assert.deepEqual(updated.result.loaded,['clock_now','clock_wait'])
  await assert.rejects(manual('revise_context',{纳入脑海:['origin-link']},view.version),/版本/)
  await manual('revise_context',{纳入脑海:['origin-link']},updated.version)
  assert.equal(s.detail(id).requests.length,1)
  c.act({op:'resume',id,after:1,steps:3})
  const out=await settled()
  assert.ok(out.requests[1].keys.includes('origin-link'))
  assert.ok(out.requests[1].tools?.visible.includes('clock_now'))
  assert.ok(out.requests[1].tools?.visible.includes('clock_wait'))
  assert.equal(out.summary.status,'done')
  assert.equal(out.summary.final.trim(),code)
  assert.ok(out.requests.at(-1)?.keys.some(k=>k.includes('b01/')&&k.endsWith('印象/雨.md')))
  assert.ok(out.requests.at(-1)?.keys.some(k=>k.includes('c20/')&&k.endsWith('印象/晴.md')))
  return out
}
try{
  const out=await run()
  for(const [i,request] of out.requests.entries()){
    const wire=out.events[i].map((e:any)=>e.event).find(e=>e[0]==='wire')[3]
    assert.equal(wire.input[0].role,'developer')
    assert.equal(wire.input[0].content[0].text,system)
    assert.deepEqual(wire.input.slice(1),request.input)
    assert.equal(wire.model,'gpt-6-luna')
    assert.equal(wire.reasoning.effort,'low')
    const receipt=out.receipts[i]
    const completed=out.events[i].map((e:any)=>e.event).find(e=>e[0]==='completed')
    assert.ok(Object.hasOwn(receipt,'reasoning_removals'))
    assert.deepEqual(completed[4],receipt.reasoning_removals)
    assert.ok(!request.tools?.visible.includes('stage_action'))
    console.log('request',i+1,'reasoning items in/out',request.input.filter(r=>r.type==='reasoning').length,
      receipt.items.filter(r=>r.type==='reasoning').length,'removals',receipt.reasoning_removals,'tokens',receipt.usage?.total_tokens)
  }
  console.log(clock?'wire, deferred loading and live clock verified':'wire, pause, resume and both document references verified')
}finally{await c.close()}
