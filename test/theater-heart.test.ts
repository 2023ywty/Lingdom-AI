import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {randomUUIDv7 as uuid} from 'node:crypto'
import {join} from 'node:path'
import {cpSync,mkdirSync,mkdtempDisposableSync,readFileSync,renameSync,writeFileSync} from 'node:fs'
import test from 'node:test'
import {setTimeout as wait} from 'node:timers/promises'
import {initializeMind} from '../server/defaults.ts'
import {root,runtime} from '../server/entry.ts'
import {period} from '../server/heart.ts'
import {presets,storage} from '../server/store.ts'
import {branchRoot,createShow,minds,post,read,type State} from '../server/theater/ensemble.ts'
import {office} from '../server/theater/office.ts'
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
    {op:'document',path:received},
    ...[archived,other,future].map(l=>({op:'document',path:'信件/'+l.id+'/正文.md'}))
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
    const [heart,read,foreign,early,write,rejected,accepted,env,oldLink,newLink,receivedLink,relative,wrong,premature]=JSON.parse(readFileSync(log,'utf8'))
    assert.deepEqual(heart.thoughts,['启蒙'])
    assert.equal(heart.tick,2)
    assert.ok(!('period' in heart)&&!('next' in heart))
    assert.equal(read.text,'已交付')
    assert.equal(oldLink.text,'副本正文')
    assert.equal(newLink.text,'副本正文')
    assert.equal(receivedLink.text,'副本正文')
    assert.equal(relative.text,'副本正文')
    for(const result of [foreign,early,write,rejected,wrong,premature])assert.ok(result.error)
    assert.equal(readFileSync(join(moved,'往来','信件',real.id,'正文.md'),'utf8'),'已交付')
    const restored=storage(branchRoot(moved,b.id),root,undefined,true,base)
    assert.equal(accepted.tick,3)
    assert.equal(accepted.schedule,'场内时点')
    assert.equal(accepted.queued,true)
    assert.deepEqual(restored.space(b.name,temporary).inspect(2*period).pending,[])
    const original=restored.space(b.name,'启蒙').view(2*period)
    assert.equal(original.next,3*period)
    assert.deepEqual(original.pending.map(m=>m.text),['下刻'])
    assert.equal(env.terminalDirectory,join(base.root,'终端','工作区'))
  }finally{await scene.close()}
})

test('携带往来入场只按原地址读本地已收信副本，场内时点不与原世界时间比较',t=>{
  const {base,s,model}=fixture(t)
  const name=base.create('白雪',{}),other=base.create('灯神',{})
  const send=(from:string,to:string,body:string)=>base.mail.send(from,{to,summary:'占卜',body},{web:true})
  const letter=send(other,name,'入场前的原话'),pending=send(other,name,'尚未投递'),outgoing=send(name,other,'寄出的信')
  const received=base.receive(letter)
  const request=JSON.stringify({thought:letter.id,tools:{visible:['read_letters']}})
  writeFileSync(join(base.root,'行动','收信-'+letter.id,'请求-01.json'),request)
  const original={...received,thought:letter.id,round:1,text:'',stopping:false,next:2}
  const args={op:'letter' as const,path:letter.link}
  assert.throws(()=>base.compose(original,args,letter.due-1),/未找到/)
  assert.deepEqual(base.compose(original,args,letter.due),{text:'入场前的原话'})

  const dir=join(base.root,'分支回放')
  const show=createShow(dir,uuid(),s.script,[{name}],base,Date.now())
  const home=branchRoot(dir,show.cast[0].id),store=storage(home,root,undefined,true)
  writeFileSync(join(base.root,'往来','信件',letter.id,'正文.md'),'原世界后续改写')
  const run=store.stageRun(name,'启蒙',model,'',[],{context:'入场'})
  writeFileSync(join(home,'行动','唤醒-'+run.id,'请求-01.json'),JSON.stringify({thought:'启蒙',tools:{visible:['read_letters']}}))
  const live={...run,round:1,text:'',stopping:false,next:2}
  const open=(path=letter.link)=>store.compose(live,{op:'letter',path},0,{readLetter:()=>undefined})
  assert.deepEqual(open(),{text:'入场前的原话'})
  for(const path of [pending.link,outgoing.link,'信件/'+letter.id+'/正文.md',letter.link+'/..'])
    assert.throws(()=>open(path),/未找到/)
  const receipt=join(home,'行动','收信-'+letter.id,'行动.json')
  for(const spec of [{mode:'wake',name},{mode:'letter',name:other}]){
    writeFileSync(receipt,JSON.stringify(spec))
    assert.throws(()=>open(),/未找到/)
  }
  writeFileSync(receipt,JSON.stringify({mode:'letter',name}))
  const folder=join(home,'往来','信件',letter.id)
  writeFileSync(join(folder,'信封.json'),JSON.stringify({...letter,to:other}))
  assert.throws(()=>open(),/未找到/)
  writeFileSync(join(folder,'信封.json'),JSON.stringify(letter))
  assert.deepEqual(open(),{text:'入场前的原话'})
  renameSync(join(folder,'历史'),join(folder,'未标记'))
  assert.throws(()=>open(),/未找到/)
})

