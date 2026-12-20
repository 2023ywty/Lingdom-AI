import test from 'node:test'
import assert from 'node:assert/strict'
import {sumUsage,usage} from '../server/theater/usage.ts'

const receipt=(total_tokens:number)=>({usage:{total_tokens}})

test('已发出七次请求，第七次超时不抹去前六份回执',()=>{
  const lamp=usage(7,[2326,2569,2993,3059,3185,3530].map(receipt))
  assert.deepEqual(lamp,{round:7,received:6,unknown:1,total:17662})
  const first=[{round:5,total:15216},{round:4,total:11488},{round:6,total:18185},lamp]
  assert.deepEqual(sumUsage(first),{round:22,received:21,unknown:1,total:62551})
  assert.deepEqual(sumUsage([...first,usage(1,[receipt(4289)])]),{round:23,received:22,unknown:1,total:66840})
})

test('在途请求和缺少用量的回执分别计数，零用量仍属已知',()=>{
  const partial=[{usage:null},{},receipt(0),receipt(300)]
  assert.deepEqual(usage(5,partial),{round:5,received:4,unknown:3,total:300})
  assert.deepEqual(usage(5,[...partial,receipt(525)]),{round:5,received:5,unknown:2,total:825})
  assert.deepEqual(sumUsage([]),{round:0,received:0,unknown:0,total:0})
})
