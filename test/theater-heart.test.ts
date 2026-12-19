import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {randomUUIDv7 as uuid} from 'node:crypto'
import {join} from 'node:path'
import {cpSync,mkdirSync,mkdtempDisposableSync,readFileSync,writeFileSync} from 'node:fs'
import test from 'node:test'
import {setTimeout as wait} from 'node:timers/promises'
import {initializeMind} from '../server/defaults.ts'
import {root,runtime} from '../server/entry.ts'
import {period} from '../server/heart.ts'
import {presets,storage} from '../server/store.ts'
import {branchRoot,createShow,minds,post} from '../server/theater/ensemble.ts'
import {session} from '../server/theater/session.ts'

function fixture(t:test.TestContext,names=['甲']){
  mkdirSync(runtime,{recursive:true})
  const tmp=mkdtempDisposableSync(join(runtime,'theater-heart-'))
  t.after(()=>tmp.remove())
  const id=uuid(),dir=join(tmp.path,id),model=presets[0],base=storage(tmp.path,root)
  const s=createShow(dir,id,{id:uuid(),title:'收件',scene:'',system:'',seconds:2,model,retries:0,skipIdle:false},
    names.map(name=>({name,fields:{}})),base,Date.now())
  const stores=new Map(s.cast.map(c=>[c.id,storage(branchRoot(dir,c.id),root,undefined,true)]))
  const c=s.cast[0],store=stores.get(c.id)!
  return {id,dir,model,base,s,stores,c,store,home:store.root}
}

test('场内构思只读已交付给本分支的信、只提醒常规思维，返回剧场时点',async t=>{
  const {id,dir,model,base,s,stores}=fixture(t,['甲','乙'])
  const [a,b]=s.cast
  const deliver=(to:string,body:string)=>post(dir,s,a,{to,summary:'短讯',body},{web:true},Date.now(),stores)
  const real=deliver(b.address,'已交付'),other=deliver(a.address,'另一收件人')
  const archived=deliver(b.address,'副本正文')
  const intermediate=join(base.root,'投递时',id)
  cpSync(dir,intermediate,{recursive:true})
  s.opened=true;s.phase='paused'
  const delivery=session(intermediate,s,root,'',()=>{throw Error('不得调用')})
  try{
    delivery.command({op:'theater',do:'step',id})
    assert.equal(s.tick,1)
    s.notices=[] // No prior action in this fixture. Test document reads separately.
  }finally{await delivery.close()}
  const future=deliver(b.address,'未交付')
  future.due=3
  const temporary=uuid(),store=stores.get(b.id)!
  initializeMind(join(store.root,'灵',b.name),temporary)
  s.runs.push({...model,actor:b.id,id:uuid(),thought:temporary,kind:'mail',tick:1,status:'done',attempt:0})
  s.notices.push({actor:b.id,thought:'启蒙',text:'测试',due:2,delivery:'wait'})
  const moved=join(base.root,'恢复检查',id)
  cpSync(dir,moved,{recursive:true})
  writeFileSync(archived.link,'原库后来改过')
  const received=join(intermediate,'往来','信件',archived.id,'正文.md')
  writeFileSync(received,'中间副本后来改过')
  const local=join(moved,'往来','信件',archived.id,'正文.md')
  const input=[
    {op:'heart'},
    ...[real,other,future].map(l=>({op:'document',path:l.link})),
    {op:'document',path:real.link,text:'尝试改写'},
    {op:'remind',target:temporary,text:'无效'},
    {op:'remind',target:'启蒙',text:'下刻'},
    {op:'status'},
    {op:'document',path:archived.link},
    {op:'document',path:local},
    {op:'document',path:received}
  ]
  const log=join(base.root,'回传.json')
  const restoredState=structuredClone(s)
  const scene=session(moved,restoredState,root,'',(_,args,home)=>{
    const folder=join(home!,'行动','唤醒-'+args[1])
    writeFileSync(join(folder,'请求-01.json'),JSON.stringify({thought:'启蒙',input:[],keys:[],tools:{visible:['select_context','environment']}}))
    writeFileSync(join(folder,'回执-01.json'),'{"items":[]}')
    return spawn(process.execPath,['-e',`
      const input=JSON.parse(process.argv[1]),out=[]
      const send=()=>{
        const args=input[out.length],tool=args.op==='status'?'environment':'select_context'
        console.log('tool='+JSON.stringify({call:String(out.length),tool,args}))
      }
      require('node:readline').createInterface({input:process.stdin}).on('line',line=>{
        out.push(JSON.parse(line).result)
        if(out.length<input.length)return send()
        require('node:fs').writeFileSync(process.argv[2],JSON.stringify(out))
        process.exit(0)
      })
      console.log('request=1')
      send()
    `,JSON.stringify(input),log],{windowsHide:true,timeout:5000})
  },Date.now,base)
  try{
    scene.command({op:'theater',do:'step',id})
    for(let i=0;i<300&&scene.busy();i++)await wait(20)
    assert.equal(restoredState.runs.length,2,restoredState.reason??JSON.stringify(restoredState.events))
    const run=restoredState.runs.at(-1)!
    assert.equal(run.status,'done',run.error??restoredState.reason??'未完成场内行动')
    const [heart,read,foreign,early,write,rejected,accepted,env,oldLink,newLink,receivedLink]=JSON.parse(readFileSync(log,'utf8'))
    assert.deepEqual(heart.thoughts,['启蒙'])
    assert.equal(heart.tick,2)
    assert.ok(!('period' in heart)&&!('next' in heart))
    assert.equal(read.text,'已交付')
    assert.equal(oldLink.text,'副本正文')
    assert.equal(newLink.text,'副本正文')
    assert.equal(receivedLink.text,'副本正文')
    for(const result of [foreign,early,write,rejected])assert.ok(result.error)
    assert.equal(readFileSync(join(moved,'往来','信件',real.id,'正文.md'),'utf8'),'已交付')
    const restored=storage(branchRoot(moved,b.id),root,undefined,true,base)
    assert.equal(accepted.tick,3)
    assert.deepEqual(restored.space(b.name,temporary).inspect(2*period).pending,[])
    const original=restored.space(b.name,'启蒙').view(2*period)
    assert.equal(original.next,3*period)
    assert.deepEqual(original.pending.map(m=>m.text),['下刻'])
    assert.equal(env.terminalDirectory,join(base.root,'终端','工作区'))
  }finally{await scene.close()}
})

