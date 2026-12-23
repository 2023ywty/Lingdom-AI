import test from 'node:test'
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {mkdirSync,mkdtempSync,rmSync,writeFileSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import {actions} from '../server/actions.ts'
import {root,runtime} from '../server/entry.ts'
import {period,matter,due,type HeartInput} from '../server/heart.ts'
import {storage} from '../server/store.ts'

function setup(t:test.TestContext,worker='setTimeout(()=>{},5000)'){
  mkdirSync(runtime,{recursive:true})
  const dir=mkdtempSync(join(runtime,'heart-')),store=storage(dir,root)
  const name='白纸',thought='启蒙'
  const clock={tick:10}
  const commands:string[][]=[]
  const control=actions(store,dir,(_,args)=>{
    commands.push(args)
    return spawn(process.execPath,['-e',worker,store.detail(args[1],args[1]).summary.thought,String(commands.length)],{windowsHide:true,stdio:['pipe','pipe','pipe']})
  },()=>clock.tick*period+50)
  t.after(async()=>{await control.close();rmSync(dir,{force:true,recursive:true})})
  control.act({op:'create',name,fields:{domain:'格林童话'}})
  const run=(args:HeartInput,title=thought)=>control.act({op:'select_context',name,thought:title,args})
  const enroll=(on=true,title=thought)=>control.act({op:'experiment',name,thought:title,on})
  const heart=(title=thought)=>store.space(name,title)
  const write=(path:string,text:string)=>run({op:'document',path,text})
  const schedule=(tick:number)=>{clock.tick=tick;control.schedule()}
  return {control,store,run,enroll,heart,clock,write,schedule,commands,dir,name}
}
async function until(fn:()=>boolean){
  for(let i=0;i<150&&!fn();i++)await wait(20)
  assert.ok(fn())
}

test('每刻校正世界意象，只补缺失的结构，保留个人内容与启蒙资格',t=>{
  const {dir,store,name,write,schedule}=setup(t)
  store.create('另一位',{})
  const shared=store.profile('默认').images
  const base=join(dir,'灵',name)
  const read=(file:string)=>readFileSync(join(base,file),'utf8')
  assert.equal(store.profile(name).minds.find(m=>m.title==='启蒙')!.heart,null)
  assert.equal(read('意象/意象.md'),'')
  assert.deepEqual(JSON.parse(read('思维/启蒙/心中.json')),{pending:[]})
  assert.equal(read('思维/梳理印象/脑海.json').trim(),'null')
  assert.throws(()=>write('念头/一.md','不创建'))
  write('意象/世界意象.md','临时改动')
  write('意象/意象.md','个人补充')
  write('自我.md','我的自我')
  const other=join(dir,'灵','另一位','意象/世界意象.md')
  rmSync(other)
  schedule(11)
  assert.equal(read('意象/世界意象.md'),shared)
  assert.equal(readFileSync(other,'utf8'),shared)
  write('意象/世界意象.md','再次改动')
  schedule(12)
  assert.equal(read('意象/世界意象.md'),shared)
  const reopened=storage(dir,root)
  assert.equal(read('意象/意象.md'),'个人补充')
  assert.equal(read('自我.md'),'我的自我')
  const trial=reopened.prepare({name,origin:reopened.profile(name).origin,mode:'trial',model:'gpt-6-luna',effort:'low',system:''})
  const copy=join(dir,'行动','启蒙-'+trial)
  assert.equal(readFileSync(join(copy,'意象/世界意象.md'),'utf8'),shared)
  assert.equal(readFileSync(join(copy,'意象/意象.md'),'utf8'),'个人补充')
  assert.equal(readFileSync(join(copy,'自我.md'),'utf8'),'我的自我')
  writeFileSync(join(copy,'意象/意象.md'),'试跑')
  assert.equal(read('意象/意象.md'),'个人补充')
  reopened.finish(trial,'failed')
  const id=reopened.prepare({name,origin:reopened.profile(name).origin,mode:'first',model:'gpt-6-luna',effort:'low',system:''})
  reopened.finish(id,'failed')
})

test('思绪固定正文在清空、重排与梳理印象时保留，每次重读自我',t=>{
  const {store,name,heart,run,write}=setup(t)
  const first=()=>heart().frame(0,undefined,undefined,true,true).rows
  const self=()=>heart().frame(0).rows
  assert.deepEqual(first().map(r=>[r.slot,r.path,r.text]),[['a00','原点.md',store.profile(name).origin],['a01','自我.md',store.profile(name).self]])
  run({op:'compose',refs:[{path:'自我.md',slot:'z99'},{path:'原点.md',slot:'b01'}]})
  assert.equal(first().length,2)
  assert.deepEqual(self().map(r=>r.slot),['a01','b01'])
  run({op:'compose',refs:[]})
  write('自我.md','最新正文')
  assert.deepEqual(self(),[{slot:'a01',path:'自我.md',text:'最新正文'}])
  assert.deepEqual(heart('梳理印象').frame(0).rows,self())
  assert.equal(heart('梳理印象').needsOrigin(),false)
  assert.equal(heart().needsOrigin(),true)
})

test('经历按行动独立留存，只读且可选入心中，记忆没有文档入口',t=>{
  const f=setup(t)
  assert.throws(()=>f.write('记忆/一.md','x'))
  for(const status of ['done','failed','stopped'] as const){
    const id=complete(f,status),base='经历/'+id+'/'
    const path=base+'回执-01.json'
    assert.equal(JSON.parse(f.store.part(f.name,base+'行动.json')).status,status)
    assert.equal(f.store.part(f.name,base+'系统提示词.txt'),'')
    assert.throws(()=>f.write(path,'x'),/只读/)
    assert.throws(()=>f.write(base+'新.md','x'),/只读/)
    writeFileSync(join(f.dir,'行动','唤醒-'+id,'回执-01.json'),'{}')
    f.run({op:'compose',refs:[{slot:'c00',path}]})
    assert.match(f.heart().frame(0).rows[1].text,/前一段/)
  }
})

const review='梳理印象'
test('提醒回执反映目标调度状态，独立试跑不承诺自动唤醒',t=>{
  const {name,store,dir,run,enroll}=setup(t)
  const remind={op:'remind',target:'启蒙',text:'检查测试结果'} as const
  const waiting=run(remind)
  assert.ok('queued' in waiting&&waiting.queued&&waiting.schedule==='未接入刻度')
  enroll()
  const queued=run(remind)
  assert.ok('queued' in queued&&queued.schedule==='已接入刻度'&&queued.tick===11)
  const id=store.prepare({name,origin:store.profile(name).origin,mode:'trial',model:'gpt-6-luna',effort:'low',system:''})
  const req={thought:'启蒙',tools:{visible:['inspect_heart','remind']}}
  writeFileSync(join(dir,'行动','启蒙-'+id,'请求-01.json'),JSON.stringify(req))
  const live={id,name,mode:'trial',thought:'启蒙',round:1,text:'',stopping:false} as const
  for(const input of [remind,{op:'heart'}] as const){
    const result=store.compose(live,input,10*period)
    assert.ok('schedule' in result&&result.schedule==='独立试跑，不自动唤醒')
  }
  assert.equal(store.space(name,'启蒙').view(10*period).pending.length,2)
  store.finish(id,'stopped')
})

test('工具请求本身属于思考，暂停时的手动构思随经历和行动脉络保存',t=>{
  const f=setup(t)
  const {store,name,dir}=f
  const {id}=store.wake(name,'启蒙',{tick:1,events:[],messages:[]})
  const folder=join(dir,'行动','唤醒-'+id)
  const log=JSON.stringify({round:1,at:1,event:['mind_tool','inspect_context','applied']})+'\n'
  writeFileSync(join(folder,'构思.jsonl'),log)
  writeFileSync(join(folder,'请求-01.json'),JSON.stringify({thought:'启蒙',input:[],keys:[]}))
  writeFileSync(join(folder,'回执-01.json'),JSON.stringify({items:[{type:'function_call',namespace:'workspace',name:'terminal'}]}))
  store.finish(id,'stopped')
  const d=store.detail(id)
  assert.equal(d.summary.rounds,1)
  assert.equal(d.summary.final,'')
  assert.deepEqual(d.summary.calls,['workspace.terminal'])
  assert.ok(JSON.stringify(d.events).includes('mind_tool'))
  assert.ok(store.impressions(name).rows.some(row=>row.text.includes('构思.jsonl')))
  writeFileSync(join(folder,'构思.jsonl'),'')
  assert.equal(store.part(name,'经历/'+id+'/构思.jsonl'),log)
})

function complete(f:ReturnType<typeof setup>,status:'failed'|'stopped'|'done'='done',title='启蒙'){
  const {name,store,dir,clock:{tick}}=f
  const {id}=store.wake(name,title,{tick,events:[],messages:[]})
  const folder=join(dir,'行动','唤醒-'+id)
  const write=(path:string,o:unknown)=>writeFileSync(join(folder,path),JSON.stringify(o))
  const req={thought:title,input:[],keys:[]}
  write('请求-01.json',req)
  write('回执-01.json',{items:[{type:'message',content:[{text:'前一段'}]}]})
  write('请求-02.json',req)
  write('回执-02.json',{items:[{type:'function_call',name:'select_context',arguments:'{}',encrypted_content:'opaque'}]})
  if(status==='failed')write('请求-03.json',req)
  store.finish(id,status,undefined,false,undefined,tick*period+20)
  return id
}

test('格林童话自动接入，按行动合并最后一段思考与脉络，梳理自身和无回执的失败不入队',async t=>{
  const f=setup(t,`
    const rl=require('node:readline').createInterface({input:process.stdin})
    rl.once('line',line=>{
      const data=JSON.parse(line)
      if(!data.planned||data.rows.length!==3||data.rows[0].path!=='自我.md'||data.rows[1].text!=='原件'||JSON.parse(data.rows[2].text).actions.length!==3)process.exit(1)
      process.stdout.write('request=1\\n',()=>process.exit(0))
    })
    console.log('heart='+JSON.stringify({thought:process.argv[1],round:1}))
  `)
  const {store,name,write,run,schedule,control,commands}=f
  assert.equal(store.impressions(name).on,true)
  const ids=[complete(f),complete(f,'failed'),complete(f,'stopped')]
  complete(f,'done',review)
  store.finish(store.wake(name,'启蒙',{tick:10,events:[],messages:[]}).id,'failed')
  write('印象/甲.md','原件')
  write('关系/甲.md','不能带入')
  run({op:'compose',refs:[{slot:'b01',path:'印象/甲.md'},{slot:'b02',path:'关系/甲.md'}]},review)
  const v=store.impressions(name,10*period)
  assert.deepEqual(v.rows.map(r=>r.path),['自我.md','印象/甲.md','新事件/11'])
  const {actions}=JSON.parse(v.rows[2].text)
  assert.deepEqual(v.pending.map(r=>r.id),ids)
  assert.deepEqual(actions.map((a:{status:string})=>a.status),['done','failed','stopped'])
  assert.equal(actions[1].last.round,2)
  assert.equal(actions[1].last.output[0].name,'select_context')
  assert.doesNotMatch(v.rows[2].text,/opaque|前一段/)
  const path='行动/'+ids[1]+'/请求-03.json'
  assert.deepEqual(actions[1].trail.rounds.at(-1),{round:3,request:path})
  assert.deepEqual(run({op:'document',path},review),run({op:'document',path}))
  assert.throws(()=>run({op:'document',path,text:'x'},review))
  assert.throws(()=>run({op:'document',path:path+'/../行动.json'},review))
  store.create('乙',{})
  assert.throws(()=>store.space('乙','启蒙').apply({op:'document',path},0))
  assert.throws(()=>store.impressions('乙'))
  schedule(10)
  assert.equal(commands.length,0)
  schedule(11)
  const id=control.active()!.id
  assert.deepEqual(commands[0].slice(-2),['gpt-6-luna','low'])
  await until(()=>!control.active())
  assert.equal(store.detail(id).summary.status,'done')
  assert.equal(store.detail(id).summary.system,v.system)
  assert.deepEqual(store.impressions(name).pending,[])
  schedule(12)
  assert.equal(commands.length,1)
})

test('梳理忙时新结束的行动只进入下一段，重启保留排队和手动关闭，不补历史',t=>{
  const f=setup(t)
  const {store,name,dir,heart,enroll}=f
  complete(f)
  const first=heart(review).triggers(11*period)!
  heart(review).reserve(11,'第一段')
  f.clock.tick=11
  const ids=[complete(f),complete(f)]
  assert.equal(heart(review).triggers(12*period,false),undefined)
  heart(review).delivered(first)
  enroll(false,review)
  complete(f)
  const saved=storage(dir,root).impressions(name,12*period)
  assert.equal(saved.on,false)
  assert.deepEqual(saved.pending.map(a=>a.id),ids)
  enroll(true,review)
  assert.deepEqual(heart(review).triggers(13*period)!.delivery.actions!.map(a=>a.trail.id),ids)
  const id=store.prepare({name,mode:'trial',origin:store.profile(name).origin,system:'',...saved.model})
  const path=join(dir,'行动','启蒙-'+id)
  writeFileSync(join(path,'请求-01.json'),'{"thought":"启蒙"}')
  writeFileSync(join(path,'回执-01.json'),'{"items":[]}')
  store.finish(id,'done')
  assert.equal(store.impressions(name).pending.length,2)
  assert.throws(()=>store.linkedFile('行动/'+id+'/请求-01.json',name))
})

test('个别原件损坏时其余行动仍能交接，修复后在下一刻处理',t=>{
  const f=setup(t)
  const broken=complete(f),ok=complete(f)
  const file=join(f.dir,'行动','唤醒-'+broken,'回执-02.json')
  const bytes=readFileSync(file)
  writeFileSync(file,'{')
  const preview=f.store.impressions(f.name,10*period)
  assert.ok(preview.warning.includes(broken))
  const batch=f.heart(review).triggers(11*period,true,()=>{})!
  assert.deepEqual(batch.delivery.actions!.map(a=>a.trail.id),[ok])
  f.heart(review).delivered(batch)
  writeFileSync(file,bytes)
  assert.deepEqual(f.heart(review).triggers(12*period)!.delivery.actions!.map(a=>a.trail.id),[broken])
})

test('文件按位置及同位放入顺序读取，共享原件，修改不改变旧脑海',t=>{
  const {dir,name,write,run,heart}=setup(t)
  const other=randomUUID()
  mkdirSync(join(dir,'灵',name,'思维',other))
  write('印象/甲.md','初稿')
  write('能力/乙.md','二')
  const refs=[{slot:'z99',path:'能力/乙.md'},{slot:'a00',path:'印象/甲.md'},{slot:'a00',path:'自我.md'}]
  for(const title of ['启蒙',other])run({op:'compose',refs},title)
  const before=heart().frame(0)
  assert.deepEqual(before.rows.map(r=>r.path),['印象/甲.md','自我.md','能力/乙.md'])
  run({op:'document',path:'印象/甲.md',text:'新稿'},other)
  assert.equal(before.rows[0].text,'初稿')
  assert.equal(heart().frame(0).rows[0].text,'新稿')
  assert.equal(heart(other).frame(0).rows[0].text,'新稿')
  assert.equal(heart().view(0).plan?.events,'z99')
  assert.throws(()=>run({op:'compose',refs:[{slot:'a100',path:'自我.md'}]}))
  assert.throws(()=>write('印象/../../原点.md','覆盖'))
  assert.throws(()=>write('事项/错误.json','{"at":0}'))
  assert.throws(()=>run({op:'compose',refs:[],revision:'过期'}))
  assert.equal(heart().view(0).rows.length,2)
})

test('增量放入保留原有引用、事项和新事件位置，返回新版本，下一次按原件重读',t=>{
  const {write,run,heart}=setup(t)
  const task={slot:'a03',path:'事项/午夜.json'},old={slot:'c20',path:'印象/旧.md'},rain={slot:'b01',path:'印象/雨.md'}
  write(task.path,JSON.stringify({text:'午夜',at:11}))
  write(old.path,'旧稿')
  write(rain.path,'雨')
  run({op:'compose',refs:[task,old],events:'b04'})
  const before=run({op:'heart'})
  assert.ok('rows' in before&&before.rows)
  assert.deepEqual(before.rows.map(r=>r.index),[0,1])
  run({op:'remind',target:'启蒙',text:'新提醒'})
  const res=run({op:'arrange',revision:before.revision,add:[rain]})
  assert.ok('changes' in res&&res.changes)
  assert.deepEqual(res.plan,{refs:[task,rain,old],events:'b04'})
  assert.deepEqual(res.changes.added,[rain])
  assert.deepEqual(res.changes.matters,{included:[],excluded:[]})
  assert.equal(res.revision,heart().view(0).revision)
  assert.notEqual(res.revision,before.revision)
  write(rain.path,'雨停了')
  assert.equal(heart().frame(0).rows.find(r=>r.path===rain.path)?.text,'雨停了')
  const hit=heart().triggers(11*period)!.delivery
  assert.equal(hit.events[0].text,'午夜')
  assert.equal(hit.messages[0].text,'新提醒')
  assert.throws(()=>run({op:'arrange',revision:before.revision,remove:[1]}),/重新查看/)
  assert.deepEqual(heart().view(0).plan,res.plan)
})

test('只有纯新增可以不传版本，同位追加保留已有引用',t=>{
  const {write,run,heart}=setup(t)
  const old={slot:'b01',path:'印象/旧.md'},fresh={slot:'b01',path:'印象/新.md'}
  for(const ref of [old,fresh])write(ref.path,ref.path)
  run({op:'compose',refs:[old],events:'c20'})
  run({op:'arrange',add:[fresh]})
  for(const patch of [{},{add:[]},{remove:[1]},{events:'z99'},{move:[{index:0,slot:'a01'}]},
    {add:[fresh],remove:[0]},{add:[fresh],events:'a02'}]){
    assert.throws(()=>run({op:'arrange',...patch}),/重新查看/)
  }
  assert.deepEqual(heart().view(0).plan,{refs:[old,fresh],events:'c20'})
})

test('移动与放下共用旧索引，目标位置先保留原有引用，移动、新增按各自提交顺序追加',t=>{
  const {write,run,heart}=setup(t)
  const paths=['甲','乙','丙','丁','戊','己'].map(name=>'印象/'+name+'.md')
  paths.forEach(p=>write(p,p))
  const slot='d00'
  const refs=paths.slice(0,4).map((path,i)=>({slot:'a0'+i,path}))
  refs[3].slot=slot
  run({op:'compose',refs})
  const res=run({op:'arrange',revision:heart().view(0).revision,remove:[0],
    move:[{index:2,slot},{index:1,slot}],add:paths.slice(4).map(path=>({path,slot})),events:'z90'})
  assert.ok('changes' in res&&res.changes)
  assert.deepEqual(res.changes.events,{from:'z99',to:'z90'})
  assert.deepEqual(res.changes.moved.map(r=>r.from),['a02','a01'])
  assert.deepEqual(res.changes.removed,[{...refs[0],index:0}])
  assert.deepEqual(heart().view(0).plan,{events:'z90',refs:[3,2,1,4,5].map(i=>({path:paths[i],slot}))})
})

test('重复引用同一事项时仅最后一次放下会失去触发资格，原文件仍在',t=>{
  const {write,run,heart}=setup(t)
  const path='事项/提醒.json',text=JSON.stringify({text:'提醒',at:11})
  write(path,text)
  const edit=(patch:Partial<Extract<HeartInput,{op:'arrange'}>>)=>{
    const result=run({op:'arrange',revision:heart().view(0).revision,...patch})
    assert.ok('changes' in result&&result.changes)
    return result.changes.matters
  }
  assert.deepEqual(edit({add:[{path,slot:'b01'},{path,slot:'b02'}]}),{included:[path],excluded:[]})
  assert.deepEqual(edit({remove:[0]}),{included:[],excluded:[]})
  assert.equal(heart().triggers(11*period)?.delivery.events.length,1)
  assert.deepEqual(edit({remove:[0]}),{included:[],excluded:[path]})
  assert.equal(heart().triggers(11*period),undefined)
  const original=run({op:'document',path})
  assert.ok('text' in original&&original.text===text)
})

test('增量编排拒绝缺少版本、错误索引、冲突及无效文件，整次操作无部分写入',t=>{
  const {write,run,heart,dir,name}=setup(t)
  const ref={slot:'b00',path:'印象/原文.md'}
  write(ref.path,'保持原样')
  run({op:'compose',refs:[ref]})
  const {revision}=heart().view(0)
  const file=join(dir,'灵',name,'思维','启蒙','心中.json'),raw=readFileSync(file,'utf8')
  for(const patch of [{revision:undefined},{remove:[-1]},{remove:[1]},{move:[{index:'0',slot:'b01'}]},
    {remove:[0,0]},{remove:[0],move:[{index:0,slot:'b01'}]},{add:[{slot:'b00',path:'自我.md'}]},
    {remove:[0],add:[{slot:'b01',path:'印象/缺失.md'}]},{events:'z100'},{add:null},{remove:[0],refs:[ref]}]){
    assert.throws(()=>run({op:'arrange',revision,...patch} as HeartInput))
    assert.equal(readFileSync(file,'utf8'),raw)
  }
})

test('定时过期、时段含边界、周期不漂移，错误格式不调度',()=>{
  for(const [rule,expected] of [
    [{at:11},[11]],[{from:11,until:13},[11,12,13]],[{from:11,every:2},[11,13,15]]
  ] as const){
    const m=matter(JSON.stringify({text:'x',...rule}))
    assert.deepEqual([10,11,12,13,14,15].filter(i=>due(m,i)),expected)
  }
  for(const v of [{at:-1},{from:11,until:10},{from:12,every:0},{at:2,extra:0},{at:2.5}])
    assert.throws(()=>matter(JSON.stringify({text:'x',...v})))
})

test('Core 在请求前退出，提醒和时段事项保留，同刻不重复调度',async t=>{
  const {run,enroll,heart,write,schedule,commands,control}=setup(t,'process.exit(1)')
  const path='事项/验收.json'
  write(path,JSON.stringify({from:11,until:12,text:'等待'}))
  run({op:'compose',refs:[{slot:'a00',path}]})
  run({op:'remind',target:'启蒙',text:'保留'})
  enroll()
  schedule(11)
  await until(()=>!control.active())
  schedule(11)
  assert.equal(commands.length,1)
  assert.equal(heart().view(11*period).pending.length,1)
  assert.equal(heart().view(11*period).rows[0]?.path,path)
  schedule(12)
  assert.equal(commands.length,2)
})

test('未接入不消费；同刻事项和提醒合一；时段移出；重启不重复；移出周期即停止',async t=>{
  const {store,run,enroll,heart,write,schedule,commands,control,dir,name}=setup(t,`process.stdout.write('request=1\\n')`)
  const refs=[{at:11},{from:11,until:13},{from:11,every:2}].map((rule,i)=>{
    const path='事项/'+i+'.json'
    write(path,JSON.stringify({...rule,text:'事项'+i}))
    return {path,slot:'m01'}
  })
  run({op:'compose',refs,events:'a00'})
  run({op:'remind',target:'启蒙',text:'一'})
  run({op:'remind',target:'启蒙',text:'二'})
  schedule(10)
  assert.equal(control.active(),undefined)
  enroll()
  schedule(11)
  const id=control.active()!.id
  const d=store.detail(id,id)
  assert.deepEqual(commands[0].slice(-2),['gpt-6-luna','low'])
  assert.equal(d.summary.system,'')
  assert.equal(d.summary.delivery!.events.length,3)
  assert.deepEqual(d.summary.delivery!.messages.map(m=>m.text),['一','二'])
  await until(()=>!control.active())
  assert.equal(heart().frame(11*period,d.summary.delivery).rows[0].slot,'a00')
  assert.equal(heart().view(11*period).rows.length,2)
  assert.ok(readFileSync(join(dir,'灵',name,'事项/1.json'),'utf8').includes('事项1'))
  assert.equal(storage(dir,root).space(name,'启蒙').triggers(11*period),undefined)
  schedule(11);schedule(12)
  assert.equal(commands.length,1)
  schedule(13)
  await until(()=>!control.active())
  assert.equal(commands.length,2)
  run({op:'compose',refs:[]})
  schedule(15)
  assert.equal(commands.length,2)
})

test('组装期间改写同一份事项、追加新提醒，确认旧请求不会误清除新内容',t=>{
  const {write,run,heart}=setup(t)
  const path='事项/当日.json'
  write(path,JSON.stringify({from:11,until:12,text:'旧版'}))
  run({op:'compose',refs:[{path,slot:'a00'}]})
  run({op:'remind',target:'启蒙',text:'第一条'})
  const hit=heart().triggers(11*period)!
  const frame=heart().frame(11*period,hit.delivery,hit.remove)
  assert.deepEqual(frame.rows.map(r=>r.path),['自我.md','新事件/11'])
  write(path,JSON.stringify({from:12,until:13,text:'新版'}))
  run({op:'remind',target:'启蒙',text:'第二条'})
  heart().delivered(hit)
  const next=heart().triggers(12*period)!
  assert.deepEqual(next.delivery.messages.map(m=>m.text),['第二条'])
  assert.deepEqual(next.delivery.events.map(m=>m.text),['新版'])
})

test('暂停后续发从已保存的脑海恢复各刻的新事件，并对原件重新取值',async t=>{
  const {name,store,dir,write,run,enroll,control}=setup(t,`
    const rl=require('node:readline').createInterface({input:process.stdin})
    rl.once('line',line=>{
      const frame=JSON.parse(line)
      const rows=frame.rows
      if(rows[0].path!=='自我.md'||rows[1].text!=='第二版'||rows.length!==4||
          JSON.parse(rows[2].text).tick!==8||JSON.parse(rows[3].text).tick!==9) process.exit(1)
      process.stdout.write('request=3\\n',()=>process.exit(0))
    })
    console.log('heart='+JSON.stringify({thought:'启蒙',round:3}))
  `)
  write('造物/共享.md','第一版')
  run({op:'compose',refs:[{path:'造物/共享.md',slot:'m01'}]})
  enroll()
  const delivery=(tick:number)=>({tick,events:[{path:'事项/工作.json',text:'测试'}],messages:[]})
  const {id}=store.wake(name,'启蒙',delivery(8))
  const folder=join(dir,'行动','唤醒-'+id)
  const parts=[8,9].map((tick,i)=>({
    key:'心中/z99/'+i+'/新事件/'+tick,source:'新事件/'+tick,
    items:[{type:'message',content:[{text:JSON.stringify(delivery(tick))}]}]
  }))
  writeFileSync(join(dir,'灵',name,'思维/启蒙/脑海.json'),JSON.stringify({parts}))
  writeFileSync(join(folder,'请求-02.json'),'{"thought":"启蒙","input":[]}')
  writeFileSync(join(folder,'回执-02.json'),'{"items":[]}')
  store.finish(id,'paused',undefined,false,{after:2,thought:'启蒙',reason:'budget'})
  assert.deepEqual(store.impressions(name).pending,[])
  write('造物/共享.md','第二版')
  control.act({op:'resume',id,after:2,steps:1})
  await until(()=>!control.active())
  assert.equal(store.detail(id).summary.status,'done')
  assert.deepEqual(store.impressions(name).pending,[{id,tick:11}])
})

test('分支后连续暂停，续发继承时序，下一刻按顺序接收新提醒和排队输入',async t=>{
  const child=randomUUID()
  const {dir,name,store,run,enroll,control,heart,schedule}=setup(t,`
    const rl=require('node:readline').createInterface({input:process.stdin})
    const round=Number(process.argv[2]),child='${child}'
    rl.once('line',line=>{
      const frame=JSON.parse(line)
      if(frame.error||frame.tick!==9+round)process.exit(1)
      const done=()=>{
        console.log('request='+round)
        if(round<3)console.log('paused='+JSON.stringify({after:round,thought:child,reason:'budget'}))
        process.stdout.write('',()=>process.exit(0))
      }
      if(round===1)return done()
      if(!frame.rows.some(r=>r.path==='新事件/'+frame.tick&&JSON.parse(r.text).messages[0].text==='提醒'+round))process.exit(1)
      rl.once('line',line=>{
        const batch=JSON.parse(line)
        if(batch.round!==round||batch.value.map(m=>m.text).join()!=='暂停'+round+',等刻'+round)process.exit(1)
        done()
      })
      console.log('boundary='+JSON.stringify({round,closing:false}))
    })
    console.log('heart='+JSON.stringify({thought:round===1?'启蒙':child,round}))
  `)
  enroll()
  const id=control.act({op:'run',mode:'first',name,model:'gpt-6-luna',effort:'low',steps:1,origin:store.profile(name).origin})
  const folder=join(dir,'行动','启蒙-'+id),branch=join(dir,'灵',name,'思维',child)
  mkdirSync(branch)
  writeFileSync(join(branch,'心中.json'),'{"pending":[]}')
  writeFileSync(join(branch,'脑海.json'),'{"parts":[]}')
  writeFileSync(join(folder,'请求-01.json'),'{"thought":"启蒙","input":[]}')
  writeFileSync(join(folder,'回执-01.json'),'{"items":[]}')
  await until(()=>!control.active())
  assert.equal(store.detail(id).summary.status,'paused')
  assert.equal(heart(child).enrolled,true)
  assert.equal(heart(child).last,undefined)
  for(const round of [2,3]){
    run({op:'remind',target:child,text:'提醒'+round})
    control.act({op:'interact',id,entry:{kind:'input',text:'暂停'+round}})
    control.act({op:'resume',id,after:round-1,steps:1})
    const tick=9+round
    await until(()=>control.active()?.waitingTick===tick)
    control.act({op:'interact',id,entry:{kind:'input',text:'等刻'+round}})
    schedule(tick)
    writeFileSync(join(folder,'请求-0'+round+'.json'),JSON.stringify({thought:child,input:[]}))
    writeFileSync(join(folder,'回执-0'+round+'.json'),'{"items":[]}')
    await until(()=>!control.active())
    assert.equal(store.detail(id).summary.status,round===2?'paused':'done')
    assert.equal(heart(child).last,tick)
    assert.equal(heart(child).view(tick*period).pending.length,0)
  }
})

test('同灵不同思维并行，跨刻推理错过定时任务，后续推理等下一可用刻度',async t=>{
  const {dir,name,run,enroll,write,schedule,commands,control,heart}=setup(t,`
    const rl=require('node:readline').createInterface({input:process.stdin})
    const start=n=>console.log('heart='+JSON.stringify({round:n,thought:process.argv[1]}))
    let i=0
    rl.on('line',line=>{
      const frame=JSON.parse(line)
      if(frame.error)process.exit(1)
      const paths=frame.rows.map(r=>r.path)
      if(!paths.includes('自我.md')||paths.includes('原点.md')!==(i===0&&process.argv[1]==='启蒙'))process.exit(1)
      console.log('request='+(++i))
      if(i===1&&process.argv[1]==='启蒙')setTimeout(()=>start(2),450)
      else process.exit()
    })
    start(1)
  `)
  const other=randomUUID()
  mkdirSync(join(dir,'灵',name,'思维',other))
  const refs=[{at:11},{at:12},{from:12,until:13}].map((r,i)=>{
    const path='事项/'+i+'.json'
    write(path,JSON.stringify({...r,text:'事项'+i}))
    return {slot:'a00',path}
  })
  run({op:'compose',refs})
  enroll()
  schedule(11)
  await until(()=>control.active()?.round===1)
  schedule(12)
  await until(()=>control.active()?.waitingTick===13)
  assert.equal(commands.length,1)
  assert.equal(heart().view(12*period).blocked,12)
  run({op:'compose',refs:[refs[2]]},other);enroll(true,other)
  schedule(13)
  assert.equal(control.running().length,2)
  await until(()=>control.running().length===0)
  assert.equal(heart().view(13*period).rows.length,2)
  assert.equal(heart(other).view(13*period).rows.length,0)
})
