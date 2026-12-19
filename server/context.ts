import {isDeepStrictEqual} from 'node:util'
import {groupMaterials} from './materials.ts'
import type {Request} from './store.ts'

export function materialChanges(before:Request,after:Request){
  const a=groupMaterials(before),b=groupMaterials(after)
  if(!a||!b)return null
  const left=[...a.keys()],right=[...b.keys()]
  const from=left.filter(k=>b.has(k)),to=right.filter(k=>a.has(k))
  return {
    added:right.filter(k=>!a.has(k)),removed:left.filter(k=>!b.has(k)),
    source:to.filter(k=>a.get(k)!.source!==b.get(k)!.source),
    content:to.filter(k=>!isDeepStrictEqual(a.get(k)!.items,b.get(k)!.items)),
    order:isDeepStrictEqual(from,to)?null:{from,to}
  }
}

type Body={input:unknown[],tools?:unknown[],prompt_cache_key?:string,
  client_metadata?:{thread_id?:string,session_id?:string,turn_id?:string}}
const same=(a?:string,b?:string)=>typeof a==='string'&&a&&typeof b==='string'&&b?a===b:null
const bytes=(value:unknown)=>Buffer.byteLength(JSON.stringify(value))
function wire(rows:unknown[]){
  const attempts=rows.flatMap(row=>{
    const e=(row as {event?:unknown[]}|null)?.event
    const body=e?.[3] as Body|undefined
    return e?.[0]==='wire'&&Array.isArray(body?.input)?[body]:[]
  })
  return attempts.at(-1)
}

function differences(a:unknown[],b:unknown[],prefix:number){
  const changes:string[]=[]
  for(let i=prefix;i<Math.max(a.length,b.length);i++){
    if(i>=a.length||i>=b.length){
      changes.push(i>=a.length?'末尾增加 '+(b.length-i)+' 项':'末尾减少 '+(a.length-i)+' 项')
      break
    }
    const left=a[i],right=b[i]
    if(isDeepStrictEqual(left,right))continue
    const fields=left&&right&&typeof left==='object'&&typeof right==='object'
      ?[...new Set([...Object.keys(left),...Object.keys(right)])]
        .filter(k=>!isDeepStrictEqual(Reflect.get(left,k),Reflect.get(right,k))):[]
    changes.push('第 '+(i+1)+' 项'+(fields.length?' · '+fields.join('、'):''))
  }
  return changes
}

// Structural comparisons use the last captured JSON of each request, never token estimates.
export function measure(events:unknown[][],source:unknown[]=[]){
  let before=wire(source)
  return events.map(rows=>{
    const previous=before
    const current=wire(rows)
    before=current
    if(!current)return null
    const {input,tools,prompt_cache_key:key,client_metadata:ids}=current
    const prev=previous?.client_metadata
    const declarations=input.filter(x=>(x as {type?:string}|null)?.type==='additional_tools')
    let prefix=0
    if(previous)while(prefix<Math.min(input.length,previous.input.length)
      &&isDeepStrictEqual(input[prefix],previous.input[prefix]))prefix++
    return {
      thread:ids?.thread_id,items:input.length,inputBytes:bytes(input),
      identity:previous?{thread:same(ids?.thread_id,prev?.thread_id),session:same(ids?.session_id,prev?.session_id),
        turn:same(ids?.turn_id,prev?.turn_id)}:null,
      declarationBytes:declarations.reduce<number>((sum,item)=>sum+bytes(item),0)
        +(tools?.length?bytes(tools):0),
      comparison:previous?{prefix,items:previous.input.length,changes:differences(previous.input,input,prefix),
        sameKey:same(key,previous.prompt_cache_key)}:null
    }
  })
}

export function textDifference(before:string,after:string){
  if(typeof before!=='string'||typeof after!=='string')return null
  if(before===after)return {equal:true as const}
  const width=(point:number)=>point>0xffff?2:1
  // The shared prefix has the same UTF-16 width on both sides. Only pair valid surrogates on the way back.
  const previous=(s:string,end:number)=>{
    const low=s.charCodeAt(end-1),high=s.charCodeAt(end-2)
    return end-(low>=0xdc00&&low<=0xdfff&&high>=0xd800&&high<=0xdbff?2:1)
  }
  let start=0,left=0
  while(start<before.length&&start<after.length){
    const a=before.codePointAt(start)!,b=after.codePointAt(start)!
    if(a!==b)break
    start+=width(a);left++
  }
  let aEnd=before.length,bEnd=after.length
  while(aEnd>start&&bEnd>start){
    const a=previous(before,aEnd),b=previous(after,bEnd)
    if(before.codePointAt(a)!==after.codePointAt(b))break
    aEnd=a;bEnd=b
  }
  const snippet=(s:string,end:number)=>{
    let length=0,cut=start
    for(let i=start;i<end;){
      i+=width(s.codePointAt(i)!);length++
      if(length<=64)cut=i
    }
    return {length,text:s.slice(start,cut)+(length>64?'…':'')}
  }
  return {equal:false as const,offset:left,before:snippet(before,aEnd),after:snippet(after,bEnd)}
}
