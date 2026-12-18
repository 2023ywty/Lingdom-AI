import {test} from 'node:test'
import assert from 'node:assert/strict'
import {measure,textDifference} from '../server/context.ts'

const tool={type:'additional_tools',tools:['构思']}
const request=(input:unknown[],key='a')=>[{event:['wire','id',0,{input,prompt_cache_key:key}]}]
test('输入前缀和缓存键独立计量，声明按 UTF-8 字节计',()=>{
  const a=request([tool,'甲']),b=request([{tools:['构思'],type:'additional_tools'},'乙'])
  const [first,second,missing,next]=measure([a,b,[],b],request([tool,'甲'],'b'))
  assert.equal(first?.declarationBytes,Buffer.byteLength(JSON.stringify(tool)))
  assert.equal(first?.inputBytes,Buffer.byteLength(JSON.stringify([tool,'甲'])))
  assert.deepEqual(first?.comparison,{prefix:2,items:2,changes:[],sameKey:false})
  assert.deepEqual(second?.comparison,{prefix:1,items:2,changes:['第 2 项'],sameKey:true})
  assert.equal(missing,null)
  assert.equal(next?.comparison,null)
})

test('首个协议项仅 id 变化时不误报后续相同项',()=>{
  const [m]=measure([request([{id:'2',role:'developer'},tool])],request([{id:'1',role:'developer'},tool]))
  assert.equal(m?.comparison?.prefix,0)
  assert.deepEqual(m?.comparison?.changes,['第 1 项 · id'])
})

test('重试分别比较线程、会话、回合和缓存键，缺失值保持未知',()=>{
  const wire=(turn:string)=>[{event:['wire',turn,1,{input:[],prompt_cache_key:'key',client_metadata:{thread_id:'t',session_id:'s',turn_id:turn}}]}]
  const [a,b]=measure([wire('2'),request([])],wire('1'))
  assert.deepEqual(a?.identity,{thread:true,session:true,turn:false})
  assert.equal(a?.comparison?.sameKey,true)
  assert.deepEqual(b?.identity,{thread:null,session:null,turn:null})
})

test('系统文字按 Unicode 码点比较，不重复计入匹配的首尾',()=>{
  assert.deepEqual(textDifference('🌱甲乙','🌱丙乙'),{equal:false,offset:1,before:{length:1,text:'甲'},after:{length:1,text:'丙'}})
  assert.deepEqual(textDifference('a','aa'),{equal:false,offset:1,before:{length:0,text:''},after:{length:1,text:'a'}})
  assert.deepEqual(textDifference('x','x'),{equal:true})
})
