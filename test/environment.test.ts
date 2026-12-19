import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync,mkdtempDisposableSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {environment,modify,type Scope} from '../server/environment.ts'
import {root} from '../server/entry.ts'

const signal=new AbortController().signal

test('环境变量只按选取返回，完整读取、空值和恢复继承使用合成环境',async()=>{
  const real=process.env
  const scope:Scope={}
  try{
    process.env={EXAMPLE:'inherited',OTHER:'fixture'}
    modify(scope,{op:'change',variables:[{name:'example',value:'changed'},{name:'EMPTY',value:''}]},1)
    const names=await environment(root,{op:'variables'},signal,scope)
    assert.deepEqual(names,{op:'variables',names:['EMPTY','OTHER','example']})
    const all=await environment(root,{op:'variables',all:true},signal,scope)
    assert.deepEqual(all,{op:'variables',variables:[{name:'example',value:'changed'},{name:'OTHER',value:'fixture'},{name:'EMPTY',value:''}]})
    assert.throws(()=>modify(scope,{op:'change',variables:[{name:'a'},{name:'A'}]},2))
    modify(scope,{op:'change',variables:[{name:'EXAMPLE'}]},3)
    const selected=await environment(root,{op:'variables',names:['Example','missing']},signal,scope)
    assert.deepEqual(selected,{op:'variables',variables:[{name:'EXAMPLE',value:'inherited'},{name:'missing',missing:true}]})
    await assert.rejects(environment(root,{op:'variables',all:true,names:['OTHER']},signal,scope))
  }finally{process.env=real}
})
test('等待目录就绪可超时和取消，不会接入目录或创建文件',async()=>{
  using temp=mkdtempDisposableSync(join(tmpdir(),'ly-ready-'))
  const directory=join(temp.path,'pending')
  const scope:Scope={}
  const missing=await environment(root,{op:'wait',directory,ms:0},signal,scope)
  assert.ok(missing.op==='wait'&&!missing.ready)
  const controller=new AbortController()
  const pending=environment(root,{op:'wait',directory},controller.signal,scope)
  controller.abort()
  await assert.rejects(pending,{name:'AbortError'})
  const done=environment(root,{op:'wait',directory},signal,scope)
  mkdirSync(directory)
  const result=await done
  assert.ok(result.op==='wait'&&result.ready)
  assert.deepEqual(scope,{})
  await assert.rejects(environment(root,{op:'wait',directory:root},signal),/重叠/)
})
