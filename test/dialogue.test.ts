import {test} from 'node:test'
import assert from 'node:assert/strict'
import type {Entry,Receipt} from '../server/store.ts'
import {expression} from '../server/theater/dialogue.ts'

test('原生对话只交接最后一次完整回答，保留原文和空行',()=>{
  const message=(text:string,phase?:string):Entry=>({type:'message',role:'assistant',phase,content:[{type:'output_text',text}]})
  const receipt=(...items:Entry[]):Receipt=>({items,elapsed_ms:0,response_id:'test',model:'test',effort:'low',usage:null})
  const progress=message('进度','commentary'),answer=message('  甲\n\n乙\n','final_answer')
  assert.equal(expression(receipt(progress,answer)),'  甲\n\n乙\n')
  assert.equal(expression(receipt(message('早先'),message('末条'))),'末条')
  assert.equal(expression(receipt(message('早先'),progress)),'')
  assert.equal(expression(receipt({...answer,role:'user'})),'')
  assert.equal(expression(receipt(answer,{type:'function_call'})),'')
  assert.equal(expression({...receipt(answer),end_turn:false}),'')
  assert.equal(expression(receipt(message('  '))),'')
  assert.equal(expression(undefined),'')
})
