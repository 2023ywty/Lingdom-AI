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
  const name='白纸',thought='初念'
  const clock={tick:10}
  const commands:string[][]=[]
  const control=actions(store,dir,(_,args)=>{
    commands.push(args)
    return spawn(process.execPath,['-e',worker,store.detail(args[1],args[1]).summary.thought],{windowsHide:true,stdio:['pipe','pipe','pipe']})
  },()=>clock.tick*period+50)
  t.after(async()=>{await control.close();rmSync(dir,{force:true,recursive:true})})
  control.act({op:'create',name,fields:{}})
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

test('文件按位置及同位放入顺序读取，共享原件，修改不改变旧心思',t=>{
  const {dir,name,write,run,heart}=setup(t)
  const other=randomUUID()
  mkdirSync(join(dir,'灵',name,'思维',other))
  write('印象/甲.md','初稿')
  write('记忆/乙.md','二')
  const refs=[{slot:'z99',path:'记忆/乙.md'},{slot:'a00',path:'印象/甲.md'},{slot:'a00',path:'自我.md'}]
  for(const title of ['初念',other])run({op:'compose',refs},title)
  const before=heart().frame(0)
  assert.deepEqual(before.rows.map(r=>r.path),['印象/甲.md','自我.md','记忆/乙.md'])
  run({op:'document',path:'印象/甲.md',text:'新稿'},other)
  assert.equal(before.rows[0].text,'初稿')
  assert.equal(heart().frame(0).rows[0].text,'新稿')
  assert.equal(heart(other).frame(0).rows[0].text,'新稿')
  assert.equal(heart().view(0).plan?.events,'z99')
  assert.throws(()=>run({op:'compose',refs:[{slot:'a100',path:'自我.md'}]}))
  assert.throws(()=>write('印象/../../原点.md','覆盖'))
  assert.throws(()=>write('事项/错误.json','{"at":0}'))
  assert.throws(()=>run({op:'compose',refs:[],revision:'过期'}))
  assert.equal(heart().view(0).rows.length,3)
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
  run({op:'remind',target:'初念',text:'保留'})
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
  run({op:'remind',target:'初念',text:'一'})
  run({op:'remind',target:'初念',text:'二'})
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
  assert.equal(storage(dir,root).space(name,'初念').triggers(11*period),undefined)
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
  run({op:'remind',target:'初念',text:'第一条'})
  const hit=heart().triggers(11*period)!
  const frame=heart().frame(11*period,hit.delivery,hit.remove)
  assert.deepEqual(frame.rows.map(r=>r.path),['新事件/11'])
  write(path,JSON.stringify({from:12,until:13,text:'新版'}))
  run({op:'remind',target:'初念',text:'第二条'})
  heart().delivered(hit)
  const next=heart().triggers(12*period)!
  assert.deepEqual(next.delivery.messages.map(m=>m.text),['第二条'])
  assert.deepEqual(next.delivery.events.map(m=>m.text),['新版'])
})

test('暂停后续发从已保存的心思恢复各刻的新事件，并对原件重新取值',async t=>{
  const {name,store,dir,write,run,enroll,control}=setup(t,`
    const rl=require('node:readline').createInterface({input:process.stdin})
    rl.once('line',line=>{
      const frame=JSON.parse(line)
      const rows=frame.rows
      if(rows[0].text!=='第二版'||rows.length!==3||
          JSON.parse(rows[1].text).tick!==8||JSON.parse(rows[2].text).tick!==9) process.exit(1)
      process.stdout.write('request=3\\n',()=>process.exit(0))
    })
    console.log('heart='+JSON.stringify({thought:'初念',round:3}))
  `)
  write('记忆/共享.md','第一版')
  run({op:'compose',refs:[{path:'记忆/共享.md',slot:'m01'}]})
  enroll()
  const delivery=(tick:number)=>({tick,events:[{path:'事项/工作.json',text:'测试'}],messages:[]})
  const {id}=store.wake(name,'初念',delivery(8))
  const folder=join(dir,'行动','唤醒-'+id)
  const parts=[8,9].map((tick,i)=>({
    key:'心中/z99/'+i+'/新事件/'+tick,source:'新事件/'+tick,
    items:[{type:'message',content:[{text:JSON.stringify(delivery(tick))}]}]
  }))
  writeFileSync(join(dir,'灵',name,'思维/初念/心思.json'),JSON.stringify({parts}))
  writeFileSync(join(folder,'请求-02.json'),'{"thought":"初念","input":[]}')
  writeFileSync(join(folder,'回执-02.json'),'{"items":[]}')
  store.finish(id,'paused',undefined,false,{after:2,thought:'初念',reason:'budget'})
  write('记忆/共享.md','第二版')
  control.act({op:'resume',id,after:2,steps:1})
  await until(()=>!control.active())
  assert.equal(store.detail(id).summary.status,'done')
})

test('同灵不同思维并行，跨刻推理错过定时任务，后续推理等下一可用刻度',async t=>{
  const {dir,name,run,enroll,write,schedule,commands,control,heart}=setup(t,`
    const rl=require('node:readline').createInterface({input:process.stdin})
    const start=n=>console.log('heart='+JSON.stringify({round:n,thought:process.argv[1]}))
    let i=0
    rl.on('line',line=>{
      if(JSON.parse(line).error)process.exit(1)
      console.log('request='+(++i))
      if(i===1&&process.argv[1]==='初念')setTimeout(()=>start(2),450)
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
