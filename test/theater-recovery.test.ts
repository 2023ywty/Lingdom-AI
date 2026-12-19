import test from 'node:test'
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {mkdirSync,mkdtempDisposableSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {randomUUIDv7 as uuid} from 'node:crypto'
import {setTimeout as wait} from 'node:timers/promises'
import {root,runtime} from '../server/entry.ts'
import {initializeMind} from '../server/defaults.ts'
import {storage,presets} from '../server/store.ts'
import {theater} from '../server/theater/index.ts'
import {session} from '../server/theater/session.ts'
import {address,branchRoot,createShow,post,save} from '../server/theater/ensemble.ts'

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
  }finally{await show.close()}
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
