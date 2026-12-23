import type {Detail,Entry,Request,Receipt} from '../../server/store.ts'
import {groupMaterials} from '../../server/materials.ts'

type Row={event:unknown[],at:number}
export type Capture={
  summary:Pick<Detail['summary'],'name'|'model'|'effort'|'status'|'started'|'mode'|'thought'|'error'>
  requests:Request[],receipts:Receipt[],events:unknown[][]
}
type Wire={input?:Entry[],model?:string,reasoning?:{effort?:string}}
type Kind='system'|'tool'|'heart'|'event'|'history'|'exchange'|'other'
export type Material={key:string,source:string,kind:Kind,items:Entry[],position:string,base?:string,change?:string}
const kind=(key:string):Kind=>key==='tool'||key.startsWith('tool/')?'tool':
  key.startsWith('心中/')?'heart':key.startsWith('call/')?'exchange':
  /^(parent|answer)\//.test(key)?'history':/^(stage|inbox|input)\//.test(key)?'event':'other'

export function parts(req?:Pick<Request,'base'|'input'|'keys'|'parts'>,includeEmptyBase=false){
  const result:Material[]=[]
  if(!req)return result
  if(req.base||includeEmptyBase)result.push({key:'base',source:'系统上下文',kind:'system',items:[],position:'base',base:req.base})
  const groups=groupMaterials(req)
  if(!groups){
    result.push({key:'input',source:'未分组输入',items:req.input,position:'input',kind:'other'})
    return result
  }
  for(const [key,{source,items,start}] of groups){
    result.push({key,source,items,kind:kind(key),position:items.length>1?start+'–'+(start+items.length-1):String(start)})
  }
  return result
}

// A heart file may keep its place even when removal of a neighbour renumbers it.
export function changes(req?:Request,prior?:Request){
  const current=parts(req),before=parts(prior)
  if(!prior||!req)return {current,removed:[]}
  for(const part of current){
    const i=before.findIndex(p=>part.kind==='heart'?p.kind==='heart'&&p.source===part.source:p.key===part.key)
    if(i<0){part.change='新增';continue}
    const [old]=before.splice(i,1)
    part.change=part.base!==old.base||JSON.stringify(part.items)!==JSON.stringify(old.items)?'更新':
      part.position!==old.position||part.kind==='heart'&&part.key.split('/')[1]!==old.key.split('/')[1]?'移位':'沿用'
  }
  return {current,removed:before}
}
export function wires(d:Capture,i:number){
  return ((d.events[i]??[]) as Row[]).filter(r=>r.event[0]==='wire').map(r=>r.event[3] as Wire)
}

// Align references across requests, keeping duplicate references separate.
export function matrix(d:Capture){
  const lines=new Map<string,{part:Material,cells:Map<number,{index:number,part:Material}>}>()
  d.requests.forEach((req,i)=>{
    const seen=new Map<string,number>()
    changes(req,d.requests[i-1]).current.forEach((part,index)=>{
      const key=part.kind==='heart'?'heart/'+part.source:part.key
      const nth=seen.get(key)??0
      seen.set(key,nth+1)
      const id=JSON.stringify([key,nth])
      if(!lines.has(id))lines.set(id,{part,cells:new Map()})
      lines.get(id)!.cells.set(i,{index,part})
    })
  })
  return [...lines.values()]
}
export function textOf(items:Entry[]){
  return items.flatMap(t=>t.type==='message'?t.content?.map(c=>c.text??'')??[]:[]).join('\n')
}
export function round(d:Capture,i:number){
  const req=d.requests[i],reply=d.receipts[i],items=reply?.items??[]
  const rows=(d.events[i]??[]) as Row[],encoded=wires(d,i)
  const next=d.requests[i+1],later=wires(d,i+1)
  const calls=items.filter(t=>t.type==='function_call').map(call=>{
    const id=call.call_id
    const events=rows.filter(r=>!!id&&r.event[1]===id)
    const end=events.find(r=>r.event[0]==='tool_end')
    const status=events.some(r=>r.event[0]==='tool_rejected')?'未执行':end?end.event[3]?'成功':'有失败项':
      events.some(r=>r.event[0]==='tool_begin')?'未见结束':'未见执行'
    const match=(t:Entry)=>!!id&&t.type==='function_call_output'&&t.call_id===id
    const back=later.flatMap(w=>w?.input??[]).find(match)
    const prepared=next?.input.find(match)
    return {call,events,status,back,prepared,result:end?.event[4]}
  })
  return {req,reply,items,rows,encoded,calls,next,message:textOf(items)}
}
