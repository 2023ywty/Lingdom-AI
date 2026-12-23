import assert from 'node:assert/strict'
import {test} from 'node:test'
import {readFileSync} from 'node:fs'
import {assemble,begin,step,removeStep} from '../web/agent/plan.ts'
import type {ToolBook} from '../server/design-tools.ts'
import {groupMaterials} from '../server/materials.ts'

const [sample,next]=JSON.parse(readFileSync(new URL('fixtures/clock.json',import.meta.url),'utf8')).requests
const schema=():ToolBook=>({initial:sample.input[0],access:sample.tools.access,members:{clock_now:next.input[1]},
  sandbox:false,workspace:false,model:'gpt-6-luna',vision:true})
const draft=()=>begin(sample.input[1].content[0].text,sample.input[2].content[0].text,sample.base)
test('工作台 · 查时首请求正文、声明和顺序与实录一致',()=>{
  const [f]=assemble(draft(),schema)
  assert.deepEqual(f.request.input,sample.input)
  assert.deepEqual(f.request.keys,sample.keys)
  assert.equal(f.request.base,sample.base)
  assert.ok(groupMaterials(f.request))
})
test('工作台 · 继续行动带模拟调用和回填，再次唤醒不带对话，分支继承来源',()=>{
  const p=draft(),first=p.steps[0]
  first.events.push({role:'user',text:'一'})
  first.call='mind.inspect_heart';first.result='样本'
  p.steps.push(step('next',0),step('wake',1),step('branch',0))
  const [a,b,c,d]=assemble(p,schema)
  for(const f of [a,b,c,d])assert.ok(groupMaterials(f.request))
  assert.equal(b.request.base,sample.base)
  assert.deepEqual(b.request.input.slice(0,3),[sample.input[0],sample.input[2],a.request.input.at(-1)])
  assert.equal(b.request.input.at(-2)?.call_id,b.request.input.at(-1)?.call_id)
  assert.equal(b.request.input.at(-1)?.output,'样本')
  assert.equal(c.request.base,'')
  assert.deepEqual(c.request.input,[sample.input[0],sample.input[2]])
  assert.deepEqual(d.request.input.slice(0,a.request.input.length),a.request.input)
  assert.equal(d.request.input.length,a.request.input.length+2)
  assert.equal(removeStep(p,1),false)
  assert.equal(removeStep(p,2),true)
  assert.equal(p.steps[2].parent,0)
})
test('工作台 · 对照同位顺序、固定载入、自我变化与固定工具',()=>{
  const p=draft()
  p.steps[0].rows=['甲','乙','自我.md'].map(path=>({path,slot:'a00',text:path}))
  p.steps.push({...step('wake',0),self:'改变'},step('next',1))
  const [a,b,c]=assemble(p,schema)
  assert.deepEqual(a.blocks.map(b=>b.source).slice(1),['原点.md','甲','乙','自我.md'])
  assert.deepEqual(b.blocks.map(b=>b.source),['select-context','甲','乙','自我.md'])
  assert.equal(c.self,'改变')
  assert.deepEqual(c.request.input,b.request.input)
})
test('工作台 · 查时加载在启蒙后重排，分支原位继承，新行动重新声明',()=>{
  const p=draft()
  Object.assign(p.steps[0],{call:'ability.load',args:'{"能力":["clock_now","clock_now","discover"]}'})
  p.steps.push(step('next',0),step('branch',0),step('wake',1))
  const [a,b,c,d]=assemble(p,schema)
  assert.ok(!a.tools.includes('interaction.clock_now'))
  assert.deepEqual(b.request.input.slice(0,3),next.input.slice(0,3))
  assert.equal(b.request.input.at(-1)?.output,next.input.at(-1).output)
  assert.equal(c.request.keys.at(-1),'tool/clock_now')
  assert.ok(c.tools.includes('interaction.clock_now'))
  assert.deepEqual(d.tools,a.tools)
  for(const f of [a,b,c,d])assert.ok(groupMaterials(f.request))
})
test('工作台 · 心中未变时保留调用与加载顺序，重复不追加，混入关闭项整批无效',()=>{
  const p=draft()
  const call={call:'ability.load',args:'{"能力":["clock_now"]}'}
  p.steps.push({...step('next',0),...call},{...step('next',1),...call},step('next',2))
  const [,,a,b]=assemble(p,schema)
  assert.equal(a.request.keys.at(-1),'tool/clock_now')
  assert.equal(b.request.keys.filter(k=>k==='tool/clock_now').length,1)
  assert.equal(b.request.input.at(-1)?.output,'{"loaded":[]}')
  for(const name of ['terminal','constructor','interaction.clock_now']){
    p.steps[1].args=JSON.stringify({能力:['clock_now',name]})
    const result=assemble(p,schema)[2]
    assert.ok(!result.tools.includes('interaction.clock_now'))
    assert.equal(result.request.input.at(-1)?.output,'{"error":"tool unavailable"}')
  }
})
