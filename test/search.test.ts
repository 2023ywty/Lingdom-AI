import test from 'node:test'
import assert from 'node:assert/strict'
import {writeFileSync,mkdtempDisposableSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {searches} from '../server/search.ts'
const query={search_query:[{q:'Rust',domains:['doc.rust-lang.org']}]}
const signal=new AbortController().signal

test('搜索只收到选定参数，手动历史能按原会话接续，空的结构化来源与正文分别保留',async()=>{
  using dir=mkdtempDisposableSync(join(tmpdir(),'ly-search-'))
  const search=searches(dir.path,async({model,args,id},_,submit)=>{
    const {context,...commands}=args
    submit({model,id,commands,...(context?{input:context}:{})})
    return {output:'原始正文',results:[]}
  })
  const first=await search.execute(query,'model',signal)
  assert.equal(first.request?.input,undefined)
  assert.deepEqual(first.request?.commands,query)
  const follow=await search.execute({find:[{ref_id:'ref1',pattern:'x'}],context:'自己选择'},'model',signal,first.session)
  assert.equal(follow.request?.id,first.session)
  assert.equal(follow.request?.input,'自己选择')
  assert.deepEqual(search.read(follow.key),JSON.parse(JSON.stringify(follow)))
  assert.equal(search.recent().length,2)
  assert.deepEqual(search.recent().map(row=>row.label).sort(),['Rust','x'])
  assert.throws(()=>search.read('../记录'))
  const file=join(dir.path,'网络搜索',first.key+'.jsonl')
  writeFileSync(file,JSON.stringify({key:follow.key,started:1})+'\n')
  assert.throws(()=>search.read(first.key),/编号不符/)
  assert.equal(search.recent().length,1)
})
test('搜索错误、取消与校验失败分开记录，不自动重发',async()=>{
  using dir=mkdtempDisposableSync(join(tmpdir(),'ly-search-'))
  let calls=0
  const search=searches(dir.path,async({args},s,submit)=>{
    calls++
    submit({commands:args})
    if(calls===1)return {error:'搜索服务 HTTP 429'}
    return new Promise((_,reject)=>s.addEventListener('abort',()=>reject(s.reason),{once:true}))
  })
  for(const args of [{},{search_query:[]},{search_query:[{q:' '}]},{bad:[]},{find:[{ref_id:'x'}]}])
    await assert.rejects(search.execute(args,'model',signal))
  await assert.rejects(search.execute(query,'model',signal,'bad-session'))
  assert.equal(calls,0)
  const error=await search.execute(query,'model',signal)
  assert.match(error.error!,/429/)
  assert.equal(error.output,undefined)
  const controller=new AbortController()
  const work=search.execute(query,'model',controller.signal)
  assert.equal(search.running(),1)
  const drained=search.drain()
  controller.abort()
  await drained
  assert.equal(search.running(),0)
  const cancelled=await work
  assert.match(search.read(cancelled.key).error!,/取消/)
  assert.equal(calls,2)
  assert.equal(search.recent().length,2)
})
