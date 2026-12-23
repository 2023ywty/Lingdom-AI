import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {changes,matrix,round,type Capture} from '../web/agent/trace.ts'

const clock:Capture=JSON.parse(readFileSync(new URL('./fixtures/clock.json',import.meta.url),'utf8'))
test('查时回放按编号匹配，工具回填与模型返回分开',()=>{
  assert.equal(clock.receipts.reduce((a,r)=>a+r.usage!.total_tokens,0),4042)
  const view=round(clock,1)
  assert.equal(view.calls[0].status,'成功')
  assert.equal(JSON.parse(String(view.calls[0].back?.output)).utc,round(clock,2).message)
  assert.equal(view.encoded.at(-1)?.input?.length,6)
  assert.ok(!JSON.stringify(clock).includes('client_metadata'))
  assert.ok(!JSON.stringify(clock).includes('prompt_cache_key'))
  const cut=structuredClone(clock)
  cut.events[2]=[]
  assert.ok(round(cut,1).calls[0].prepared)
  assert.equal(round(cut,1).calls[0].back,undefined)
  cut.receipts.pop()
  assert.equal(round(cut,2).reply,undefined)
})
test('按心中文件识别组的增删与移位，保留重复引用',()=>{
  const diff=changes(clock.requests[1],clock.requests[0])
  assert.deepEqual(diff.removed.map(p=>p.source),['原点.md'])
  assert.equal(diff.current.filter(p=>p.change==='新增').length,2)
  const d=structuredClone(clock)
  const req=d.requests[1]
  req.keys[2]=req.parts![2].key='心中/b02/0/自我.md'
  assert.equal(changes(req,d.requests[0]).current[3].change,'移位')
  req.parts!.push({key:'心中/c04/1/自我.md',source:'自我.md',count:1})
  req.keys.push(req.parts!.at(-1)!.key)
  req.input.push(req.input[2])
  assert.equal(matrix(d).filter(r=>r.part.source==='自我.md').length,2)
})