test('判断跨重启带回整批来信的脉络，按收件灵过滤，保留旧消息，不转发正文',async t=>{
  const {id,dir,model,s,c,home,stores}=fixture(t,['白雪','阿拉丁'])
  const sender=s.cast[1]
  s.opened=true;s.phase='paused';s.office=office()
  s.runs.push({...model,actor:c.id,id:uuid(),thought:'启蒙',kind:'opening',round:1,tick:0,status:'done',attempt:0})
  const send=(summary:string,to=c.address)=>post(dir,s,sender,{to,summary,body:'三个贵人是我随口编的。'},{web:true},1,stores)
  const first=send('占卜委托说明'),second=send('补充说明')
  const judge='身份已被认出。'
  const stage=session(dir,s,root,'',(_,args)=>{
    const folder=join(home,'行动','唤醒-'+args[1])
    const {thought}=read<{thought:string}>(join(folder,'行动.json'))
    writeFileSync(join(folder,'请求-01.json'),JSON.stringify({thought,input:[],keys:[]}))
    writeFileSync(join(folder,'回执-01.json'),'{"items":[]}')
    writeFileSync(join(folder,'判断.json'),JSON.stringify({target:'启蒙',judgment:judge,delivery:'interrupt'}))
    return spawn(process.execPath,['-e',''],{windowsHide:true})
  })
  try{
    stage.command({op:'theater',do:'step',id})
    for(let i=0;i<150&&stage.busy();i++)await wait(20)
    assert.equal(s.notices.length,1)
    assert.deepEqual(s.notices[0].batch,[first.id,second.id])
    assert.equal(s.notices[0].text,judge)
    assert.equal(s.notices[0].due,2)
    assert.equal(s.notices[0].delivery,'interrupt')
    assert.doesNotMatch(JSON.stringify(stage.inspect().events.filter(e=>e.public)),/占卜|贵人|身份已被认出/)
  }finally{await stage.close()}
  const restored=read<State>(join(dir,'场次.json'))
  const other=send('别人的信',sender.address),future=send('未到时点')
  other.due=1;future.due=3
  restored.letters.push(other,future)
  restored.notices[0].batch!.push(other.id,future.id)
  restored.notices.push({actor:c.id,thought:'启蒙',due:2,text:'旧消息',delivery:'wait'})
  const wake=session(dir,restored,root,'',()=>spawn(process.execPath,['-e',''],{windowsHide:true}))
  try{
    wake.command({op:'theater',do:'step',id})
    const last=restored.runs.at(-1)!
    assert.equal(last.kind,'wake')
    const {stage}=read<{stage:{context:string}}>(join(home,'行动','唤醒-'+last.id,'行动.json'))
    const batch=[first,second].map(l=>({来自:sender.address,留言:l.summary,地址:'信件/'+l.id+'/正文.md'}))
    assert.deepEqual(JSON.parse(JSON.parse(stage.context).事项).消息,[{判断:judge,脉络:{本批来信:batch}},'旧消息'])
    assert.doesNotMatch(stage.context,/三个贵人|别人的信|未到时点/)
  }finally{await wake.close()}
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

test('重新打开落幕场次的行动详情时不覆盖历史分支的世界意象',async t=>{
  const {dir,model,base,s,c,home,store}=fixture(t)
  const job=store.stageRun(c.name,'启蒙',model,'',[c.address],{context:'测试'})
  store.finish(job.id,'done')
  s.runs.push({...model,actor:c.id,id:job.id,thought:'启蒙',kind:'opening',tick:0,status:'done',attempt:0})
  s.phase='ended'
  const file=join(home,'灵',c.name,'意象','世界意象.md')
  writeFileSync(file,'旧版世界意象')
  const replay=session(dir,s,root,'',undefined,Date.now,base)
  try{
    assert.equal(replay.detail(job.id).summary.status,'done')
    assert.equal(readFileSync(file,'utf8'),'旧版世界意象')
  }finally{await replay.close()}
})
