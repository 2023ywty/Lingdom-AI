import assert from 'node:assert/strict'
import {mkdirSync,mkdtempDisposableSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import test from 'node:test'
import {root,runtime} from '../server/entry.ts'
import {storage} from '../server/store.ts'
import {branchRoot} from '../server/theater/ensemble.ts'
import {theater} from '../server/theater/index.ts'
import {people} from '../server/theater/office-data.ts'
import {office,officeAct,officeView,officeClock,officeNext,officeTick,type Office} from '../server/theater/office.ts'

function fixture(){
  const o=office()
  o.seats=[11,12,2,5]
  o.positions=o.seats.slice()
  const act=(i:number,动作:string,目标?:string|number,tick=0)=>
    officeAct(o,i,tick,JSON.stringify({动作,目标}),(seat,path)=>[seat,path].join('/'))
  const view=(i:number)=>JSON.stringify(officeView(o,i,0))
  return {o,act,view}
}

test('首场准备和重载均不推理，四人的自我、开场经历和落点保存在场次分支',async t=>{
  mkdirSync(runtime,{recursive:true})
  const temp=mkdtempDisposableSync(join(runtime,'office-'))
  t.after(()=>temp.remove())
  const base=storage(temp.path,root)
  const load=()=>theater(base,'',()=>assert.fail('不应启动模型'))
  const stage=load()
  const id=stage.act({op:'theater',do:'office'})
  const show=stage.view(id).show!
  await stage.close()
  assert.equal(show.phase,'ready')
  assert.deepEqual(show.cast.map(c=>c.address),['甲','乙','丙','丁'])
  assert.deepEqual(show.office!.positions,show.office!.seats)
  assert.equal(new Set(show.office!.seats).size,4)
  const dir=join(temp.path,'小剧场','场次',id)
  for(const [i,c] of show.cast.entries()){
    const path=join(branchRoot(dir,c.id),'灵',c.name,'自我.md')
    assert.equal(c.name,people[i].name)
    assert.equal(c.entry,people[i].entry)
    assert.equal(readFileSync(path,'utf8'),people[i].self)
  }
  const restored=load()
  try{
    const next=restored.view(id)
    assert.deepEqual(next.people,[])
    assert.deepEqual(next.show!.runs,[])
    assert.deepEqual(next.show!.office,show.office)
    assert.deepEqual(next.show!.cast.map(c=>c.id),show.cast.map(c=>c.id))
    const act=(动作:string,目标?:number|string)=>restored.act({op:'theater',do:'tool',id,actor:show.cast[2].id,
      args:{op:'act',text:JSON.stringify({动作,目标})}})
    act('移动',1)
    assert.match(act('读取'),/工作记录.md/)
    assert.match(act('读取','工作记录.md'),/模型接入/)
    act('移动','门厅')
  }finally{await restored.close()}
  const replay=load()
  const final=replay.view(id).show!
  await replay.close()
  assert.deepEqual(final.office!.seats,show.office!.seats)
  assert.equal(final.office!.positions[2],'门厅')
  assert.deepEqual(final.events.filter(e=>e.kind==='act').map(e=>e.positions![2]),[1,'门厅'])
  assert.doesNotMatch(JSON.stringify(final.events),/工作记录|模型接入/)
})

test('办公室落点不重合，位置可独立变化，观测基于身份和距离',()=>{
  for(let k=0;k<40;k++){
    const o=office()
    assert.equal(new Set(o.seats).size,4)
    assert.ok(o.seats.every(p=>p>=1&&p<=12))
    assert.deepEqual(o.positions,o.seats)
    assert.notEqual(o.positions,o.seats)
  }
  const {o,act,view}=fixture()
  assert.match(view(0),/眼熟/)
  assert.doesNotMatch(view(0),/灰姑娘|辛德瑞拉|灯神|阿拉丁|你的设计/)
  assert.match(view(1),/你的设计/)
  assert.match(view(2),/灰姑娘/)
  for(let i=0;i<3;i++)assert.doesNotMatch(view(i),/阿拉丁|神灯|别墅/)
  assert.match(view(3),/白雪公主/)
  assert.match(view(3),/匹诺曹/)
  assert.doesNotMatch(view(3),/灰姑娘/)
  act(1,'飞行',10)
  assert.match(view(3),/灰姑娘/)
  act(1,'移动','会议室')
  assert.doesNotMatch(view(1),/你的设计/)
  assert.equal(o.seats[1],12)
  act(0,'移动','十六楼走廊')
  assert.doesNotMatch(view(0),/机器人|匹诺曹/)
  act(0,'移动','05号工位')
  assert.match(view(0),/双足轮足机器人/)
})

test('午夜只触发一次，提前解除或到达白雪预期均不唤醒，六点后可自行化形',()=>{
  const {o,act}=fixture()
  assert.deepEqual([0,19,20,30,380].map(officeClock),['23:40','23:59','00:00','00:10','06:00'])
  assert.equal(officeNext(o,0),20)
  assert.deepEqual(officeTick(o,19).wake,[])
  assert.deepEqual(officeTick(o,20).wake,[1])
  assert.ok(o.mouse)
  const restored:Office=JSON.parse(JSON.stringify(o))
  for(const t of [20,30,380])assert.deepEqual(officeTick(restored,t),{wake:[]})
  assert.equal(officeNext(restored,380),undefined)
  assert.throws(()=>act(1,'化形','人',379))
  act(1,'化形','人',380)
  assert.equal(officeNext(o,380),1460)
  const prior=fixture()
  prior.act(1,'化形','鼠')
  assert.equal(officeNext(prior.o,19),undefined)
  assert.deepEqual(officeTick(prior.o,20).wake,[])
})

test('关机设备只有丙可以读取，读取只发生在实际所在的工位，不广播文件',()=>{
  const {act,o}=fixture()
  assert.throws(()=>act(0,'读取'))
  assert.deepEqual(act(2,'读取'),{result:'2/'})
  act(2,'移动','05')
  assert.deepEqual(act(2,'读取','设计记录/文档.md#2'),{result:'5/设计记录/文档.md#2'})
  assert.ok(!o.power.some(Boolean))
  act(0,'移动',5)
  assert.throws(()=>act(0,'读取'))
  act(0,'开机')
  assert.deepEqual(act(0,'读取'),{result:'5/'})
  act(2,'关机')
  assert.throws(()=>act(0,'读取'))
  assert.throws(()=>act(0,'移动',13))
  assert.equal(o.positions[0],5)
})

test('动作只留给当时可感知的旁观者，后来走近也不会看到旧事件',()=>{
  const {act,view}=fixture()
  act(1,'做','抬起右手')
  assert.match(view(0),/抬起右手/)
  assert.doesNotMatch(view(3),/抬起右手/)
  act(3,'驾驶',12)
  act(0,'幻术','看见海')
  act(1,'做','整理短发')
  act(0,'幻术')
  assert.doesNotMatch(view(0),/整理短发/)
  assert.match(view(3),/整理短发/)
  assert.doesNotMatch(view(3),/抬起右手|看见海/)
  assert.throws(()=>act(3,'读取'))
  act(2,'读取','私有资料')
  for(const who of [0,1,3])assert.doesNotMatch(view(who),/私有资料/)
})

test('甲的幻术只改主观感知，丙的说谎与承认独立记录',()=>{
  const {act,view,o}=fixture()
  const first=view(0),second=view(1)
  assert.equal(act(0,'幻术','池塘').public,undefined)
  assert.match(view(0),/池塘/)
  assert.doesNotMatch(view(0),/眼熟/)
  assert.equal(view(1),second)
  assert.equal(act(0,'亲吻').result,'没有发生变化')
  act(0,'幻术')
  assert.equal(view(0),first)
  assert.throws(()=>act(2,'幻术','池塘'))
  act(2,'做','摸摸鼻子')
  assert.equal(o.nose,0)
  act(2,'说谎')
  act(2,'说谎')
  assert.match(view(0),/2 厘米/)
  act(2,'承认')
  assert.equal(o.nose,0)
})

test('灯随机器人，身体或魔法均有十米边界，物品归属与进食限制保持一致',()=>{
  const {o,act,view}=fixture()
  act(3,'出灯')
  assert.match(view(2),/戴墨镜/)
  assert.throws(()=>act(3,'传送',12))
  act(3,'传送',10)
  assert.equal(o.body,10)
  assert.match(act(3,'移动',12).public!,/拉回/)
  assert.equal(o.body,5)
  assert.throws(()=>act(3,'隔空取物','收音机'))
  act(3,'隔空取物','索引卡')
  assert.throws(()=>act(2,'拿起','索引卡'))
  act(3,'放下','索引卡')
  act(2,'移动',5)
  act(2,'拿起','索引卡')
  act(3,'驾驶',12)
  assert.equal(o.body,12)
  act(3,'回灯')
  assert.equal(o.body,undefined)
  act(1,'移动','茶水间')
  assert.throws(()=>act(1,'吃','小番茄'))
  assert.throws(()=>act(1,'时间','11倍'))
  act(1,'时间',10)
  assert.equal(o.speed,10)
  act(1,'化形','鼠')
  act(1,'吃','小番茄')
  assert.throws(()=>act(1,'吃','小番茄'))
})
