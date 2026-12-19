import {test} from 'node:test'
import assert from 'node:assert/strict'
import type {Entry,Request} from '../server/store.ts'
import {materialChanges,measure,textDifference} from '../server/context.ts'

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

test('文字差异处理空串、重复首尾和孤立代理项',()=>{
  assert.deepEqual(textDifference('','🌱'),{equal:false,offset:0,before:{length:0,text:''},after:{length:1,text:'🌱'}})
  assert.deepEqual(textDifference('🌱🌱','🌱'),{equal:false,offset:1,before:{length:1,text:'🌱'},after:{length:0,text:''}})
  assert.deepEqual(textDifference('a\ud800x\udc00','a\ud800y\udc00'),{equal:false,offset:2,before:{length:1,text:'x'},after:{length:1,text:'y'}})
  assert.deepEqual(textDifference('',''),{equal:true})
})

test('差异片段最多保留 64 个码点，长度仍精确计量',()=>{
  const prefix='🌱'.repeat(10000),suffix='尾'.repeat(10000)
  for(const n of [63,64,65,10000]){
    assert.deepEqual(textDifference(prefix+'甲'.repeat(n)+suffix,prefix+'🌍'.repeat(n)+suffix),{
      equal:false,offset:10000,before:{length:n,text:'甲'.repeat(Math.min(n,64))+(n>64?'…':'')},
      after:{length:n,text:'🌍'.repeat(Math.min(n,64))+(n>64?'…':'')}
    })
  }
})

const planned=(...keys:string[]):Request=>({
  at:0,thought:'a',base:'',keys,
  input:keys.flatMap<Entry>(k=>k==='call'?[{type:'function_call'},{type:'function_call_output',output:'回执'}]:[{type:'message',role:k}]),
  parts:keys.map(key=>({key,source:key,count:key==='call'?2:1}))
})
test('增删整组材料不改变其余材料的相对顺序，回执与调用共用编号',()=>{
  const a=planned('a','call','b'),b=planned('x','a','call')
  assert.deepEqual(materialChanges(a,b),{added:['x'],removed:['b'],order:null,source:[],content:[]})
  b.input.at(-1)!.output='新回执'
  b.parts![1].source='另一个来源'
  assert.deepEqual(materialChanges(a,b),{added:['x'],removed:['b'],order:null,source:['a'],content:['call']})
})
test('只比较共同材料的顺序，空选后重选不会猜测操作意图',()=>{
  assert.deepEqual(materialChanges(planned('a','b','c'),planned('b','d','a')),{
    added:['d'],removed:['c'],order:{from:['a','b'],to:['b','a']},source:[],content:[]})
})
test('历史缺失、重复键或材料范围无效时不推断变化',()=>{
  const a=planned('a')
  for(const b of [planned('a','a'),{...a,parts:undefined},{...a,keys:['x']},{...a,input:[]},
    {...a,parts:[{key:'a',source:'a',count:-1}]}])assert.equal(materialChanges(a,b),null)
})
