// Explicit subscription check. Separate theater, two fresh branches, one disposable Docker workspace.
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {randomBytes} from 'node:crypto'
import {mkdtempDisposableSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createInterface} from 'node:readline'
import {setTimeout as wait} from 'node:timers/promises'
import type {WorkerFactory} from '../server/actions.ts'
import {binary,core,root} from '../server/entry.ts'
import {docker} from '../server/sandbox/docker.ts'
import {storage} from '../server/store.ts'
import {theater} from '../server/theater/index.ts'
import {sumUsage} from '../server/usage.ts'

if(process.argv[2]!=='--live'){
  console.log('显式传入 --live 才会创建临时沙箱并使用订阅，最多 10 次 Luna low 推理。')
  process.exit(0)
}
using temp=mkdtempDisposableSync(join(tmpdir(),'ly-dual-'))
const base=storage(temp.path,root)
const boxes=base.boxes
const model={model:'gpt-6-luna',effort:'low'}
let remaining=10
// Each fresh workbench request must wait for a heart reply. Stop before supplying an eleventh.
const worker:WorkerFactory=(cwd,args,branch)=>{
  assert.ok(branch&&branch.startsWith(join(temp.path,'小剧场','场次')))
  const spec=JSON.parse(readFileSync(join(branch,'行动','唤醒-'+args[1],'行动.json'),'utf8'))
  assert.equal(spec.stage?.sandbox?.id,box.id)
  assert.equal(spec.project,undefined)
  assert.deepEqual(args.slice(2),[model.model,model.effort])
  assert.ok(remaining>0,'已达验收推理上限')
  const child=spawn(join(core,binary),args,{cwd,windowsHide:true,stdio:'pipe',env:{...process.env,LINGYU_STAGE_ROOT:branch}})
  createInterface({input:child.stdout}).on('line',line=>{
    if(line.startsWith('heart=')&&remaining--<=0){
      console.warn('技术验收已达到十次推理上限，主动停止。')
      child.stdin.destroy()
      child.kill()
    }
  })
  return child
}
const stage=theater(base,core,worker)
const path='实验/'+randomBytes(3).toString('hex')+'.txt',text='CHECK-'+randomBytes(4).toString('hex')
const box=await boxes.act({op:'sandbox',do:'create',name:'临时双灵技术验收'})
const {cid}=JSON.parse(readFileSync(join(temp.path,'沙箱',box.id,'环境.json'),'utf8'))
assert.match(cid,/^[0-9a-f]{64}$/)
assert.equal(JSON.parse(await docker(['inspect',cid]))[0].Config.Labels['lingyu.sandbox'],box.id)
try{
  const script=stage.act({op:'theater',do:'save',script:{
    title:'双灵文件传递验收',seconds:1,skipIdle:false,retries:0,model,
    system:'共享文件技术验收。按最新现场的「本次行动」执行。入场唤醒按入场内容做。临时判断才需要用 correspondence.read_letters 读信、workspace.files 的 read 读信中指定的文件，并返回 target 为启蒙、judgment 为文件原文、delivery 为 wait 的判断。若已收到「判断」字段，只把它的值作为最终答案，不调用工具。',
    scene:'甲乙共享一个工作区。'
  }})
  const id=await stage.act({op:'theater',do:'prepare',script,sandbox:box.id,seats:[
    {name:'甲',fields:{},entry:'先调用 workspace.write_file，path 为 '+path+'，text 为 '+text+'，无换行。成功后只调用一次 correspondence.send_letter，to 为乙·2，summary 为“请读文件”，body 只填 '+path+'。信中不得附文件内容。寄出后只答“已寄”。'},
    {name:'乙',fields:{},entry:'入场只回答“就绪”。后续启蒙收到判断时只输出判断中的短码。'}
  ]})
  assert.equal(stage.view(id).show?.sandbox?.id,box.id)
  await stage.act({op:'theater',do:'open',id})
  const deadline=Date.now()+300_000
  while(stage.busy()&&Date.now()<deadline)await wait(200)
  const show=stage.view(id).show!
  console.log('验收场次',id,show.phase,show.reason,'用量',sumUsage(show.runs))
  const observations=show.runs.map(run=>{
    const d=stage.detail(id,run.id)
    const calls=d.receipts.flatMap((r,i)=>r.items.filter(t=>t.type==='function_call').map(t=>{
      const reply=d.requests[i+1]?.input.find(item=>item.type==='function_call_output'&&item.call_id===t.call_id)
      return {round:i+1,name:t.name,id:t.call_id,args:t.arguments,output:reply?.output}
    }))
    const scene=d.requests[0]?.input.flatMap(i=>i.content??[]).map(i=>i.text).findLast(t=>t?.includes('本次行动'))
    console.log(JSON.stringify({actor:show.cast.find(c=>c.id===run.actor)?.address,tick:run.tick,kind:run.kind,scene,
      status:run.status,error:run.error,final:run.final,calls,receipts:d.receipts.map(r=>({model:r.model,effort:r.effort,usage:r.usage}))}))
    return {run,d,calls}
  })
  console.log('交接操作',JSON.stringify(await boxes.act({op:'sandbox',do:'history',id:box.id})))
  assert.equal(show.phase,'ended',show.reason)
  assert.ok(show.runs.every(r=>r.status==='done'&&r.model===model.model&&r.effort===model.effort))
  const totals=sumUsage(show.runs)
  assert.ok(totals.round<=10&&totals.received===totals.round)
  const [a,b]=show.cast
  const opening=observations.find(o=>o.run.actor===a.id&&o.run.kind==='opening')!
  const mail=observations.find(o=>o.run.actor===b.id&&o.run.kind==='mail')!
  const wake=observations.find(o=>o.run.actor===b.id&&o.run.kind==='wake')!
  assert.ok(opening&&mail&&wake,'缺少甲入场、乙收信或乙收到判断的行动')
  assert.ok(mail.run.tick>opening.run.tick&&wake.run.tick>mail.run.tick)
  const write=opening.calls.find(t=>t.name==='write_file')
  const send=opening.calls.find(t=>t.name==='send_letter')
  assert.equal(JSON.parse(String(write?.args)).path,path)
  assert.equal(JSON.parse(String(send?.args)).to,b.address)
  assert.equal(JSON.parse(String(send?.output)).sent,true)
  assert.ok(!JSON.stringify(mail.d.requests[0].input).includes(text),'文件内容提前进入收信输入')
  const letter=mail.calls.find(t=>t.name==='read_letters')
  const read=mail.calls.find(t=>t.name==='files'&&JSON.parse(String(t.args)).op==='read')
  assert.ok(letter&&read&&letter.round<read.round)
  assert.ok(JSON.stringify(letter.output).includes(path)&&!JSON.stringify(letter.output).includes(text))
  assert.equal(JSON.parse(String(read.args)).path,path)
  assert.equal(JSON.parse(String(read.output)).text,text)
  assert.ok(JSON.stringify(wake.d.requests[0].input).includes(text))
  assert.equal(wake.run.final?.trim(),text)
  const history=()=>boxes.act({op:'sandbox',do:'history',id:box.id})
  const stopBy=Date.now()+15_000
  while(!(await history()).some(e=>e.do==='stop')&&Date.now()<stopBy)await wait(200)
  const events=await history()
  console.log('沙箱记录',events)
  assert.ok(events.some(e=>e.do==='stop'&&e.show===id&&!e.error),'落幕未成功停箱')
  assert.ok(events.some(e=>e.do==='write_file'&&e.show===id&&e.run===opening.run.id&&e.path===path&&e.call===write?.id&&!e.error))
  assert.ok(events.some(e=>e.do==='files'&&e.show===id&&e.run===mail.run.id&&e.path===path&&e.call===read?.id&&!e.error))
  assert.deepEqual(base.names(),[])
  assert.deepEqual(base.mail.list(),[])
  console.log('甲写入并寄出路径，乙从来信取得路径、读取副本，判断已进入后续真实请求。')
}finally{
  try{await stage.close();await boxes.close()}finally{await docker(['rm','-f','-v',cid])}
}
