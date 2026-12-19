import test from 'node:test'
import assert from 'node:assert/strict'
import {advance,define,nextChange,nextWake,type Prop} from '../server/theater/props.ts'

function scene(){
  const props:Prop[]=[]
  const add=(doc:unknown,tick=0,owner='甲')=>define(props,owner,JSON.stringify(doc),['甲','乙'],tick)
  return {props,add}
}

test('public events, starting states and timed rules fire once across repeated ticks and serialization',()=>{
  const {props,add}=scene()
  add({name:'钟',state:'停',rules:[
    {event:'上弦',set:'走'},
    {state:'走',text:'钟启动'},
    {at:3,every:4,if:'走',text:'钟响',wake:'乙'}
  ]})
  assert.equal(nextWake(props,0),undefined)
  assert.equal(nextWake(props,0,['甲给钟上弦']),1)
  assert.deepEqual(advance(props,1,['甲给钟上弦','再次上弦']),[{text:'钟 → 走'}])
  assert.deepEqual(advance(props,1,['上弦']),[])
  const copy=JSON.parse(JSON.stringify(props))
  assert.deepEqual(advance(copy,2,[]),[{text:'钟启动'}])
  assert.equal(nextWake(copy,2),3)
  assert.deepEqual(advance(copy,3,[]),[{text:'钟响',wake:'乙'}])
  assert.equal(nextWake(copy,3),7)
  assert.deepEqual(advance(copy,7,[]),[{text:'钟响',wake:'乙'}])
})

test('idle jump cannot skip a necessary state transition or indirect public signal',()=>{
  const {props,add}=scene()
  add({name:'灯',state:'暗',rules:[{at:8,set:'亮'},{state:'亮',text:'灯闪烁'}]})
  add({name:'铃',rules:[{event:'闪烁',text:'门铃',wake:'甲'}]})
  assert.equal(nextWake(props,0),8)
  assert.deepEqual(advance(props,8,[]),[{text:'灯 → 亮'}])
  assert.equal(nextWake(props,8),9)
  const signals=advance(props,9,[]).map(e=>e.text)
  assert.equal(nextWake(props,9,signals),10)
  assert.deepEqual(advance(props,10,signals),[{text:'门铃',wake:'甲'}])
  assert.equal(nextWake(props,10),undefined)
})

test('decorative loops, stale timers, circular waits and unchanged state do not prevent silence',()=>{
  const {props,add}=scene()
  add({name:'钟',state:'亮',rules:[
    {at:1,every:1,text:'滴答'},
    {at:1,every:2,set:'亮'},
    {state:'亮',text:'开灯',wake:'乙'},
    {event:'红',text:'蓝'},{event:'蓝',text:'红',wake:'甲'},
    {at:1,text:'开始',wake:'甲'}
  ]})
  assert.equal(nextWake(props,0),1)
  advance(props,1,[])
  assert.equal(nextWake(props,1),undefined)
  assert.equal(nextWake(props,1,['红']),2)
  assert.deepEqual(advance(props,2,[]),[{text:'滴答'}])
  assert.equal(nextWake(props,2),undefined)
})

test('silent clocks cannot wake a disabled listener or skip a scheduled stop',()=>{
  const {props,add}=scene()
  add({name:'钟',rules:[{at:1,every:1,text:'钟响'}]})
  add({name:'门',state:'关',rules:[{event:'钟响',if:'开',wake:'乙'},{event:'钥匙',set:'开'}]})
  assert.equal(nextWake(props,0),undefined)
  assert.equal(nextWake(props,0,['钥匙']),1)
  add({name:'钟',state:'开',rules:[{at:4,set:'停'},{at:7,every:2,if:'开',wake:'甲'}]})
  assert.equal(nextChange(props,0),4)
  assert.equal(nextWake(props,0),undefined)
  advance(props,4,[])
  assert.equal(nextWake(props,4),undefined)
})

test('an implicit transition back to the initial state can wake a listener',()=>{
  const {props,add}=scene()
  add({name:'门',state:'关',rules:[{at:1,set:'开'},{at:2,set:'关'},{event:'→ 关',wake:'甲'}]})
  const before=structuredClone(props)
  assert.equal(nextWake(props,0),1)
  assert.deepEqual(props,before)
  advance(props,1,[])
  const signals=advance(props,2,[]).map(e=>e.text)
  assert.equal(nextWake(props,2,signals),3)
  assert.equal(advance(props,3,signals)[0].wake,'甲')
})

