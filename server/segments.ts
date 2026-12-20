import {createHash} from 'node:crypto'
import {existsSync,readFileSync} from 'node:fs'
import {join} from 'node:path'

export type Pause={after:number,thought:string,reason:'budget'|'manual'|'input'}
export type Segment=Pause & {steps:number,text:string,started:number,error?:string}

export function budget(steps=10){
  if(!Number.isInteger(steps)||steps<1||steps>10)throw Error('每段推理次数须为 1 到 10 的整数')
  return steps
}

export const hasNextRequest=(dir:string,p:Pause)=>
  existsSync(join(dir,'请求-'+String(p.after+1).padStart(2,'0')+'.json'))

// A stream can complete before the worker persists its receipt. In that
// interval the absence of a receipt does not authorize another inference.
export function resultPending(dir:string,round:number){
  if(!Number.isSafeInteger(round)||round<1)return false
  const key=String(round).padStart(2,'0')
  const file=join(dir,'事件-'+key+'.jsonl')
  if(existsSync(join(dir,'回执-'+key+'.json'))||!existsSync(file))return false
  return readFileSync(file,'utf8').split('\n').some(line=>{
    if(!line.trim())return false
    try{
      const event=JSON.parse(line)?.event
      return Array.isArray(event)&&['completed','wire_done','receipt_saved','tool_begin','tool_end'].includes(event[0])
    }catch{return false}
  })
}

// No second editable heart. Bind continuation to the exact saved state and evidence.
export function checkpoint(dir:string,base:string,p:Pause,settings:unknown){
  if(!Number.isSafeInteger(p.after)||p.after<1||!['manual','budget','input'].includes(p.reason)||
    !/^(启蒙|梳理印象|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/.test(p.thought))throw Error('暂停点无效')
  const round=String(p.after).padStart(2,'0')
  if(hasNextRequest(dir,p))throw Error('此暂停点已使用')
  const hash=createHash('sha256').update(JSON.stringify([settings,p]))
  const images=join(dir,'图像.json')
  for(const file of [...(existsSync(images)?[images]:[]),join(base,'思维',p.thought,'脑海.json'),join(dir,'系统提示词.txt'),join(dir,'原点.md'),
    join(dir,'请求-'+round+'.json'),join(dir,'回执-'+round+'.json')]){
    const bytes=readFileSync(file)
    hash.update(String(bytes.length)+':').update(bytes)
  }
  return hash.digest('hex')
}
