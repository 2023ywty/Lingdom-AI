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

// No second editable heart. Bind continuation to the exact saved state and evidence.
export function checkpoint(dir:string,base:string,p:Pause,settings:unknown){
  if(!Number.isSafeInteger(p.after)||p.after<1||!['manual','budget','input'].includes(p.reason)||
    !/^(初念|梳理印象|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/.test(p.thought))throw Error('暂停点无效')
  const round=String(p.after).padStart(2,'0')
  if(hasNextRequest(dir,p))throw Error('此暂停点已使用')
  const hash=createHash('sha256').update(JSON.stringify([settings,p]))
  const images=join(dir,'图像.json')
  for(const file of [...(existsSync(images)?[images]:[]),join(base,'思维',p.thought,'心思.json'),join(dir,'系统提示词.txt'),join(dir,'原点.md'),
    join(dir,'请求-'+round+'.json'),join(dir,'回执-'+round+'.json')]){
    const bytes=readFileSync(file)
    hash.update(String(bytes.length)+':').update(bytes)
  }
  return hash.digest('hex')
}
