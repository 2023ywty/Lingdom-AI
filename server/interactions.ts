import {randomUUID} from 'node:crypto'
import type {Live} from './store.ts'

export type Question={question:string,options?:string[],async?:boolean}
export type Entry={kind:'notify',text:string}|{kind:'question',question:string,options?:string[]}|
  {kind:'read',token:string}|{kind:'input',text:string|null,token?:string}
type Meta={id:string,at:number,round:number,call?:string}
export type Message=Meta&(
  {kind:'notify',text:string,read?:number}|
  {kind:'question',text:string,options?:string[],answer?:string}|
  {kind:'input',text:string,target:number,token?:string,skipped?:boolean})
const valid=(v:unknown)=>typeof v==='string'&&!!v.trim()
export function validateQuestion(q:Question){
  if(!valid(q.question)||Object.keys(q).some(k=>!['question','async','options'].includes(k))||
    (q.async!==undefined&&typeof q.async!=='boolean')||
    (q.options!==undefined&&(!Array.isArray(q.options)||!q.options.every(valid))))throw Error('请提供有效问题和文字选项')
}
export function add(messages:Message[],entry:Entry,round:number,target:number,call?:string){
  const meta={id:randomUUID(),at:Date.now(),round,call}
  if(entry.kind==='read'){
    const note=messages.find(m=>m.id===entry.token)
    if(note?.kind!=='notify')throw Error('未找到通知')
    note.read??=meta.at
    return note.id
  }
  if(entry.kind==='notify'&&valid(entry.text)){
    messages.push({...meta,kind:'notify',text:entry.text})
  }else if(entry.kind==='question'){
    const {question,options}=entry
    validateQuestion({question,options})
    messages.push({...meta,kind:'question',text:question,options})
  }else if(entry.kind==='input'){
    const {token,text}=entry
    if(text!==null&&!valid(text))throw Error('输入不能为空')
    if(token!==undefined){
      const q=messages.find(m=>m.id===token)
      if(q?.kind!=='question'||q.answer)throw Error('问题无效或已经答复')
      q.answer=meta.id
    }else if(text===null)throw Error('请选择要跳过的问题')
    messages.push({...meta,kind:'input',token,target,text:text??'',skipped:text===null})
  }else throw Error('请检查交互内容')
  return meta.id
}

// Only the worker can advance the delivery boundary. Never mutate an in-flight request.
export function boundary(live:Live,messages:Message[],round:number,closing:boolean){
  if(live.stopping||live.closed||typeof closing!=='boolean'||round!==(closing?live.round:live.next))
    throw Error('交互时序已失效')
  if(closing){
    const pause=messages.some(m=>m.kind==='question'&&!m.answer||m.kind==='input'&&m.target>round)
    live.closed=!pause
    return pause
  }
  live.next=round+1
  return messages.flatMap(m=>m.kind==='input'&&m.target===round?[{
    id:m.id,text:m.token?JSON.stringify({question_id:m.token,...(m.skipped?{skipped:true}:{text:m.text})}):m.text
  }]:[])
}
