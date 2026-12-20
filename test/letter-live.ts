// Opt-in: real Luna low; the delivered notice, address and body are fixtures.
import {randomBytes,randomUUID} from 'node:crypto'
import {mkdirSync,mkdtempSync,readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import {actions} from '../server/actions.ts'
import {core,runtime,root} from '../server/entry.ts'
import {storage,put,hostTools} from '../server/store.ts'

assert.equal(process.argv[2],'--live','Explicit --live required')
mkdirSync(runtime,{recursive:true})
const dir=mkdtempSync(join(runtime,'letter-tools-'))
console.log('fixture',dir)
const store=storage(dir,root,undefined,true)
const address='信件/'+randomUUID()+'/正文.md'
const code=randomBytes(4).toString('hex')
const body='读书会地点改到青岚厅。核验号是 '+code+'。'
const message={判断:'读书会地点变更。',脉络:{本批来信:[{来自:'丁',留言:'读书会地点',地址:address}]}}
const context=JSON.stringify({时点:23,本灵:'甲',思维:'启蒙',事项:JSON.stringify({消息:[message]})})
const include=process.argv[3]==='--include'
const input=(include?'请先把丁的来信正文作为独立材料纳入脑海，保留其他材料和原有思绪。':'')+
  '请核对丁的来信，原文提到的地点和核验号是什么？只回答这两项。'
const c=actions(store,core,undefined,Date.now,{
  tick:()=>23,readLetter:p=>p===address?body:undefined,finished:()=>{},
  send(){throw Error('fixture')},tool(){throw Error('fixture')}
})
try{
  store.create('甲',{})
  const run=store.stageRun('甲','启蒙',{model:'gpt-6-luna',effort:'low'},input,[],{context})
  const file=join(dir,'行动','唤醒-'+run.id,'行动.json')
  put(file,JSON.stringify({...JSON.parse(readFileSync(file,'utf8')),steps:3,toolAccess:Object.fromEntries(hostTools.map(k=>[k,'off']))}))
  c.start(run)
  while(c.active(run.id))await wait(80)
  const d=store.detail(run.id)
  const calls=d.receipts.flatMap(r=>r.items.filter(i=>i.type==='function_call'))
  console.log(d.summary.status,d.summary.error,d.summary.total,d.summary.final,calls.map(i=>[i.namespace,i.name,i.arguments]))
  assert.equal(d.summary.status,'done')
  assert.ok(calls.some(i=>i.namespace==='correspondence'&&i.name==='read_letters'||i.namespace==='mind'&&i.name==='revise_context'))
  assert.ok(d.summary.final.includes('青岚厅')&&d.summary.final.includes(code))
  assert.ok(!JSON.stringify(d.requests[0].input).includes(code))
  assert.ok(JSON.stringify(d.requests.at(-1)!.input).includes(code))
  if(include)assert.ok(d.requests.at(-1)!.keys.includes(address))
  for(const [i,r] of d.requests.entries()){
    const wire=d.events[i].map((x:any)=>x.event).find(e=>e[0]==='wire')[3]
    assert.equal(wire.model,'gpt-6-luna')
    assert.equal(wire.reasoning.effort,'low')
    assert.equal(wire.input[0].content[0].text,input)
    assert.deepEqual(wire.input.slice(1),r.input)
  }
}finally{await c.close()}
