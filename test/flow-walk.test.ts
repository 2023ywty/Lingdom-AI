import test from 'node:test'
import assert from 'node:assert/strict'
import {advance,back,start} from '../web/agent/flow/walk.ts'
import {block,type Graph} from '../web/agent/flow/types.ts'

function thought(name:string){
  const n=block('think',name,0,0)
  n.spec.model='Luna';n.spec.effort='low';n.sample='初稿'
  return n
}

test('推演选唯一起点或唯一无入边节点，孤立思考也可结算和回退',()=>{
  const a=thought('甲'),s=block('start','起点',0,0)
  const g:Graph={nodes:[],edges:[]}
  assert.throws(()=>start(g),/请先添加节点/)
  g.nodes.push(a)
  const first=start(g),last=advance(g,first)
  assert.equal(last.current,a.id)
  assert.ok(last.done)
  assert.deepEqual(last.trail,[a.id])
  assert.deepEqual(back(last),first)
  assert.deepEqual(advance(g,last),last)
  g.nodes.push(thought('乙'))
  assert.throws(()=>start(g),/唯一/)
  g.nodes.push(s)
  assert.equal(start(g).current,s.id)
  g.nodes.push(block('start','另一个起点',1,1))
  assert.throws(()=>start(g),/唯一/)
})

test('分岔必须手动选择，循环只前进一步，退回清掉对应的样本',()=>{
  const s=block('start','起点',0,0),a=thought('甲'),choice=block('check','判断',0,0),end=block('end','结束',0,0)
  const g:Graph={nodes:[a,s,choice,end],edges:[[s.id,a.id],[a.id,choice.id],[choice.id,a.id],[choice.id,end.id]]}
  let at=advance(g,advance(g,start(g)))
  assert.deepEqual(at.trail,[s.id,a.id])
  assert.equal(at.history.length,1)
  assert.throws(()=>advance(g,at),/请选择/)
  assert.throws(()=>advance(g,at,s.id),/执行连线/)
  a.sample='再来一遍'
  const repeat=advance(g,advance(g,at,a.id))
  assert.deepEqual(repeat.history.map(r=>r.sample),['初稿','再来一遍'])
  assert.deepEqual(back(back(repeat)),at)
  at=advance(g,repeat,end.id)
  const done=advance(g,at)
  assert.ok(done.done)
  assert.deepEqual(back(done),at)
})

test('按实际推演记录提取参数，未完成来源、无效材料和不完整模拟返回都不能通过',()=>{
  const a=thought('甲'),b=thought('乙')
  const g:Graph={nodes:[a,b],edges:[[a.id,b.id]]}
  const field={from:a.id,path:'附加信息.强度',label:'甲'}
  b.spec.effort=field
  const first=start(g)
  assert.throws(()=>advance(g,{...first,current:b.id}),/还没有完成/)
  a.spec.model=''
  assert.throws(()=>advance(g,first),/模型/)
  a.spec.model='Luna'
  a.spec.schema='{"type":"object","properties":{"强度":{"type":"string"}},"required":["强度"],"additionalProperties":false}'
  assert.throws(()=>advance(g,first),/模拟返回/)
  a.sample='{"正文":"初稿","附加信息":{"强度":"high"}}'
  const next=advance(g,first)
  a.sample='{"正文":"改稿","附加信息":null}'
  b.spec.parts=[{role:'raw',value:'[]'}]
  assert.throws(()=>advance(g,next),/JSON 对象/)
  b.spec.parts=[{role:'raw',value:'{}'}]
  b.sample=' '
  assert.throws(()=>advance(g,next),/模拟返回/)
  b.sample='提交'
  assert.equal(advance(g,next).history[1].effort,'high')
})