test('临时思维在续发和暂停点产生的分支仍然不接受寄信或提醒',async t=>{
  const {id,dir,model,base,s,c,home,store,stores}=fixture(t)
  s.opened=true;s.phase='paused'
  s.runs.push({...model,actor:c.id,id:uuid(),thought:'启蒙',kind:'opening',round:1,tick:0,status:'done',attempt:0})
  post(dir,s,c,{to:c.address,summary:'短讯',body:'正文'},{web:true},Date.now(),stores)
  const fork=uuid(),paused=uuid()
  const scene=session(dir,s,root,'',(_,args)=>{
    const folder=join(home,'行动','唤醒-'+args[1])
    const initial=JSON.parse(readFileSync(join(folder,'行动.json'),'utf8')).thought
    for(const name of [fork,paused])initializeMind(join(home,'灵',c.name),name)
    for(const [i,thought] of [initial,fork].entries()){
      writeFileSync(join(folder,'请求-0'+(i+1)+'.json'),JSON.stringify({thought,input:[],keys:[]}))
      writeFileSync(join(folder,'回执-0'+(i+1)+'.json'),'{"items":[]}')
    }
    return spawn(process.execPath,['-e',`
      console.log('request=1')
      console.log('heart='+JSON.stringify({round:2,thought:process.argv[1]}))
      process.stdin.once('data',()=>{
        console.log('request=2')
        console.log('paused='+JSON.stringify({after:2,thought:process.argv[2],reason:'budget'}))
        process.stdin.destroy()
      })
    `,fork,paused],{windowsHide:true,timeout:5000})
  },Date.now,base)
  try{
    scene.command({op:'theater',do:'step',id})
    for(let i=0;i<300&&scene.busy();i++)await wait(20)
    const run=s.runs.at(-1)!
    assert.equal(run.kind,'mail')
    assert.equal(run.status,'paused',run.error??s.reason??'缺少暂停点')
    assert.deepEqual(run.branches,[fork,paused])
    assert.deepEqual(minds(store,c,s),['启蒙'])
  }finally{await scene.close()}
})

test('重新打开落幕场次的行动详情时不覆盖历史分支的初始意象',async t=>{
  const {dir,model,base,s,c,home,store}=fixture(t)
  const job=store.stageRun(c.name,'启蒙',model,'',[c.address],{context:'测试'})
  store.finish(job.id,'done')
  s.runs.push({...model,actor:c.id,id:job.id,thought:'启蒙',kind:'opening',tick:0,status:'done',attempt:0})
  s.phase='ended'
  const file=join(home,'灵',c.name,'意象','初始意象.md')
  writeFileSync(file,'旧版初始意象')
  const replay=session(dir,s,root,'',undefined,Date.now,base)
  try{
    assert.equal(replay.detail(job.id).summary.status,'done')
    assert.equal(readFileSync(file,'utf8'),'旧版初始意象')
  }finally{await replay.close()}
})
