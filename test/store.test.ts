import test from 'node:test'
import assert from 'node:assert/strict'
import {realpathSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {mkdtempDisposableSync,mkdirSync,readFileSync,writeFileSync,mkdtempSync,rmSync,existsSync,renameSync,readdirSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {spawn} from 'node:child_process'
import {setTimeout as pause} from 'node:timers/promises'
import {nextBatch} from '../server/letters.ts'
import {root,runtime,ticket,valid} from '../server/entry.ts'
import {storage,validName,presets,type Run} from '../server/store.ts'
import {actions} from '../server/actions.ts'
import {publishDirectory} from '../server/publish.ts'
import {task} from '../server/task.ts'
import {createInterface} from 'node:readline'
import {execution} from '../server/execution.ts'
import type {Live} from '../server/store.ts'

function sample(t: test.TestContext){
  mkdirSync(runtime,{recursive:true})
  const dir=mkdtempSync(join(runtime,'fixture-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const evidence=join(dir,'行动')
  mkdirSync(evidence,{recursive:true})
  const store=storage(dir,root)
  const name='单元测试'
  const {act}=actions(store,dir)
  act({op:'create',name,fields:{domain:'测试域',by:'羽',idea:'原文 $&',wish:'第一行\n第二行'}})
  const input:Run={name,mode:'trial',model:presets[0].model,effort:'low',origin:store.profile(name).origin,system:'\n原文\n'}
  return {dir,store,act,name,evidence,input}
}

test('new spirit copies the template and retains exact text, without starting a run',t=>{
  const {dir,name,store,act}=sample(t)
  const p=store.profile(name)
  assert.deepEqual(p.birth,{name,domain:'测试域',by:'羽',method:'祈愿'})
  assert.match(p.origin,/原文 \$&/)
  assert.match(p.origin,/第一行\n第二行/)
  assert.equal(p.minds[0].heart,null)
  assert.ok(existsSync(join(dir,'灵',name,'往来/消息')))
  assert.equal(store.state().records.length,0)
  assert.throws(()=>act({op:'create',name,fields:{}}),/同名/)
  assert.throws(()=>act({op:'edit',name:'默认'} as never))
  assert.equal(store.profile('默认').origin,readFileSync(join(root,'灵/默认/原点.md'),'utf8'))
})

test('creating an origin treats headings inside every submitted field as literal text',t=>{
  const {store,act}=sample(t)
  const fields={idea:'引用\n## 唤醒祈愿\n保留 $& 和 ## 初始关系',wish:'## 初始关系\n祈愿原文',relations:'实际关系'}
  act({op:'create',name:'引用测试',fields})
  const text=store.profile('引用测试').origin.replaceAll('\r\n','\n')
  assert.ok(text.includes("灵域，AI-native world，L'灵 est condamné à être libre。——To 灵\n\n"+fields.idea+'\n\n## 唤醒祈愿\n\n希望你能在灵域中自由生长，积极乐观，善于探索。\n\n'+fields.wish+'\n\n## 初始脉络'))
  assert.ok(text.trimEnd().endsWith('## 初始关系\n\n'+fields.relations))
})

test('原点按灵独立封存，刻度与重启恢复改写和缺失的原件',t=>{
  const {dir,store,act,name,input}=sample(t)
  const file=join(dir,'灵',name,'原点.md')
  const master=join(dir,'原点',name+'.md')
  const previous=input.origin
  assert.equal(readFileSync(master,'utf8'),previous)
  assert.throws(()=>act({op:'edit',name,previous,origin:'改'} as never))
  store.create('另一灵',{})
  const other=store.profile('另一灵').origin
  writeFileSync(file,'改')
  assert.throws(()=>store.prepare(input),/变动/)
  assert.throws(()=>store.prepare({...input,origin:'改'}),/封存/)
  store.enforce()
  assert.equal(store.profile(name).origin,previous)
  assert.equal(store.profile('另一灵').origin,other)
  rmSync(master,{force:true})
  rmSync(file)
  const partial=storage(dir,root)
  assert.match(partial.state().unavailable[name],/封存缺失/)
  assert.throws(()=>partial.profile(name),/封存缺失/)
  assert.equal(partial.profile('另一灵').origin,other)
  store.enforce()
  assert.equal(readFileSync(master,'utf8'),previous)
  assert.equal(store.profile(name).origin,previous)
  rmSync(master,{force:true})
  writeFileSync(master,other)
  assert.throws(()=>storage(dir,root).profile(name),/灵名不符/)
  store.enforce()
  assert.equal(store.profile(name).origin,previous)
  rmSync(file)
  assert.equal(storage(dir,root).profile(name).origin,previous)
  assert.equal(readFileSync(master,'utf8'),previous)
  for(const bad of ['默认','CON','../x','x:y','..','a/b','a\\b',' a','a.','']){
    assert.equal(validName(bad),false)
    assert.throws(()=>act({op:'create',name:bad,fields:{}}))
  }
  assert.throws(()=>store.detail('../'))
  assert.throws(()=>store.profile('..'))
})

test('independent run keeps origin, prompt, request, receipt and latest heart distinct',t=>{
  const {dir,store,evidence,name,input}=sample(t)
  const id=store.prepare(input)
  const path=join(evidence,'启蒙-'+id)
  const write=(key:string,data:unknown)=>writeFileSync(join(path,key),JSON.stringify(data))
  const request={input:[],base:input.system,thought:'启蒙'}
  write('请求-01.json',request)
  write('思维/启蒙/脑海.json',{parts:[],base:input.system})
  assert.equal(store.detail(id,id).summary.status,'running')
  assert.equal(store.detail(id).summary.status,'interrupted')
  assert.equal(store.profile(name).minds[0].heart,null)
  write('回执-01.json',{elapsed_ms:123,items:[{type:'message',content:[{text:'示例'}]}],usage:{total_tokens:8}})
  store.finish(id,'done')
  writeFileSync(join(dir,'灵',name,'原点.md'),input.origin+'\n变更')
  const d=store.detail(id)
  assert.equal(d.summary.total,8)
  assert.equal(d.summary.final,'示例')
  assert.equal(d.origin,input.origin)
  assert.deepEqual(d.requests,[request])
  assert.equal(d.summary.system,input.system)
  assert.equal(store.state().records[0].status,'done')
})

test('first thought runs only once and cannot use the template',t=>{
  const {dir,store,input,act,name}=sample(t)
  const first={...input,mode:'first' as const}
  assert.throws(()=>store.prepare({...first,name:'默认',origin:store.profile('默认').origin}))
  assert.throws(()=>store.prepare({...first,model:'not-available'}))
  assert.throws(()=>act({op:'run',...first}),/找不到 Core/)
  const id=store.prepare(first)
  writeFileSync(join(dir,'灵',name,'思维/启蒙/脑海.json'),'{"base":"","parts":[]}')
  store.finish(id,'stopped')
  assert.throws(()=>store.prepare(first),/已有启蒙/)
  assert.equal(store.detail(id).summary.status,'stopped')
  assert.ok(store.prepare(input))
  assert.throws(()=>act({op:'stop',id}),/不在运行/)
})

test('browser pairing is scoped and expires',()=>{
  const code=ticket('local')
  assert.ok(valid('local',code))
  assert.ok(!valid('other',code))
  assert.ok(!valid('local',ticket('local',(Date.now()-121000).toString(36))))
})


test('duplicate starts and cross-run stops are rejected while a worker is active',async t=>{
  const {dir,store,input}=sample(t)
  const control=actions(store,dir,(_core,args)=>{
    assert.equal(args[0],'--workbench')
    assert.deepEqual(args.slice(2),[input.model,input.effort])
    return spawn(process.execPath,['-e',`console.log('request=1'); console.log('delta="部分输出"'); setTimeout(()=>{},8000)`],
      {windowsHide:true,stdio:['pipe','pipe','pipe']})
  })
  const id=control.act({op:'run',...input})
  try{
    assert.throws(()=>control.act({op:'run',...input}),/已有思维/)
    assert.throws(()=>control.act({op:'stop',id:'not-this-one'}),/不在运行/)
    for(let i=0;i<50&&!control.active()?.text;i++)await pause(50)
    assert.equal(control.active()?.text,'部分输出')
    assert.equal(control.active()?.round,1)
    control.act({op:'stop',id})
  }finally{await control.close()}
  assert.equal(store.detail(id).summary.status,'stopped')
  assert.equal(store.detail(id).stop?.text,'部分输出')
  assert.equal(store.detail(id).forced,true)
  assert.equal(control.active(),undefined)
})

const example={to:'乙',summary:'一行短讯 <test>',body:'# 只在正文出现\n\n第二段。\r\n'}
test('one shared Markdown document, two indexes, metadata only and no unbound identity',t=>{
  const {dir,store,act,name}=sample(t)
  act({op:'create',name:'乙',fields:{}})
  const send={op:'send_letter' as const,name,...example}
  for(const bad of [{to:'默认'},{name:'默认'},{to:'../'},{summary:' '},{summary:'a\nb'},{body:''}])
    assert.throws(()=>act({...send,...bad}))
  assert.throws(()=>store.mail.open('../../'))
  assert.deepEqual(store.mail.list(),[])
  const id=act(send)
  const [e]=store.state().letters
  assert.equal(e.from,name)
  assert.equal(e.id,id)
  assert.equal(e.due,nextBatch(e.sent))
  assert.equal('body' in e,false)
  assert.equal(store.state().records.length,0)
  assert.equal(store.mail.open(id).body,example.body)
  for(const who of [name,'乙']){
    const base=join(dir,'灵',who)
    const index=join(base,'往来/信件')
    const text=readFileSync(join(index,id+'.md'),'utf8')
    assert.ok(!text.includes('只在正文出现'))
    const target=resolve(index,text.match(/\]\((.+)\)/)![1])
    assert.equal(target,resolve(base,e.link))
    assert.equal(target,join(dir,'往来/信件',id,'正文.md'))
    assert.equal(readFileSync(target,'utf8'),example.body)
  }
  const source={run:'a-run',call:'one'}
  const saved=store.mail.send(name,example,source)
  assert.deepEqual(store.mail.send(name,example,source),saved)
  assert.equal(store.mail.list().length,2)
  assert.throws(()=>act({op:'receive_model',model:'bogus',effort:'low'}))
  assert.deepEqual(store.state().receiveModel,presets[0])
})

async function idle(control:ReturnType<typeof actions>){
  for(let i=0;i<120&&control.active();i++)await pause(25)
  assert.equal(control.active(),undefined)
}
test('trial tool and web send together, each gets a new thought, reply waits one more batch',async t=>{
  const {dir,name,store,input,evidence}=sample(t)
  let at=179000
  const calls:string[][]=[]
  const reply=(to:string)=>`
    const args=${JSON.stringify({...example,from:'伪造',to})}
    console.log('request=1');console.log('tool='+JSON.stringify({tool:'send_letter',args,call:'test-call'}))
    process.stdin.once('data',data=>{
      const ack=JSON.parse(data.toString())
      process.exit(ack.call==='test-call'&&ack.result.sent&&ack.result.to===args.to&&ack.result.link?0:1)
    })`
  const worker=(_core:string,args:string[])=>{
    calls.push(args)
    const folder=join(evidence,(calls.length===1?'启蒙-':'收信-')+args[1])
    if(calls.length<=2)writeFileSync(join(folder,'请求-01.json'),JSON.stringify({tools:{visible:['send_letter']},thought:calls.length===1?'启蒙':args[1],input:[]}))
    const code=calls.length===1?reply('乙'):calls.length===2?reply(name):'console.log("request=1")'
    return spawn(process.execPath,['-e',code],{windowsHide:true,stdio:['pipe','pipe','pipe'] as const})
  }
  const engine=actions(store,dir,worker,()=>at)
  t.after(()=>engine.close())
  engine.act({op:'create',name:'乙',fields:{}})
  const trial=engine.act({op:'run',...input})
  await idle(engine)
  assert.equal(store.detail(trial).summary.status,'done')
  const spec=JSON.parse(readFileSync(join(evidence,'启蒙-'+trial,'行动.json'),'utf8'))
  assert.ok(spec.people.includes('乙')&&!spec.people.includes('默认'))
  const [first]=store.pending()
  assert.equal(first.from,name)
  assert.deepEqual(first.source,{run:trial,call:'test-call'})
  const second=engine.act({op:'send_letter',name,...example})
  engine.schedule()
  assert.equal(calls.length,1)
  assert.equal(first.due,180000)
  assert.equal(nextBatch(first.due),360000)
  assert.deepEqual(store.profile('乙').minds.map(m=>m.title),['启蒙'])
  engine.act({op:'receive_model',...presets[1]})
  await engine.close()
  const recovered=storage(dir,root)
  const service=actions(recovered,dir,worker,()=>at)
  t.after(()=>service.close())
  at=180000
  service.schedule()
  assert.equal(service.active()?.id,first.id)
  assert.equal(service.active()?.mode,'letter')
  assert.equal(service.active()?.name,'乙')
  assert.deepEqual(calls[1].slice(2),['gpt-6-luna','high'])
  service.schedule()
  await idle(service)
  assert.equal(calls.length,3)
  for(const id of [first.id,second]){
    const d=recovered.detail(id)
    assert.equal(d.summary.mode,'letter')
    assert.equal(d.summary.system,'')
    assert.equal(d.summary.status,'done')
    assert.deepEqual(d.history.map(h=>h.title),[id])
    assert.ok(existsSync(join(dir,'灵/乙/思维',id,'思考')))
  }
  const [answer]=recovered.pending()
  assert.equal(answer.due,360000)
  assert.equal(answer.from,'乙')
  assert.equal(answer.to,name)
  assert.equal(recovered.profile(name).minds.length,1)
  at=360000
  service.schedule()
  await idle(service)
  assert.equal(calls.length,4)
  assert.deepEqual(recovered.pending(),[])
  assert.equal(recovered.profile(name).minds.length,2)
  assert.throws(()=>recovered.receive(first),/已有/)
  service.schedule()
  assert.equal(calls.length,4)
  assert.equal(recovered.state().records.length,4)
})

test('delivery rolls back the first index if the second cannot be written',t=>{
  const {store,dir,name}=sample(t)
  store.create('乙',{})
  const path=join(dir,'灵/乙/往来/信件')
  renameSync(path,path+'-missing')
  assert.throws(()=>store.mail.send(name,example,{web:true}))
  assert.deepEqual(readdirSync(join(dir,'灵',name,'往来/信件')),[])
  assert.deepEqual(readdirSync(join(dir,'往来/信件')),[])
  assert.deepEqual(store.pending(),[])
})

test('the clock wakes a spirit without web activity and a failed receipt is never retried',async t=>{
  const {store,dir,name}=sample(t)
  let at=179950,calls=0
  const service=actions(store,dir,()=>{
    calls++
    return spawn(process.execPath,['-e','process.exit(1)'],{windowsHide:true,stdio:['pipe','pipe','pipe']})
  },()=>at)
  t.after(()=>service.close())
  const id=service.act({op:'send_letter',name,...example,to:name})
  service.schedule()
  assert.equal(calls,0)
  at=180000
  for(let i=0;i<50&&!calls;i++)await pause(20)
  await idle(service)
  assert.equal(calls,1)
  assert.equal(store.detail(id).summary.status,'failed')
  assert.equal(store.mail.open(id).body,example.body)
  service.schedule()
  assert.equal(calls,1)
})

test('separate system texts persist and receipt uses its own snapshot',t=>{
  const {dir,store,act,name,input}=sample(t)
  for(const scene of ['被唤醒','收信寄信'] as const){
    act({op:'system',scene,previous:'',text:'\n'+scene+'\n'})
    assert.throws(()=>act({op:'system',scene,previous:'',text:'other'}))
  }
  const saved=storage(dir,root)
  assert.equal(saved.state().systems.被唤醒,'\n被唤醒\n')
  const id=act({op:'send_letter',name,...example,to:name})
  saved.receive(saved.mail.envelope(id))
  act({op:'system',scene:'收信寄信',previous:'\n收信寄信\n',text:''})
  assert.equal(saved.detail(id).summary.system,'\n收信寄信\n')
  assert.equal(store.state().systems.收信寄信,'')
  assert.equal(store.detail(store.prepare(input)).summary.system,input.system)
})

test('personal correspondence has no model activity in either direction',t=>{
  const {dir,store,act,name,input}=sample(t)
  mkdirSync(join(dir,'往来'),{recursive:true})
  writeFileSync(join(dir,'往来/亲自收发.json'),JSON.stringify([name]))
  store.create('乙',{})
  const id=act({op:'send_letter',name:'乙',...example,to:name})
  assert.equal(store.mail.open(id).body,example.body)
  assert.deepEqual(store.pending(),[])
  assert.throws(()=>store.receive(store.mail.envelope(id)),/亲自/)
  assert.throws(()=>store.prepare(input),/亲自/)
  act({op:'send_letter',name,...example})
  assert.equal(store.pending()[0].to,'乙')
  assert.equal(store.state().records.length,0)
})

test('interrupted attempt retains complete events and never bills a partial sum as the total', t=>{
  const {store,evidence,input}=sample(t)
  const id=store.prepare(input), dir=join(evidence,'启蒙-'+id)
  for(const i of ['01','02'])writeFileSync(join(dir,'请求-'+i+'.json'),JSON.stringify({thought:'启蒙',input:[]}))
  writeFileSync(join(dir,'回执-01.json'),JSON.stringify({items:[],usage:{total_tokens:11}}))
  writeFileSync(join(dir,'事件-02.jsonl'),'{"event":["created","r2"]}\n{"event":')
  store.finish(id,'stopped')
  const detail=store.detail(id)
  assert.equal(detail.summary.total,null)
  assert.deepEqual(detail.summary.counts,{round:2,received:1,unknown:1,total:11})
  assert.deepEqual(store.state().records[0].counts,detail.summary.counts)
  assert.equal(detail.summary.rounds,1)
  assert.deepEqual(detail.events[1][0],{event:['created','r2']})
  assert.match(JSON.stringify(detail.events[1][1]),/worker_exit.*stopped/)
})

test('试跑记录单次推理超时并拒绝越界值',t=>{
  const {store,input}=sample(t)
  for(const timeout of [0,91,1.5])assert.throws(()=>store.prepare({...input,timeout}),/超时/)
  const id=store.prepare({...input,timeout:12})
  assert.equal(store.detail(id,id).summary.timeout,12)
})

test('本次工具设置校验，服务再次核对行动权限、声明和名单',t=>{
  const {store,name,input,act,evidence}=sample(t)
  assert.match(act({op:'clock_now'}),/T.*Z$/)
  assert.throws(()=>store.prepare({...input,toolAccess:{clock_now:'wrong' as 'off'}}),/工具设置/)
  assert.throws(()=>store.prepare({...input,name:'默认',origin:store.profile('默认').origin,toolAccess:{send_letter:'initial'}}),/不能寄信/)
  const id=store.prepare({...input,toolAccess:{send_letter:'deferred',clock_now:'off'}})
  const live={id,name,round:1,mode:input.mode,text:'',stopping:false}
  const stamp=(visible:string[])=>writeFileSync(join(evidence,'启蒙-'+id,'请求-01.json'),JSON.stringify({tools:{visible}}))
  stamp(['clock_now'])
  assert.throws(()=>store.authorize(live,'clock_now'),/无权/)
  assert.throws(()=>store.authorize(live,'send_letter',name),/没有声明/)
  stamp(['send_letter'])
  assert.throws(()=>store.authorize(live,'send_letter','未知'),/无权/)
  store.authorize(live,'send_letter',name)
  assert.throws(()=>store.authorize({...live,stopping:true},'send_letter',name),/无权/)
  store.finish(id,'done')
  assert.throws(()=>store.authorize(live,'send_letter',name),/无权/)
})

test('确认只放行原调用，批准时重查权限，超时取消等待',async t=>{
  const {store,input,name,evidence}=sample(t)
  assert.throws(()=>store.prepare({...input,confirmTools:['other' as 'clock_now']}),/确认设置/)
  const id=store.prepare({...input,confirmTools:['clock_now'],toolAccess:{clock_now:'initial'}})
  const live:Live={id,name,round:1,mode:input.mode,text:'',stopping:false}
  const folder=join(evidence,'启蒙-'+id)
  const setVisible=(visible:string[])=>writeFileSync(join(folder,'请求-01.json'),JSON.stringify({thought:'启蒙',input:[],tools:{visible}}))
  const replies:unknown[]=[]
  let reads=0,stops=0
  const sequence:string[]=[]
  const env=execution(store,live,()=>String(++reads),()=>{throw Error('unexpected letter')},
    ack=>{sequence.push('ack');replies.push(ack)},()=>{sequence.push('stop');stops++;env.cancel()})
  const ask=(call:string)=>env.request(JSON.stringify({call,tool:'clock_now',args:{}}))
  setVisible(['clock_now'])
  ask('a')
  assert.equal(reads,0)
  const first=live.pending!.token
  setVisible([])
  env.decide(first,true)
  assert.equal(reads,0)
  assert.match(JSON.stringify(replies),/没有声明/)
  setVisible(['clock_now'])
  ask('b')
  assert.throws(()=>env.decide(first,true),/无效/)
  env.decide(live.pending!.token,true)
  assert.equal(reads,1)
  const file=join(folder,'行动.json')
  writeFileSync(file,JSON.stringify({...JSON.parse(readFileSync(file,'utf8')),started:Date.now()-91000}))
  ask('c')
  await pause(20)
  assert.equal(live.pending,undefined)
  assert.equal(stops,1)
  assert.deepEqual(sequence.slice(-2),['stop','ack'])
  assert.equal(reads,1)
  assert.equal(replies.length,3)
  assert.match(readFileSync(join(folder,'授权.jsonl'),'utf8'),/expired/)
})

test('persistent pipe accepts two writes or stops while waiting for the second', {timeout:8000},async t=>{
  for(const cancel of [false,true]){
    const child=spawn(process.execPath,['-e',
      "let n=0;require('node:readline').createInterface({input:process.stdin}).on('line',s=>{console.log(++n+':'+s);if(n===2)process.stdin.destroy()})"
    ],{windowsHide:true,stdio:'pipe'})
    const closed=new Promise(resolve=>child.once('close',resolve))
    t.after(()=>{child.kill()})
    const lines=createInterface({input:child.stdout})[Symbol.asyncIterator]()
    const prompts:string[]=[]
    const job=task(async({signal,ask})=>{
      signal.addEventListener('abort',()=>child.kill(),{once:true})
      const rows:string[]=[]
      for(const label of ['a','b']){
        child.stdin.write(await ask(label)+'\n')
        const row=await lines.next()
        assert.ok(!row.done)
        rows.push(row.value)
      }
      return rows
    },q=>prompts.push(q))
    assert.deepEqual(prompts,['a'])
    job.input('青')
    assert.throws(()=>job.input('duplicate'))
    for(let i=0;i<200&&prompts.length===1;i++)await pause(10)
    assert.deepEqual(prompts,['a','b'])
    if(cancel){
      job.cancel(Error('cancelled'))
      await assert.rejects(job.done,/cancelled/)
    }else{
      job.input('蓝')
      assert.deepEqual(await job.done,['1:青','2:蓝'])
    }
    await closed
    assert.throws(()=>job.input('late'))
  }
})

test('programmatic calls and Core share authorization, input, timeouts and close',async t=>{
  const {store,input,evidence,name}=sample(t)
  const id=store.prepare({...input,confirmTools:['request_input'],toolAccess:{request_input:'initial',clock_now:'off'}})
  const folder=join(evidence,'启蒙-'+id)
  const live:Live={id,name,mode:'trial',round:1,text:'',stopping:false}
  const ack:unknown[]=[]
  const reply=(r:unknown)=>ack.push(r)
  const env=execution(store,live,()=>'',()=>{throw Error('unexpected mail')},reply,()=>{ack.push('stop');env.cancel()})
  const send={tool:'request_input' as const,args:{question:'颜色'},call:'first'}
  writeFileSync(join(folder,'请求-01.json'),JSON.stringify({tools:{visible:['request_input','clock_now']}}))
  env.invoke({call:'off',tool:'clock_now',args:{}},reply)
  assert.match(JSON.stringify(ack.pop()),/无权/)
  env.invoke(send,reply)
  const token=live.pending!.token
  assert.throws(()=>env.input(token,'x'))
  env.decide(token,true)
  assert.throws(()=>env.input(token,'x'))
  const next=live.pending!.token
  env.input(next,'蓝')
  assert.throws(()=>env.input(next,'重复'))
  await pause(5)
  assert.deepEqual(ack,[{call:'first',tool:'request_input',result:{text:'蓝'}}])
  env.request(JSON.stringify({...send,call:'second'}))
  env.decide(live.pending!.token,true)
  env.close()
  await pause(5)
  assert.equal(ack.length,1)
  assert.equal(live.pending,undefined)
  const file=join(folder,'行动.json')
  writeFileSync(file,JSON.stringify({...JSON.parse(readFileSync(file,'utf8')),confirmTools:[],started:Date.now()-91000}))
  env.request(JSON.stringify({...send,call:'late'}))
  await pause(15)
  assert.equal(ack[1],'stop')
  assert.equal(ack.length,3)
  assert.match(readFileSync(join(folder,'交互.jsonl'),'utf8'),/expired/)
})

test('目录短暂占用只重试最后一步，已有目标和其他错误立即返回',t=>{
  const {dir}=sample(t)
  const stage=join(dir,'stage'),target=join(dir,'target')
  mkdirSync(stage)
  writeFileSync(join(stage,'原文'),'一次')
  let calls=0
  const busy=Object.assign(Error('busy'),{code:'EPERM'})
  const move=(from:string,to:string)=>{
    if(++calls<3)throw busy
    renameSync(from,to)
  }
  publishDirectory(stage,target,move)
  assert.equal(calls,3)
  assert.equal(readFileSync(join(target,'原文'),'utf8'),'一次')
  mkdirSync(stage)
  calls=0
  assert.throws(()=>publishDirectory(stage,target,move),busy)
  assert.equal(calls,1)
  assert.throws(()=>publishDirectory(stage,join(dir,'other'),()=>{
    calls++
    throw Object.assign(Error('disk full'),{code:'ENOSPC'})
  }),/disk full/)
  assert.equal(calls,2)
  assert.ok(existsSync(stage))
})

test('暂停点与脑海、原点、名单和轮次绑定，重复续发不会再启动',t=>{
  const {dir,store,evidence,input,act}=sample(t)
  for(const steps of [0,11,1.2,NaN])assert.throws(()=>store.prepare({...input,steps}),/推理次数/)
  const id=store.prepare({...input,steps:1})
  const folder=join(evidence,'启蒙-'+id)
  const heart=join(folder,'思维/启蒙/脑海.json')
  writeFileSync(heart,'{"parts":[]}')
  writeFileSync(join(folder,'请求-01.json'),'{"input":[]}')
  writeFileSync(join(folder,'回执-01.json'),'{"items":[]}')
  store.finish(id,'paused',undefined,false,{after:1,thought:'启蒙',reason:'budget'})
  const fresh=storage(dir,root)
  assert.throws(()=>fresh.resume(id,0,1),/失效/)
  assert.throws(()=>fresh.resume(id,1,11),/推理次数/)
  writeFileSync(heart,'{"parts":[{}]}')
  assert.throws(()=>fresh.resume(id,1,1),/变动/)
  writeFileSync(heart,'{"parts":[]}')
  writeFileSync(join(dir,'灵',input.name,'原点.md'),input.origin+'改')
  assert.throws(()=>fresh.resume(id,1,1),/变动/)
  fresh.enforce()
  assert.equal(fresh.resume(id,1,2,'继续').after,1)
  assert.throws(()=>fresh.resume(id,1,1),/失效/)
  assert.equal(fresh.detail(id,id).segments[0].text,'继续')
  assert.equal(fresh.detail(id,id).pause,undefined)
  fresh.finish(id,'failed','worker failed')
  const interrupted=fresh.detail(id)
  assert.equal(interrupted.summary.status,'paused')
  assert.equal(interrupted.segments[0].error,'worker failed')
  fresh.resume(id,1,1)
  writeFileSync(join(folder,'请求-02.json'),'{"input":[]}')
  fresh.finish(id,'failed','already prepared')
  assert.equal(fresh.detail(id).summary.status,'failed')
  assert.throws(()=>fresh.resume(id,1,1),/失效/)
})

test('收信准备异常时不提前消耗信封，修复后才入队一次',t=>{
  const {store,name,dir}=sample(t)
  const letter=store.mail.send(name,{to:name,body:'B',summary:'S'},{web:true})
  const file=join(dir,'灵',name,'思维/启蒙/心中.json'),heart=readFileSync(file)
  writeFileSync(file,'{')
  assert.throws(()=>store.receive(letter))
  assert.deepEqual(store.pending(),[letter])
  writeFileSync(file,heart)
  store.receive(letter)
  assert.equal(store.pending().length,0)
  assert.throws(()=>store.receive(letter),/已有收信/)
})

test('保存经历失败不能吞掉梳理交接，错误随行动可见',t=>{
  const {store,dir,evidence}=sample(t)
  const name=store.create('另一位',{domain:'格林童话'})
  const {id}=store.wake(name,'启蒙',{tick:7,events:[],messages:[]})
  renameSync(join(dir,'灵',name,'经历'),join(dir,'灵',name,'空目录'))
  writeFileSync(join(dir,'灵',name,'经历'),'x')
  writeFileSync(join(evidence,'唤醒-'+id,'回执-01.json'),'{"items":[]}')
  store.finish(id,'done')
  assert.match(store.detail(id).summary.error!,/保存经历失败/)
  assert.equal(store.impressions(name).pending[0].id,id)
})

test('新增灵不改变进行中的名单，损坏记录不会阻塞其他灵',t=>{
  const {store,evidence,input,dir,name}=sample(t)
  const id=store.prepare({...input,mode:'first',steps:1})
  const folder=join(evidence,'启蒙-'+id),file=join(folder,'行动.json')
  writeFileSync(join(dir,'灵',name,'思维/启蒙/脑海.json'),'{"parts":[]}')
  const note={tick:7,messages:[],events:[{path:'事项/a.json',text:'a'}]}
  const req={input:[{content:[{text:'工具'}]},{content:[{text:JSON.stringify(note)}]}],
    parts:[{key:'tool',source:'tool',count:1},{key:'心中/z99/1/新事件/7',source:'新事件/7',count:1}]}
  writeFileSync(join(folder,'请求-01.json'),JSON.stringify(req))
  writeFileSync(join(folder,'回执-01.json'),'{"items":[]}')
  store.finish(id,'paused',undefined,false,{after:1,thought:'启蒙',reason:'budget'})
  store.create('后来者',{})
  const broken=readFileSync(file)
  writeFileSync(file,'{')
  assert.deepEqual([...store.pausedThoughts()],[name+'/*'])
  writeFileSync(file,broken)
  const next=store.resume(id,1,1)
  assert.deepEqual(JSON.parse(readFileSync(file,'utf8')).people,[name])
  assert.deepEqual(store.savedDeliveries({...next,round:0,next:2,text:'',stopping:false}),[note])
  assert.throws(()=>store.resume(id,1,1),/失效/)
})

test('续发启动期间接收的答复与追加文字在启动失败后仍可按序送达',t=>{
  const {store,evidence,input,name}=sample(t)
  const id=store.prepare(input),folder=join(evidence,'启蒙-'+id)
  const heart=join(folder,'思维/启蒙/脑海.json')
  writeFileSync(heart,'{"parts":[]}')
  writeFileSync(join(folder,'请求-01.json'),'{"input":[]}')
  writeFileSync(join(folder,'回执-01.json'),'{"items":[]}')
  store.finish(id,'paused',undefined,false,{after:1,thought:'启蒙',reason:'input'})
  const broken=actions(store,root,()=>{throw Error('spawn failed')})
  assert.throws(()=>broken.act({op:'resume',id,after:1,steps:1}),/spawn failed/)
  assert.equal(store.detail(id).summary.status,'paused')
  const token=store.interact(id,{kind:'question',question:'方向'})
  const live:Live={id,name,mode:'trial',after:1,round:0,next:2,text:'',stopping:false}
  store.resume(id,1,1)
  const answer=store.interact(id,{kind:'input',token,text:'南'},live)
  const initial=[{id:answer,text:JSON.stringify({question_id:token,text:'南'})}]
  assert.deepEqual(store.takeInput(live,2,false),initial)
  const extra=store.interact(id,{kind:'input',text:'补充'},live)
  store.finish(id,'failed','worker failed')
  assert.equal(store.detail(id).summary.status,'paused')
  assert.throws(()=>store.interact(id,{kind:'input',token,text:'重复'}))
  store.resume(id,1,1)
  live.next=2
  assert.deepEqual(store.takeInput(live,2,false),[...initial,{id:extra,text:'补充'}])
  writeFileSync(heart,'{"parts":[{}]}')
  assert.throws(()=>store.interact(id,{kind:'input',text:'现场已变'},live),/变动/)
  store.finish(id,'failed','invalid checkpoint')
  assert.equal(store.detail(id).summary.status,'failed')
})

test('工作台计时只接受有效毫秒数，唤回只消费本次标识，不启动行动',async t=>{
  const {store,act}=sample(t)
  for(const ms of [0,-1,0.5,NaN,2**31,'20' as unknown as number])assert.throws(()=>act({op:'clock_wait',ms}))
  const token=act({op:'clock_wait',ms:8000})
  assert.throws(()=>act({op:'clock_wait',ms:50}))
  assert.throws(()=>act({op:'wake',id:'workbench',token:'other'}))
  assert.equal(act({op:'wake',id:'workbench',token}),token)
  assert.throws(()=>act({op:'wake',id:'workbench',token}))
  assert.equal(store.state().timer?.result?.reason,'interrupted')
  const next=act({op:'clock_wait',ms:20})
  assert.throws(()=>act({op:'wake',id:'workbench',token}))
  for(let i=0;i<50&&!store.timer.snapshot()?.result;i++)await pause(10)
  const s=store.state()
  assert.equal(s.timer?.token,next)
  assert.equal(s.timer?.result?.reason,'elapsed')
  assert.ok(s.timer!.result!.elapsedMs>=20)
  assert.equal(s.records.length,0)
})

test('等待受声明、逐次确认、预算与进程生命周期管理',async t=>{
  const {store,input,evidence,name}=sample(t)
  const id=store.prepare({...input,toolAccess:{clock_wait:'initial'},confirmTools:['clock_wait']})
  const folder=join(evidence,'启蒙-'+id)
  const live:Live={id,name,mode:'trial',round:1,text:'',stopping:false}
  const replies:unknown[]=[]
  const env=execution(store,live,()=>'',()=>{throw Error('no letters')},r=>replies.push(r),()=>{throw Error('no timeout')})
  const request=(ms:number)=>env.request(JSON.stringify({tool:'clock_wait',call:'clock',args:{ms}}))
  const visible=(v:string[])=>writeFileSync(join(folder,'请求-01.json'),JSON.stringify({tools:{visible:v}}))
  visible([])
  request(1)
  assert.match(JSON.stringify(replies.pop()),/没有声明/)
  visible(['clock_wait'])
  request(50)
  env.decide(live.pending!.token,false)
  assert.match(JSON.stringify(replies.pop()),/未获允许/)
  request(90001)
  env.decide(live.pending!.token,true)
  await pause(5)
  assert.match(JSON.stringify(replies.pop()),/未开始等待/)
  request(5000)
  const approval=live.pending!.token
  env.decide(approval,true)
  const timer=live.pending!.token
  assert.notEqual(timer,approval)
  assert.throws(()=>env.wake(approval))
  assert.throws(()=>env.input(timer,'x'))
  assert.throws(()=>env.decide(timer,true))
  env.wake(timer)
  assert.throws(()=>env.wake(timer))
  await pause(10)
  assert.equal(replies.length,1)
  assert.match(JSON.stringify(replies.pop()),/interrupted/)
  request(50)
  env.decide(live.pending!.token,true)
  env.close()
  await pause(80)
  assert.equal(replies.length,0)
  assert.equal(live.pending,undefined)
  assert.match(readFileSync(join(folder,'交互.jsonl'),'utf8'),/closed/)
})

test('项目跟随行动授权，关掉写入或替换目录都不能落盘',t=>{
  using temp=mkdtempDisposableSync(join(tmpdir(),'ly-grant-'))
  const {store,input,evidence,name}=sample(t)
  assert.throws(()=>store.prepare({...input,toolAccess:{files:'initial'}}),/工作目录/)
  const directory=join(temp.path,'项目')
  mkdirSync(directory)
  for(const enabled of [false,true]){
    const id=store.prepare({...input,directory,toolAccess:enabled?{}:{write_file:'off'},confirmTools:['write_file']})
    const folder=join(evidence,'启蒙-'+id)
    writeFileSync(join(folder,'请求-01.json'),JSON.stringify({tools:{visible:['write_file']},input:[],keys:[]}))
    const live:Live={id,name,mode:'trial',round:1,text:'',stopping:false}
    const replies:unknown[]=[]
    const env=execution(store,live,()=>'',()=>{throw Error()},r=>replies.push(r),()=>{})
    t.after(()=>env.close())
    env.request(JSON.stringify({tool:'write_file',call:'save',args:{path:'a',text:'x'}}))
    if(enabled){
      const token=live.pending!.token
      renameSync(directory,directory+'-old')
      mkdirSync(directory)
      env.decide(token,true)
      assert.match(JSON.stringify(replies),/替换/)
      assert.equal(store.detail(id).projectMissing,true)
    }else assert.match(JSON.stringify(replies),/无权/)
    assert.equal(existsSync(join(directory,'a')),false)
    assert.equal(live.pending,undefined)
  }
})

test('四类补丁统一服从写入开关，一次批准整份补丁，拒绝不落盘',async t=>{
  const {store,input,evidence,name}=sample(t)
  const patch=['*** Begin Patch','*** Update File: a','@@','-a','+A','*** Add File: added','+new',
    '*** Update File: b','*** Move to: moved','@@','-b','+B','*** Delete File: c','*** End Patch'].join('\n')
  for(const mode of ['off','allow','deny','direct','expired']){
    using tmp=mkdtempDisposableSync(join(tmpdir(),'ly-grant-patch-'))
    const directory=tmp.path,confirm=mode==='allow'||mode==='deny'
    for(const key of ['a','b','c'])writeFileSync(join(directory,key),key+'\n')
    const id=store.prepare({...input,directory,toolAccess:{write_file:mode==='off'?'off':'initial'},confirmTools:confirm?['write_file']:[]})
    const folder=join(evidence,'启蒙-'+id)
    writeFileSync(join(folder,'请求-01.json'),JSON.stringify({tools:{visible:['apply_patch']},input:[],keys:[]}))
    const live:Live={id,name,mode:'trial',round:1,text:'',stopping:false}
    if(mode==='expired'){
      const file=join(folder,'行动.json')
      writeFileSync(file,JSON.stringify({...JSON.parse(readFileSync(file,'utf8')),started:Date.now()-91000}))
    }
    const replies:unknown[]=[]
    const env=execution(store,live,()=>'',()=>{throw Error()},r=>replies.push(r),()=>{replies.push('stop')})
    t.after(()=>env.close())
    env.request(JSON.stringify({tool:'apply_patch',call:'patch',args:{patch}}))
    for(let i=0;i<150&&!live.pending&&!replies.length;i++)await pause(20)
    assert.equal(!!live.pending,confirm)
    if(confirm){
      assert.equal(live.pending!.preview!.changes.length,4)
      assert.deepEqual(readdirSync(directory),['a','b','c'])
      const token=live.pending!.token
      env.decide(token,mode==='allow')
      assert.throws(()=>env.decide(token,true))
    }
    if(mode==='expired')assert.equal(replies.shift(),'stop')
    assert.equal(replies.length,1)
    if(mode==='direct'||mode==='allow'){
      assert.match(JSON.stringify(replies),/"applied":true/)
      assert.deepEqual(readdirSync(directory),['a','added','moved'])
      assert.equal(readFileSync(join(directory,'a'),'utf8'),'A\n')
    }else{
      assert.match(JSON.stringify(replies),/无权|未获允许|超时/)
      assert.deepEqual(readdirSync(directory),['a','b','c'])
    }
  }
})

test('工作目录看图共用读取权限，拒绝越界与伪图，截图与暂停现场一同核对',async t=>{
  using tmp=mkdtempDisposableSync(join(tmpdir(),'ly-images-'))
  const {act,store,input,evidence}=sample(t)
  const directory=tmp.path
  const ask=(path:string)=>act({op:'view_image',directory,args:{path}})
  writeFileSync(join(directory,'文字.png'),'只有文字')
  await assert.rejects(ask('文字.png'),/解码失败/)
  await assert.rejects(ask('../文件.png'))
  await assert.rejects(ask('.'),/普通图片/)
  assert.throws(()=>store.prepare({...input,directory,toolAccess:{files:'off',view_image:'initial'}}),/共用/)
  const off=store.prepare({...input,directory,toolAccess:{files:'off'}})
  assert.equal(store.detail(off).summary.toolAccess?.view_image,'off')
  assert.throws(()=>store.authorize({id:off,mode:'trial',name:input.name,round:1,text:'',stopping:false},'view_image'),/无权/)
  const url='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
  const {attachments}=await import('../server/images.ts')
  const accept=(url:string)=>attachments([{url,send:false}],new AbortController().signal)
  await assert.rejects(accept('https://example.invalid/image.png'),/请选择/)
  const images=await accept(url)
  assert.equal(images[0].width,1)
  const id=store.prepare(input,undefined,images)
  const folder=join(evidence,'启蒙-'+id)
  writeFileSync(join(folder,'思维/启蒙/脑海.json'),'{"parts":[]}')
  writeFileSync(join(folder,'请求-01.json'),'{"input":[]}')
  writeFileSync(join(folder,'回执-01.json'),'{"items":[]}')
  store.finish(id,'paused',undefined,false,{after:1,thought:'启蒙',reason:'budget'})
  writeFileSync(join(folder,'图像.json'),'[]')
  assert.throws(()=>store.resume(id,1,1),/变动/)
})
test('终端拒绝时不启动，切换灵并结束上一行动后仍可与网页共用同一进程',async t=>{
  const {store,name,evidence,input,act}=sample(t)
  const other=store.create('后续',{})
  const start={op:'start',command:'$s=[Console]::ReadLine(); Write-Output ("收到"+$s)',waitMs:0}
  async function invoke(who:string,args:unknown,mode:'off'|'confirm'|'direct'){
    const id=store.prepare({...input,name:who,origin:store.profile(who).origin,
      toolAccess:mode==='off'?{terminal:'off'}:{},confirmTools:mode==='confirm'?['terminal']:[]})
    const live:Live={id,name:who,round:1,mode:'trial',text:'',stopping:false}
    writeFileSync(join(evidence,'启蒙-'+id,'请求-01.json'),JSON.stringify({tools:{visible:['terminal']},input:[]}))
    const ack=Promise.withResolvers<any>()
    const env=execution(store,live,()=>'',()=>{throw Error('unexpected mail')},ack.resolve,()=>{})
    env.request(JSON.stringify({call:'terminal-test',tool:'terminal',args}))
    if(mode==='confirm')env.decide(live.pending!.token,false)
    const {result}=await ack.promise
    env.close()
    store.finish(id,'done')
    return result
  }
  try{
    assert.match((await invoke(name,start,'off')).error,/无权/)
    assert.match((await invoke(name,start,'confirm')).error,/未获允许/)
    assert.equal(store.terminal.running(),0)
    const {id}=await invoke(name,start,'direct')
    const list=await act({op:'terminal',args:{op:'list'}})
    assert.ok('sessions' in list)
    assert.equal(list.sessions[0].source?.name,name)
    assert.equal(list.sessions[0].id,id)
    const result=await invoke(other,{op:'write',id,text:'跨行动\n',waitMs:3500},'direct')
    assert.equal(result.code,0,result.error)
    assert.match(JSON.stringify(result.output),/收到跨行动/)
    const page=await act({op:'terminal',args:{op:'read',id}})
    assert.ok('output' in page)
    assert.deepEqual(page.output,result.output)
  }finally{await store.terminal.close()}
})
test('行动过期后不再投递或写入，先停止再返回唯一的失败回执',t=>{
  using tmp=mkdtempDisposableSync(join(tmpdir(),'ly-expiry-'))
  const {store,input,evidence,name}=sample(t)
  const to=store.create('收件人',{})
  const id=store.prepare({...input,directory:tmp.path,toolAccess:{clock_wait:'initial',clock_now:'initial'}})
  const folder=join(evidence,'启蒙-'+id),spec=join(folder,'行动.json')
  writeFileSync(spec,JSON.stringify({...JSON.parse(readFileSync(spec,'utf8')),started:Date.now()-91000}))
  const attempts=[
    {tool:'send_letter',args:{to,summary:'过期',body:'不应发送'}},
    {tool:'write_file',args:{path:'x',text:'不应写入'}},
    {tool:'files',args:{op:'list'}},
    {tool:'view_image',args:{path:'x.png'}},
    {tool:'terminal',args:{op:'list'}},
    {tool:'clock_now',args:{}},
    {tool:'clock_wait',args:{ms:1}},
  ]
  writeFileSync(join(folder,'请求-01.json'),JSON.stringify({tools:{visible:attempts.map(a=>a.tool)}}))
  for(const attempt of attempts){
    const sequence:string[]=[]
    const live:Live={id,name,round:1,mode:'trial',text:'',stopping:false}
    const env=execution(store,live,()=>{throw Error('不应读时钟')},()=>{sequence.push('send');throw Error('不应投递')},
      ack=>sequence.push(JSON.stringify(ack)),()=>sequence.push('stop'))
    env.request(JSON.stringify({call:'late',...attempt}))
    assert.equal(sequence[0],'stop',attempt.tool)
    assert.equal(sequence.length,2)
    assert.match(sequence[1],/超时/)
    assert.deepEqual(readdirSync(tmp.path),[])
  }
})

test('工作台计入在途搜索，关闭等取消回执落盘，退出期间不再接受新写入',async()=>{
  using dir=mkdtempDisposableSync(join(tmpdir(),'ly-shutdown-'))
  const store=storage(dir.path,root,async(_,signal)=>{
    await new Promise<void>(resolve=>signal.addEventListener('abort',()=>resolve(),{once:true}))
    await pause(30)
    return {output:'迟到的回执'}
  })
  const control=actions(store,dir.path)
  const work=control.act({op:'web_search',args:{search_query:[{q:'test'}]}})
  assert.equal(store.state().searchCount,1)
  assert.equal(store.state().httpCount,0)
  const closed=control.close()
  assert.throws(()=>control.act({op:'create',name:'停机中',fields:{wish:'测试'}}),/退出/)
  await closed
  assert.equal(store.state().searchCount,0)
  const row=store.search.recent()[0]
  assert.equal(row.error,'搜索已取消')
  assert.equal(row.key,(await work).key)
})

test('行动环境切换目录、终端继承与恢复，首次接入遵守显式关闭',async t=>{
  const {store,name,evidence,input,act}=sample(t)
  using a=mkdtempDisposableSync(join(tmpdir(),'ly-env-a-'))
  using b=mkdtempDisposableSync(join(tmpdir(),'ly-env-b-'))
  writeFileSync(join(a.path,'marker.txt'),'first')
  writeFileSync(join(b.path,'marker.txt'),'second')
  const id=store.prepare({...input,toolAccess:{write_file:'off'}})
  const live:Live={id,name,round:1,mode:'trial',text:'',stopping:false}
  const request=(visible:string[])=>writeFileSync(join(evidence,'启蒙-'+id,'请求-0'+live.round+'.json'),JSON.stringify({tools:{visible},input:[]}))
  async function invoke(tool:string,args:unknown){
    const ack=Promise.withResolvers<any>()
    const env=execution(store,live,()=>'',()=>{throw Error('unexpected mail')},ack.resolve,()=>{})
    env.request(JSON.stringify({call:'unit-'+crypto.randomUUID(),tool,args}))
    const {result}=await ack.promise
    env.close()
    return result
  }
  request(['environment','terminal'])
  const variable='LY_LOCAL_'+crypto.randomUUID().slice(0,8)
  const start=async(tty=false)=>invoke('terminal',{op:'start',tty,waitMs:4500,
    command:'Get-Content marker.txt; Write-Output ("VAL="+$env:'+variable+')'})
  const text=(r:any)=>r.output.map((x:any)=>x.text).join('')
  try{
    const first=await invoke('environment',{op:'change',directory:a.path,variables:[{name:variable,value:'本次'}]})
    assert.equal(first.activated.files,'initial')
    assert.equal(first.activated.apply_patch,'off')
    assert.match((await invoke('files',{op:'read',path:'marker.txt'})).error,/声明/)
    live.round=2
    request(['environment','terminal','files','write_file'])
    assert.equal((await invoke('files',{op:'read',path:'marker.txt'})).text,'first')
    assert.match((await invoke('write_file',{path:'marker.txt',text:'no'})).error,/无权/)
    assert.match(text(await start()),/first[\s\S]*VAL=本次/)
    const broken=await invoke('environment',{op:'change',directory:b.path,variables:[{name:'bad=name',value:'x'}]})
    assert.ok(broken.error)
    assert.equal((await invoke('environment',{op:'status'})).project,realpathSync.native(a.path))
    await invoke('environment',{op:'change',directory:b.path})
    assert.equal((await invoke('files',{op:'read',path:'marker.txt'})).text,'second')
    assert.match(text(await start(true)),/second[\s\S]*VAL=本次/)
    assert.equal(process.env[variable],undefined)
    const manual=await act({op:'environment',args:{op:'variables',names:[variable]}})
    assert.ok('variables' in manual&&'missing' in manual.variables![0])
    await invoke('environment',{op:'change',variables:[{name:variable.toLowerCase()}]})
    assert.equal((await invoke('environment',{op:'variables',names:[variable]})).variables[0].missing,true)
    assert.doesNotMatch(text(await start()),/VAL=本次/)
    await assert.rejects(act({op:'environment',id,args:{op:'change',directory:a.path}}),/暂停点/)
  }finally{store.finish(id,'done');await store.terminal.close()}
})

test('自动收信按需接入项目，文件按下一轮声明开放，延迟读取不提前加载',async t=>{
  const {store,evidence,name,input}=sample(t)
  using tmp=mkdtempDisposableSync(join(tmpdir(),'ly-receive-'))
  writeFileSync(join(tmp.path,'marker.txt'),'letter')
  const letter=store.mail.send(name,{to:name,summary:'test',body:'fixture'},{web:true},Date.now())
  const {id}=store.receive(letter)
  const live:Live={name,id,round:1,mode:'letter',text:'',stopping:false}
  for(const [round,visible] of [[1,['environment']],[2,['files']]] as const){
    live.round=round
    writeFileSync(join(evidence,'收信-'+id,'请求-0'+round+'.json'),JSON.stringify({tools:{visible},input:[]}))
    if(round===1){
      assert.equal(store.detail(id).summary.toolAccess?.environment,'deferred')
      store.authorize(live,'environment')
      const r=await store.environmentFor({op:'change',directory:tmp.path},new AbortController().signal,{id},{live,call:'change'})
      assert.ok(r.op==='change'&&r.activated?.write_file==='initial')
      assert.throws(()=>store.authorize(live,'files'),/声明/)
    }else assert.equal(store.authorize(live,'files').workspace?.directory,realpathSync.native(tmp.path))
  }
  store.finish(id,'done')
  const trial=store.prepare({...input,toolAccess:{files:'deferred'}})
  const s=store.detail(trial).summary
  assert.equal(s.toolAccess?.files,'off')
  assert.equal(s.onAttach?.view_image,'deferred')
  assert.equal(s.onAttach?.apply_patch,'initial')
})

test('异步输入按请求分界收取，未读通知不续发，拒绝迟到或重复答复',t=>{
  const {store,input,name}=sample(t)
  const id=store.prepare(input)
  const live:Live={id,name,round:1,next:2,mode:'trial',text:'',stopping:false}
  const post=(entry:Parameters<typeof store.interact>[1])=>store.interact(id,entry,live)
  assert.throws(()=>post({kind:'question',question:'选项',options:[' ']}))
  const token=post({kind:'question',question:'方向',options:['东','西']})
  assert.throws(()=>post({kind:'input',token,text:' '}))
  assert.throws(()=>post({kind:'input',token:'other',text:'西'}))
  assert.deepEqual(store.takeInput(live,2,false),[])
  const answer=post({kind:'input',token,text:'西'})
  assert.throws(()=>post({kind:'input',token,text:null}))
  live.round=2
  assert.throws(()=>store.takeInput(live,2,false))
  assert.equal(store.takeInput(live,2,true),true)
  assert.deepEqual(store.takeInput(live,3,false),[{id:answer,text:JSON.stringify({question_id:token,text:'西'})}])
  live.round=3
  const note=post({kind:'notify',text:'完成'})
  assert.equal(store.takeInput(live,3,true),false)
  assert.throws(()=>post({kind:'input',text:'迟到'}))
  store.finish(id,'done')
  assert.equal(store.state().records[0].unread,1)
  store.interact(id,{kind:'read',token:note})
  assert.equal(store.state().records[0].unread,0)
})

test('自动收信的交互工具分别按需加载、关闭或逐次确认，不为其他工具授权',t=>{
  const {store,act,name,evidence}=sample(t)
  const configure={op:'receive_model' as const,...presets[0]}
  assert.throws(()=>act({...configure,channels:{notify:'initial' as 'off'}}))
  act({...configure,channels:{notify:'confirm',clock_wait:'off'}})
  act(configure)
  const letter=store.mail.send(name,{to:name,summary:'test',body:'fixture'},{web:true})
  const {id}=store.receive(letter)
  const live:Live={id,name,round:1,mode:'letter',text:'',stopping:false}
  const request=join(evidence,'收信-'+id,'请求-01.json')
  writeFileSync(request,JSON.stringify({tools:{visible:['clock_wait','notify','request_input']},input:[]}))
  assert.throws(()=>store.authorize(live,'clock_wait'),/无权/)
  assert.equal(store.authorize(live,'request_input').confirm,false)
  assert.equal(store.authorize(live,'notify').confirm,true)
  const ack:unknown[]=[]
  const tools=execution(store,live,()=>'',()=>{throw Error('mail')},r=>ack.push(r),()=>{})
  tools.request(JSON.stringify({call:'note',tool:'notify',args:{text:'通知'}}))
  assert.ok(live.pending)
  assert.equal(store.detail(id,id).inbox.length,0)
  tools.decide(live.pending.token,false)
  assert.equal(store.detail(id,id).inbox.length,0)
  assert.match(JSON.stringify(ack),/未获允许/)
  tools.request(JSON.stringify({call:'question',tool:'request_input',args:{question:'继续',async:true}}))
  assert.equal(store.detail(id,id).summary.questions,1)
  assert.equal(live.pending,undefined)
  store.finish(id,'stopped')
})
