import test from 'node:test'
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {mkdirSync,mkdtempDisposableSync,renameSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {randomUUIDv7 as uuid} from 'node:crypto'
import {setTimeout as wait} from 'node:timers/promises'
import {root,runtime} from '../server/entry.ts'
import {initializeMind} from '../server/defaults.ts'
import {storage,presets} from '../server/store.ts'
import {theater} from '../server/theater/index.ts'
import {session} from '../server/theater/session.ts'
import {address,branchRoot,createShow,post,read,save,type State} from '../server/theater/ensemble.ts'

function fixture(t:test.TestContext,names=['甲']){
  mkdirSync(runtime,{recursive:true})
  const tmp=mkdtempDisposableSync(join(runtime,'theater-recovery-'))
  t.after(()=>tmp.remove())
  const base=storage(tmp.path,root),id=uuid(),dir=join(tmp.path,'小剧场','场次',id)
  mkdirSync(dir,{recursive:true})
  const state=createShow(dir,id,{id:uuid(),title:'回归',scene:'',system:'',seconds:60,
    model:presets[0],retries:0,skipIdle:true},names.map(name=>({name,fields:{}})),base,Date.now())
  const c=state.cast[0],home=branchRoot(dir,c.id),branch=storage(home,root,undefined,true)
  const calls:string[]=[]
  function worker(_:string,args:string[],path?:string){
    const key=args[1],n=String(1+calls.filter(k=>k===key).length).padStart(2,'0')
    calls.push(key)
    const log=join(path!,'行动','唤醒-'+key)
    writeFileSync(join(log,'请求-'+n+'.json'),JSON.stringify({thought:'启蒙',input:[],keys:[]}))
    writeFileSync(join(log,'回执-'+n+'.json'),JSON.stringify({items:[]}))
    const line=calls.length===1?'paused={"after":1,"reason":"budget","thought":"启蒙"}':''
    return spawn(process.execPath,['-e','console.log('+JSON.stringify(line)+')'],{windowsHide:true})
  }
  return {base,id,dir,state,c,home,branch,calls,worker}
}

test('the end tick cannot start a scheduled model request',async t=>{
  const {dir,state,c,worker,calls,id}=fixture(t)
  state.phase='paused';state.opened=true
  state.notices.push({actor:c.id,thought:'启蒙',text:'最后',due:1,delivery:'wait'})
  state.script.endTick=1
  const show=session(dir,state,root,'',worker)
  try{
    show.command({op:'theater',do:'step',id})
    assert.equal(state.phase,'ended')
    assert.equal(state.tick,1)
    assert.deepEqual(calls,[])
  }finally{await show.close()}
})

test('a letter targeting a mind without usable history reaches the persistent mind as a failure event',async t=>{
  const {dir,state,c,worker,calls,id,branch,home}=fixture(t)
  state.phase='paused';state.opened=true
  const thought=uuid()
  initializeMind(join(home,'灵',c.name),thought)
  const l=post(dir,state,c,{to:address(c,thought),summary:'定向',body:'正文'},{web:true},Date.now(),new Map([[c.id,branch]]))
  const show=session(dir,state,root,'',worker)
  try{
    show.command({op:'theater',do:'step',id})
    assert.deepEqual(calls,[])
    assert.equal(state.queued,1)
    const [n]=state.notices
    assert.equal(n.thought,'启蒙')
    assert.equal(n.due,2)
    assert.ok(n.text.includes(thought)&&n.text.includes(l.id))
    assert.deepEqual(n.batch,[l.id])
    show.command({op:'theater',do:'step',id})
    const spec=read<{stage:{context:string}}>(join(home,'行动','唤醒-'+calls[0],'行动.json'))
    const [msg]=JSON.parse(JSON.parse(spec.stage.context).事项).消息
    assert.ok(msg.收信失败&&!msg.判断)
    assert.deepEqual(msg.脉络.本批来信,[{来自:c.address,留言:'定向',地址:l.link}])
  }finally{await show.close()}
})

test('收信思维中断按原行动查验，母思维地址不能被当成零请求',async t=>{
  const {state,c,branch,base,dir,id,calls,worker}=fixture(t)
  const thought=uuid()
  const run=branch.stageRun(c.name,thought,presets[0],'',[c.address],{context:'收信'})
  const log=join(branch.root,'行动','唤醒-'+run.id)
  writeFileSync(join(log,'请求-01.json'),JSON.stringify({thought,input:[],keys:[]}))
  writeFileSync(join(log,'回执-01.json'),'{"items":[]}')
  state.phase='running';state.opened=true;state.tick=2
  state.runs.push({...presets[0],id:run.id,actor:c.id,thought,kind:'mail',tick:1,status:'running',attempt:0})
  state.jobs[run.id]={actor:c.id,thought:'启蒙',kind:'mail',text:'私信',attempt:0}
  save(dir,state)
  const stage=theater(base,'',worker)
  try{
    assert.match(stage.view(id).show!.retryBlocked!,/未重开/)
    assert.throws(()=>stage.act({op:'theater',do:'resume',id,retryInterrupted:true}),/未重开/)
    const old=read<State>(join(dir,'场次.json'))
    assert.equal(old.blocked[0].blockedRun,run.id)
    delete old.blocked[0].blockedRun
    const legacy=session(dir,old,root,'',worker)
    try{assert.match(legacy.inspect().retryBlocked!,/未重开/)}
    finally{await legacy.close()}
    renameSync(join(log,'请求-01.json'),join(log,'缺失请求'))
    renameSync(join(log,'回执-01.json'),join(log,'缺失回执'))
    const incomplete=session(dir,old,root,'',worker)
    try{
      assert.match(incomplete.inspect().retryBlocked!,/无法确认/)
      assert.equal(incomplete.inspect().runs[0].round,1)
    }finally{await incomplete.close()}
    assert.deepEqual(calls,[])
  }finally{await stage.close()}
})

test('已完成响应丢失回执，自动重试和旧场次的手动重发都不能再调用',async t=>{
  const {dir,state,id,calls}=fixture(t)
  state.script.retries=2
  const stage=session(dir,state,root,'',(_,args,home)=>{
    const log=join(home!,'行动','唤醒-'+args[1])
    calls.push(args[1])
    writeFileSync(join(log,'请求-01.json'),'{"thought":"启蒙","keys":[],"input":[]}')
    writeFileSync(join(log,'事件-01.jsonl'),'{"event":["completed","resp"]}\n')
    return spawn(process.execPath,['-e','process.exit(1)'],{windowsHide:true})
  })
  try{
    stage.command({op:'theater',do:'open',id})
    for(let i=0;i<150&&stage.busy();i++)await wait(20)
    assert.equal(calls.length,1)
    assert.match(stage.inspect().retryBlocked!,/已完成/)
    const old=read<State>(join(dir,'场次.json'))
    delete old.runs[0].resultPending
    delete old.blocked[0].blockedRun
    const restart=session(dir,old,root,'',()=>{throw Error('不能重发')})
    try{
      assert.equal(restart.inspect().retryRequests,undefined)
      assert.throws(()=>restart.command({op:'theater',do:'resume',id,retryInterrupted:true}),/已完成/)
    }finally{await restart.close()}
  }finally{await stage.close()}
})

test('断流后只由场次时钟重新投递未消费的追加，普通输入保留在重试行动',async t=>{
  const {state,c,branch,base,dir,id,worker}=fixture(t)
  const run=branch.stageRun(c.name,'启蒙',presets[0],'',[c.address],{context:'调用中'})
  const live={...run,round:1,next:2,text:'',stopping:false}
  const token=branch.interact(run.id,{kind:'input',text:'判断'},live,'stage:append')
  branch.interact(run.id,{kind:'input',text:'普通输入'},live)
  const log=join(branch.root,'行动','唤醒-'+run.id)
  writeFileSync(join(log,'请求-01.json'),JSON.stringify({base:'',thought:'启蒙',input:[],keys:[],thread_id:uuid()}))
  writeFileSync(join(log,'事件-01.jsonl'),'{"event":["failed"]}\n')
  writeFileSync(join(branch.root,'灵',c.name,'思维','启蒙','脑海.json'),JSON.stringify({...presets[0],base:'',parts:[]}))
  branch.finish(run.id,'failed')
  state.phase='running';state.opened=true;state.tick=4
  state.runs.push({...presets[0],id:run.id,actor:c.id,thought:'启蒙',kind:'wake',tick:2,status:'running',attempt:0})
  state.jobs[run.id]={actor:c.id,thought:'启蒙',kind:'wake',text:'',attempt:0,appended:{
    [token]:[{actor:c.id,thought:'启蒙',due:3,delivery:'append',text:'判断'}]
  }}
  save(dir,state)
  const stage=theater(base,'',worker)
  try{
    const {retryRequests}=stage.view(id).show!
    assert.deepEqual(retryRequests,[{actor:c.id,run:run.id,round:1}])
    stage.act({op:'theater',do:'resume',id,retryInterrupted:true,retryRequests})
    const show=stage.view(id).show!
    assert.equal(show.queued,1)
    assert.deepEqual(stage.detail(id,show.runs[1].id).inbox.map(m=>m.text),['普通输入'])
    assert.deepEqual(read<State>(join(dir,'场次.json')).notices.map(n=>[n.text,n.due]),[['判断',5]])
  }finally{await stage.close()}
})

test('场次保存失败不移除提醒，待发唤醒重放只确认原提醒与原版本事项',async t=>{
  const {state,c,branch,dir,id,calls,worker}=fixture(t)
  const space=()=>branch.space(c.name,'启蒙')
  const path='事项/一次.json'
  const put=(text:string)=>space().apply({op:'document',path,text:JSON.stringify({text,from:1,until:4})},0)
  put('之前')
  space().apply({op:'compose',refs:[{slot:'z99',path}]},0)
  space().queue({id:uuid(),tick:1,text:'第一次'})
  state.phase='paused';state.opened=true
  const show=session(dir,state,root,'',worker)
  const file=join(dir,'场次.json'),blocked=join(dir,'暂存')
  renameSync(file,blocked)
  mkdirSync(file)
  try{
    assert.throws(()=>show.command({op:'theater',do:'step',id}))
    assert.equal(calls.length,0)
    assert.equal(space().inspect(0).pending.length,1)
    assert.equal(space().inspect(0).rows.length,1)
    assert.equal(state.outbox?.length,1)
  }finally{await show.close()}
  renameSync(file,join(dir,'故障目录'))
  save(dir,state)
  const ready=read<State>(file)
  const resume={op:'theater',do:'resume',id} as const
  const first=session(dir,state,root,'',worker)
  try{
    first.command(resume)
    assert.equal(space().inspect(0).pending.length,0)
    assert.equal(space().inspect(0).rows.length,0)
  }finally{await first.close()}
  // Crash after acknowledgement but before the outbox-to-run replacement.
  put('更新')
  space().apply({op:'compose',refs:[{slot:'z99',path}]},0)
  space().queue({id:uuid(),tick:2,text:'第二次'})
  const replay=session(dir,ready,root,'',worker)
  try{
    replay.command(resume)
    assert.deepEqual(space().inspect(0).pending.map(m=>m.text),['第二次'])
    assert.equal(space().inspect(0).rows.length,1)
    const spec=read<{stage:{context:string}}>(join(branch.root,'行动','唤醒-'+calls[1],'行动.json'))
    const hit=JSON.parse(JSON.parse(spec.stage.context).事项).事项
    assert.equal(hit.messages[0].text,'第一次')
    assert.equal(hit.events[0].text,'之前')
  }finally{await replay.close()}
})

test('budget pause survives a server restart, resuming the same opening once',async t=>{
  const {base,id,calls,worker}=fixture(t)
  const first=theater(base,'',worker)
  try{
    first.act({op:'theater',do:'open',id})
    for(let i=0;i<150&&first.busy();i++)await wait(20)
    assert.equal(first.view(id).show!.runs[0].status,'paused')
  }finally{await first.close()}
  const restored=theater(base,'',worker)
  try{
    assert.equal(restored.view(id).show!.phase,'paused')
    assert.equal(calls.length,1)
    restored.act({op:'theater',do:'resume',id})
    for(let i=0;i<150&&restored.busy();i++)await wait(20)
    const show=restored.view(id).show!
    assert.equal(show.phase,'ended',show.reason)
    assert.deepEqual(show.runs.map(r=>r.status),['done'])
    assert.deepEqual(calls,[show.runs[0].id,show.runs[0].id])
  }finally{await restored.close()}
})

test('interrupted opening cannot silently become a successful opening after restart',async t=>{
  const {state,c,branch,base,dir,id,calls,worker}=fixture(t)
  const run=branch.stageRun(c.name,'启蒙',presets[0],'',[c.address],{context:'开幕'})
  state.runs.push({...presets[0],id:run.id,actor:c.id,thought:'启蒙',kind:'opening',tick:0,status:'running',attempt:0})
  state.jobs[run.id]={actor:c.id,thought:'启蒙',kind:'opening',text:'',attempt:0}
  state.phase='opening'
  save(dir,state)
  const stage=theater(base,'',worker)
  try{
    const view=()=>stage.view(id).show!
    assert.equal(view().phase,'paused')
    assert.equal(view().runs[0].status,'interrupted')
    for(const op of ['step','resume'] as const){
      assert.throws(()=>stage.act({op:'theater',do:op,id}))
      assert.equal(view().phase,'paused')
      assert.equal(view().tick,0)
      assert.equal(view().events.some(e=>e.kind==='ready'),false)
      assert.deepEqual(calls,[])
    }
  }finally{await stage.close()}
})

test('when only one of two actors was interrupted, retry never bills a second opening for the paused actor',async t=>{
  const {state,base,dir,id,calls,worker}=fixture(t,['甲','乙'])
  for(const c of state.cast){
    const home=branchRoot(dir,c.id),storageFor=storage(home,root,undefined,true)
    const run=storageFor.stageRun(c.name,'启蒙',presets[0],'',[c.address],{context:'开幕'})
    const paused=c.name==='甲'
    if(paused){
      const log=join(home,'行动','唤醒-'+run.id)
      writeFileSync(join(log,'请求-01.json'),JSON.stringify({thought:'启蒙',input:[],keys:[]}))
      writeFileSync(join(log,'回执-01.json'),JSON.stringify({items:[]}))
      storageFor.finish(run.id,'paused',undefined,false,{after:1,thought:'启蒙',reason:'budget'})
      calls.push(run.id)
    }
    state.runs.push({...presets[0],id:run.id,actor:c.id,thought:'启蒙',kind:'opening',tick:0,status:paused?'paused':'running',attempt:0})
    state.jobs[run.id]={actor:c.id,thought:'启蒙',kind:'opening',text:'',attempt:0}
  }
  state.phase='paused'
  save(dir,state)
  const stage=theater(base,'',worker)
  try{
    stage.act({op:'theater',do:'resume',id,retryInterrupted:true})
    const active=stage.view(id).show!.runs.filter(r=>r.status==='running')
    assert.equal(active.length,2)
    assert.equal(active.find(r=>r.actor===state.cast[0].id)!.id,state.runs[0].id)
    assert.notEqual(active.find(r=>r.actor===state.cast[1].id)!.id,state.runs[1].id)
  }finally{await stage.close()}
})

test('idle skip applies intermediate state changes before a later external wake',async t=>{
  const {state,dir,c,id,calls,worker}=fixture(t)
  state.phase='paused';state.opened=true
  const show=session(dir,state,root,'',worker)
  try{
    const tool=(args:Record<string,unknown>)=>show.command({op:'theater',do:'tool',actor:c.id,id,args})
    tool({op:'plan',at:8,text:'查看'})
    tool({op:'prop',text:JSON.stringify({name:'灯',state:'灭',rules:[{at:3,set:'亮'}]})})
    show.command({op:'theater',do:'step',id})
    assert.equal(state.tick,3)
    assert.equal(state.props[0].state,'亮')
    assert.equal(calls.length,0)
    show.command({op:'theater',do:'step',id})
    assert.equal(state.tick,8)
    assert.equal(calls.length,1)
    for(let i=0;i<150&&show.busy();i++)await wait(20)
    assert.match(JSON.stringify(show.detail(calls[0]).summary),/paused/)
    assert.ok(state.events.some(e=>e.tick===3&&e.text==='灯 → 亮'))
  }finally{await show.close()}
})

test('a fully saved opening is not repeated when its callback was interrupted mid-batch',async t=>{
  const {state,c,branch,base,dir,id,calls,worker}=fixture(t,['甲','乙'])
  const run=branch.stageRun(c.name,'启蒙',presets[0],'',[c.address],{context:'开幕'})
  const log=join(branch.root,'行动','唤醒-'+run.id)
  writeFileSync(join(log,'请求-01.json'),JSON.stringify({thought:'启蒙',input:[],keys:[]}))
  writeFileSync(join(log,'回执-01.json'),'{"items":[]}')
  branch.finish(run.id,'done')
  state.runs.push({...presets[0],id:run.id,actor:c.id,thought:'启蒙',kind:'opening',tick:0,status:'running',attempt:0})
  state.jobs[run.id]={actor:c.id,thought:'启蒙',kind:'opening',text:'',attempt:0}
  state.outbox=[{actor:state.cast[1].id,thought:'启蒙',kind:'opening',text:'',attempt:0}]
  state.phase='opening'
  save(dir,state)
  const stage=theater(base,'',worker)
  try{
    const view=()=>stage.view(id).show!
    assert.equal(view().phase,'paused')
    assert.equal(view().retryRequired,false)
    assert.equal(view().queued,1)
    assert.equal(view().runs[0].status,'done')
    assert.equal(calls.length,0)
    stage.act({op:'theater',do:'resume',id})
    assert.equal(calls.length,1)
    assert.equal(view().runs[1].actor,state.cast[1].id)
    assert.equal(view().runs.length,2)
  }finally{await stage.close()}
})

for(const consumed of [false,true])test('append never forces a new inference and is reconciled with saved request keys · '+consumed,async t=>{
  const {state,c,branch,base,dir,id,calls,worker}=fixture(t)
  state.phase='running';state.opened=true;state.tick=4
  const run=branch.stageRun(c.name,'启蒙',presets[0],'',[c.address],{context:'调用中'})
  const log=join(branch.root,'行动','唤醒-'+run.id)
  const live={...run,round:1,next:2,text:'',stopping:false}
  const token=branch.interact(run.id,{kind:'input',text:'判断'},live,'stage:append')
  const record=(n:number,keys:string[])=>{
    writeFileSync(join(log,'请求-0'+n+'.json'),JSON.stringify({thought:'启蒙',input:[],keys}))
    writeFileSync(join(log,'回执-0'+n+'.json'),'{"items":[]}')
  }
  record(1,[])
  if(consumed){
    assert.deepEqual(branch.takeInput(live,2,false),[{id:token,text:'判断'}])
    live.round=2
    record(2,['inbox/'+token])
  }
  assert.equal(branch.takeInput(live,live.round,true),false)
  branch.finish(run.id,'done')
  state.runs.push({...presets[0],id:run.id,actor:c.id,thought:'启蒙',kind:'wake',tick:2,status:'running',attempt:0})
  state.jobs[run.id]={actor:c.id,thought:'启蒙',kind:'wake',text:'',attempt:0,appended:{
    [token]:[{actor:c.id,thought:'启蒙',due:3,delivery:'append',text:'判断'}]
  }}
  save(dir,state)
  const stage=theater(base,'',worker)
  try{
    assert.equal(stage.view(id).show!.queued,consumed?0:1)
    assert.equal(calls.length,0)
    if(!consumed){
      stage.act({op:'theater',id,do:'step'})
      assert.equal(stage.view(id).show!.tick,5)
      assert.equal(calls.length,1)
    }
  }finally{await stage.close()}
})

test('a stopped temporary action still transfers its failure to the persistent mind',async t=>{
  const {state,c,branch,base,dir,id,calls,worker}=fixture(t)
  const thought=uuid()
  const run=branch.stageRun(c.name,thought,presets[0],'',[c.address],{context:'超时'})
  branch.finish(run.id,'stopped')
  state.phase='running';state.opened=true;state.tick=2
  state.runs.push({...presets[0],id:run.id,actor:c.id,thought,kind:'mail',tick:1,status:'running',attempt:0})
  state.jobs[run.id]={actor:c.id,thought:'启蒙',kind:'mail',text:'私信',attempt:0}
  save(dir,state)
  const stage=theater(base,'',worker)
  try{
    assert.equal(stage.view(id).show!.queued,1)
    stage.act({op:'theater',do:'step',id})
    const view=stage.view(id).show!
    assert.equal(calls.length,1)
    assert.equal(view.runs[1].thought,'启蒙')
    assert.equal(view.runs[1].tick,3)
    assert.equal(view.runs[1].kind,'wake')
  }finally{await stage.close()}
})

for(const delivery of ['append','interrupt'] as const)test('busy target wakes once with the original mailbox links · '+delivery,async t=>{
  const {state,dir,c,id,branch}=fixture(t)
  t.mock.timers.enable({apis:['setTimeout']})
  state.phase='paused';state.opened=true
  const letter=post(dir,state,c,{to:c.address,summary:'留言',body:'私信正文'},{web:true},1,new Map([[c.id,branch]]))
  letter.due=0 // Already delivered before the first notice in this fixture.
  const judgment={判断:'判断',脉络:{本批来信:[{来自:c.address,留言:letter.summary,地址:letter.link}]}}
  for(const due of [1,2,2])state.notices.push({
    actor:c.id,thought:'启蒙',due,text:due===1?'开始':'判断',delivery,batch:due===1?undefined:[letter.id]
  })
  let count=0
  const scene=session(dir,state,root,'',(_,args,home)=>{
    count++
    const folder=join(home!,'行动','唤醒-'+args[1])
    writeFileSync(join(folder,'请求-01.json'),JSON.stringify({thought:'启蒙',input:[],keys:[]}))
    writeFileSync(join(folder,'回执-01.json'),'{"items":[]}')
    if(count>1)return spawn(process.execPath,['-e',''],{windowsHide:true})
    return spawn(process.execPath,['-e',`
      console.log('request=1')
      console.log('tool='+JSON.stringify({call:'ready',tool:'stage_action',args:{op:'settings',disturb:'interrupt'}}))
      const lines=require('node:readline').createInterface({input:process.stdin})
      lines.once('line',()=>{
        const timer=setInterval(()=>{
          if(require('node:fs').existsSync(process.argv[2]))process.exit(0)
          const spec=JSON.parse(require('node:fs').readFileSync(process.argv[1],'utf8'))
          if(!spec.inbox?.length)return
          clearInterval(timer)
          lines.once('line',reply=>process.exit(JSON.parse(reply).value===false?0:1))
          console.log('boundary={"round":1,"closing":true}')
        },10)
      })
    `,join(folder,'行动.json'),join(folder,'停止.json')],{windowsHide:true,timeout:5000})
  })
  const expect=async(check:()=>boolean)=>{
    for(let i=0;i<150&&!check();i++)await wait(20)
    assert.ok(check(),JSON.stringify(state.events))
  }
  try{
    scene.command({op:'theater',do:'resume',id})
    t.mock.timers.tick(60000)
    await expect(()=>state.events.some(e=>e.kind==='settings'))
    t.mock.timers.tick(60000)
    await expect(()=>state.runs[0].status===(delivery==='interrupt'?'stopped':'done'))
    assert.equal(state.tick,2)
    assert.equal(count,1)
    const inbox=branch.detail(state.runs[0].id).inbox
    if(delivery==='append'){
      assert.equal(inbox.length,1)
      assert.equal(inbox[0].text,[judgment,judgment].map(j=>JSON.stringify(j)).join('\n'))
    }else assert.equal(inbox.length,0)
    const due=delivery==='interrupt'?2:3
    assert.deepEqual(state.notices.map(n=>[n.due,n.text]),[[due,'判断'],[due,'判断']])
    t.mock.timers.tick(60000)
    await expect(()=>state.phase==='ended')
    assert.equal(count,2)
    assert.equal(state.queued,0)
    assert.deepEqual(state.runs.map(r=>r.tick),[1,3])
    const spec=read<{stage:{context:string}}>(join(branch.root,'行动','唤醒-'+state.runs[1].id,'行动.json'))
    assert.deepEqual(JSON.parse(JSON.parse(spec.stage.context).事项).消息,[judgment,judgment])
  }finally{await scene.close()}
})
test('双灵由发言交接，手动单步，正文不交接，沉默停止',async t=>{
  const {dir,state,id}=fixture(t,['甲','乙'])
  state.script.dialogue=true
  const specs:any[]=[]
  const scene=session(dir,state,root,'',(_,args,home)=>{
    const folder=join(home!,'行动','唤醒-'+args[1])
    specs.push(read<any>(join(folder,'行动.json')))
    writeFileSync(join(folder,'请求-01.json'),JSON.stringify({thought:'启蒙',input:[],keys:[]}))
    writeFileSync(join(folder,'回执-01.json'),JSON.stringify({items:[{type:'message',content:[{text:'仅自己可见'}]}]}))
    return spawn(process.execPath,['-e',specs.length===3?'':`
      console.log('request=1')
      console.log('tool='+JSON.stringify({call:'turn',tool:'speak',args:{text:'发言'+process.argv[1]}}))
      process.stdin.once('data',()=>process.exit(0))
    `,String(specs.length)],{windowsHide:true,timeout:3000})
  })
  try{
    for(let i=0;i<3;i++){
      scene.command({op:'theater',do:i?'step':'open',id})
      assert.throws(()=>scene.command({op:'theater',do:'step',id}))
      for(let j=0;j<200&&scene.busy();j++)await wait(20)
      assert.equal(state.phase,i===2?'ended':'paused',JSON.stringify(state.events))
      assert.equal(state.next,undefined)
      assert.equal(specs.length,i+1)
      assert.equal(specs[i].name,i===1?'乙':'甲')
      const context=JSON.parse(specs[i].stage.context)
      assert.deepEqual(context.对话.对方发言,i?['发言'+i]:[])
      assert.equal(specs[i].stage.parent?.id,i===2?state.runs[0].id:undefined)
    }
    assert.deepEqual(state.events.filter(e=>e.kind==='dialogue'&&e.public).map(e=>e.text),['发言1','发言2'])
  }finally{await scene.close()}
})
test('删除只移走待开幕和已落幕场次，重启后列表与回收站一致',async t=>{
  const {base,id:original}=fixture(t)
  const stage=theater(base,'',()=>assert.fail('不启动模型'))
  const script=stage.act({op:'theater',do:'save',script:{title:'回收',scene:'',system:'',model:presets[0],seconds:1,retries:0,skipIdle:false}})
  const prepare=()=>stage.act({op:'theater',do:'prepare',script,seats:[{name:'甲',fields:{}}]})
  const a=prepare(),b=prepare(),c=prepare()
  const remove=(id:string)=>stage.act({op:'theater',do:'delete',id})
  assert.throws(()=>remove('../场次'))
  stage.act({op:'theater',do:'end',id:b})
  for(const id of [a,b]){
    remove(id)
    assert.throws(()=>remove(id))
    assert.equal(read<State>(join(base.root,'小剧场','回收站',id,'场次.json')).id,id)
  }
  await stage.close()
  const dir=join(base.root,'小剧场','场次',c)
  const state=read<State>(join(dir,'场次.json'))
  state.phase='paused'
  save(dir,state)
  const reload=theater(base,'')
  try{
    assert.throws(()=>reload.act({op:'theater',do:'delete',id:c}),/先落幕/)
    assert.deepEqual(reload.view().shows.map(s=>s.id),[c,original])
    assert.equal(reload.view().scripts[0].id,script)
  }finally{await reload.close()}
})