test('only the final set publishes a state change, explicit messages still fire in order',()=>{
  const {props,add}=scene()
  add({name:'门',state:'关',rules:[
    {at:1,every:1,set:'开'},{at:1,every:1,set:'开',text:'尝试'},{at:1,every:1,set:'关'},
    {event:'→ 开',wake:'乙'}
  ]})
  assert.equal(nextWake(props,0),undefined)
  assert.deepEqual(advance(props,1,[]),[{text:'尝试'}])
  assert.equal(props[0].state,'关')
  assert.equal(props[0].entered,false)
})

test('an out-of-phase clock cannot wake anyone, a later one-shot can break the cycle',()=>{
  const {props,add}=scene()
  const alternation=[{at:1,every:2,set:'开'},{at:2,every:2,set:'关'},{at:1,every:2,if:'开',wake:'甲'}]
  for(const every of [7,11,13,17]){
    add({name:'灯'+every,rules:[{at:1,every,set:'亮'},{at:2,every,set:'灭'}]})
  }
  add({name:'门',state:'关',rules:alternation})
  assert.equal(nextWake(props,0),undefined)
  add({name:'门',state:'关',rules:[...alternation,{at:1_000_000_000,set:'开'}]})
  assert.equal(nextWake(props,0),1)
  add({name:'门',state:'关',rules:[...alternation,{at:1_000_000_001,set:'开'}]})
  assert.equal(nextWake(props,0),undefined)
  const swing=alternation.slice(0,2)
  add({name:'门',state:'关',rules:[...swing,{at:1,every:100_000,if:'开',wake:'甲'}]})
  assert.equal(nextWake(props,0),undefined)
  add({name:'门',state:'关',rules:[...swing,{at:1,every:100_001,if:'开',wake:'甲'}]})
  assert.equal(nextWake(props,0),1)
})

test('idle jumps retain earlier changes even when the wake is external',()=>{
  const {props,add}=scene()
  add({name:'灯',state:'灭',rules:[{at:3,set:'亮'},{state:'亮',text:'灯亮'}]})
  assert.equal(nextWake(props,0),undefined)
  assert.equal(nextChange(props,0),3)
  advance(props,3,[])
  assert.equal(nextChange(props,3),4)
  assert.deepEqual(advance(props,4,[]),[{text:'灯亮'}])
  assert.equal(nextChange(props,4),undefined)
})

test('re-entering a state after a change keeps its wake reachable',()=>{
  const {props,add}=scene()
  add({name:'灯',state:'亮',rules:[{at:3,set:'灭'},{at:5,set:'亮'},{state:'亮',wake:'乙'}]})
  advance(props,1,[])
  assert.equal(nextWake(props,1),3)
  advance(props,3,[])
  assert.equal(nextWake(props,3),5)
  advance(props,5,[])
  assert.equal(nextWake(props,5),6)
  assert.equal(advance(props,6,[])[0].wake,'乙')
  assert.equal(nextWake(props,6),undefined)
})

test('invalid definitions and edits are atomic and cannot run host code or target a foreign spirit',()=>{
  const {props,add}=scene()
  const clock=(rule:unknown)=>({name:'钟',state:'开始',rules:[rule]})
  add(clock({at:3,text:'旧'}))
  const before=structuredClone(props)
  for(const rule of [
    {at:0,text:'过时'}, {at:1,every:0,text:'时间'}, {at:3,event:'重复',set:'停'},
    {state:'开',if:'关',text:'矛盾'}, {wake:'甲'}, {event:'关'}, {state:'开',wake:'其他'},
    {at:1,script:'console.log(1)',text:'脚本'}, null
  ])assert.throws(()=>add(clock(rule)))
  assert.throws(()=>add(clock({at:2,text:'改'}),1,'乙'))
  assert.deepEqual(props,before)
  add(clock({at:2,text:'已修改'}),1)
  assert.equal(props.length,1)
  assert.deepEqual(advance(props,2,[]),[{text:'已修改'}])
  assert.deepEqual(advance(props,3,[]),[])
})
