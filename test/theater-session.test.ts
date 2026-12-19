import test from 'node:test'
import assert from 'node:assert/strict'
import {cpSync,mkdirSync,mkdtempDisposableSync,readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {randomUUIDv7 as uuid} from 'node:crypto'
import {root,runtime} from '../server/entry.ts'
import {storage,presets,type Store} from '../server/store.ts'
import {branchRoot,createShow,post} from '../server/theater/ensemble.ts'
import {allowed,select,settings,type Preferences} from '../server/theater/config.ts'
import {session} from '../server/theater/session.ts'
import {theater} from '../server/theater/index.ts'

const script={title:'运行测试',scene:'',system:'',seconds:5,retries:0,skipIdle:true,model:presets[0]}
function fixture(t:test.TestContext){
  mkdirSync(runtime,{recursive:true})
  const temp=mkdtempDisposableSync(join(runtime,'stage-'))
  t.after(()=>temp.remove())
  const base=storage(temp.path,root)
  const dir=join(temp.path,'剧场'),id=uuid()
  const state=createShow(dir,id,{...script,id:uuid()},[{name:'光',fields:{}},{name:'光',fields:{}}],base,1)
  const stores=new Map<string,Store>()
  for(const c of state.cast)stores.set(c.id,storage(branchRoot(dir,c.id),root,undefined,true))
  return {base,dir,id,state,stores}
}

test('模型按下次行动、事件、思维、灵与剧场的顺序选择，非法组合不改变配置',()=>{
  const p:Preferences={thoughts:{},disturb:{}}
  const [a,b,c]=presets
  for(const [scope,m] of [['default',b],['thought',c],['mail',b],['next',a]] as const)
    settings(p,'目标',{scope,...m},a)
  assert.equal(select(p,'目标',a,c),a)
  assert.equal(select(p,'目标',a,c),b)
  assert.equal(select(p,'目标',a),c)
  assert.equal(select(p,'其他',a),b)
  const copy=structuredClone(p)
  assert.throws(()=>settings(p,'目标',{model:'不可用',retries:0,disturb:'interrupt'},a))
  assert.deepEqual(p,copy)
  assert.equal(select({...p,mail:undefined},'新分支',b,c),c)
  assert.equal(select({...p,mail:undefined,inherit:false},'新分支',a,c),b)
  assert.equal(allowed('interrupt'),'append')
  assert.equal(allowed('append','wait'),'wait')
  assert.equal(allowed('wait','interrupt'),'wait')
})

test('同名分支定向投递，公开信含自己，重复调用幂等，后台私信不进入公开记录',async t=>{
  const {dir,id,state,stores}=fixture(t)
  const [a,b]=state.cast
  const letter={to:b.address,summary:'私密摘要',body:'私密原文'},source={run:uuid(),call:'1'}
  const send=()=>post(dir,state,a,letter,source,1,stores)
  const first=send()
  assert.equal(send().id,first.id)
  assert.equal(readFileSync(first.link,'utf8'),letter.body)
  assert.deepEqual(first.recipients,[{actor:b.id,thought:'启蒙'}])
  const pub=post(dir,state,b,{to:'公开',summary:'公开摘要',body:'公开原文'},{web:true},2,stores)
  assert.deepEqual(pub.recipients.map(r=>r.actor),[a.id,b.id])
  state.opened=true;state.phase='paused';state.script.endTick=1
  const stage=session(dir,state,root,'',()=>{throw Error('不得调用')})
  try{
    stage.command({op:'theater',do:'step',id})
    const events=stage.inspect().events.filter(e=>e.public)
    assert.match(JSON.stringify(events),/公开原文/)
    assert.doesNotMatch(JSON.stringify(events),/私密/)
    assert.equal(stage.inspect().runs.length,0)
  }finally{await stage.close()}
})

test('异目录恢复后，待投递的公开信只读副本，并为本次投递提供新地址',async t=>{
  const {dir,id,state,stores}=fixture(t)
  const letter=post(dir,state,state.cast[0],{to:'公开',summary:'摘要',body:'备份内容'},{web:true},1,stores)
  state.opened=true;state.phase='paused'
  const moved=dir+'副本'
  cpSync(dir,moved,{recursive:true})
  writeFileSync(letter.link,'备份后原库的变更')
  // Neither recipient has a completed parent. The failure notice retains the delivered address.
  const stage=session(moved,state,root,'',()=>{throw Error('不得调用')})
  try{
    stage.command({op:'theater',do:'step',id})
    assert.equal(state.events.find(e=>e.kind==='letter')?.text,'备份内容')
    assert.equal(state.notices.length,2)
    for(const notice of state.notices){
      const event=JSON.parse(JSON.parse(notice.text).原事件)
      assert.equal(event.地址,join(moved,'往来','信件',letter.id,'正文.md'))
      assert.equal(letter.deliveryLink,event.地址)
    }
    assert.equal(readFileSync(letter.link,'utf8'),'备份后原库的变更')
  }finally{await stage.close()}
})

test('没有未来唤醒时自然落幕优先于最晚时点，装饰性时钟不占用时点',async t=>{
  const {dir,id,state}=fixture(t)
  state.opened=true;state.phase='paused';state.script.endTick=1000
  const stage=session(dir,state,root,'',()=>{throw Error('不应调用')})
  try{
    stage.command({op:'theater',do:'tool',id,actor:state.cast[0].id,args:{op:'prop',text:JSON.stringify({name:'钟',rules:[{at:1,every:2,text:'叮'}]})}})
    stage.command({op:'theater',do:'resume',id})
    const view=stage.inspect()
    assert.equal(view.phase,'ended')
    assert.equal(view.tick,0)
    assert.match(view.reason!,/集体沉默/)
  }finally{await stage.close()}
})

test('网页工具与准备场次不发请求，拒绝越界、错误地址与非法版本，资料可重启后读取',async t=>{
  const {base}=fixture(t)
  const control=theater(base,'',()=>{throw Error('准备不能启动模型')})
  const scriptId=control.act({op:'theater',do:'save',script})
  const prepare={op:'theater',do:'prepare',script:scriptId,seats:[{name:'甲',fields:{}}]} as const
  const id=control.act({...prepare,seats:[...prepare.seats]})
  const show=control.view(id).show!
  const actor=show.cast[0].id
  const tool=(args:Record<string,unknown>)=>JSON.parse(control.act({op:'theater',do:'tool',actor,args,id}))
  assert.equal(tool({op:'observe'}).tick,0)
  tool({op:'settings',scope:'default',...presets[1]})
  assert.throws(()=>tool({op:'settings',retries:-1}))
  assert.deepEqual(tool({op:'observe'}).settings.base,presets[1])
  tool({op:'plan',at:5,text:'五'})
  assert.equal(control.view(id).show?.queued,1)
  assert.throws(()=>control.act({...prepare,seats:[{name:'甲',version:'../'}]}))
  assert.throws(()=>control.view('../'))
  assert.throws(()=>control.detail(id,uuid()))
  assert.deepEqual(base.names(),[])
  await control.close()
  const other=theater(base,'')
  assert.equal(other.view(id).show?.phase,'ready')
  assert.equal(other.view(id).show?.runs.length,0)
  await other.close()
})
