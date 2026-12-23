import test from 'node:test'
import assert from 'node:assert/strict'
import {lastOutput,reasoningReport} from '../web/response.ts'

test('编码推理项、返回项与服务端移除统计分别显示，旧回执不推断为零',()=>{
  const input=[{type:'reasoning'},{type:'message'},{type:'reasoning'}]
  const items=[{type:'reasoning'},{type:'function_call'}]
  const old=reasoningReport(input,{items})
  assert.match(old,/编码输入 2 · 本次返回 1 · 无服务端移除统计/)
  assert.equal(reasoningReport(input,{items,reasoning_removals:null}),old)
  assert.match(reasoningReport(input,{items,reasoning_removals:{}}),/统计中未报告移除/)
  assert.match(reasoningReport(input,{items,reasoning_removals:{prefix_mismatch:2}}),/前缀不匹配 2/)
  assert.match(reasoningReport(undefined,{items}),/编码输入未知/)
  assert.match(reasoningReport(input,undefined),/无回执/)
  assert.match(lastOutput({rounds:1,calls:['workspace.terminal']}),/请求调用 workspace.terminal/)
})
