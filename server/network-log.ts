import {randomUUIDv7} from 'node:crypto'
import {appendFileSync,existsSync,mkdirSync,readFileSync,readdirSync} from 'node:fs'
import {join} from 'node:path'

export const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/
export type Origin={run:string,round:number,call:string}
type Base={key:string,started:number,source?:Origin}

// One append-only record per outbound request. Local reads never count as network work.
export function networkLog<R extends Base>(folder:string){
  const pending=new Set<Promise<void>>()
  function path(key:string,ext='.jsonl'){
    if(typeof key!=='string'||!uuid.test(key))throw Error('网络记录编号无效')
    return join(folder,key+ext)
  }
  function read(key:string):R{
    const rows=readFileSync(path(key),'utf8').split('\n').slice(0,-1)
    const record=Object.assign({},...rows.map(row=>JSON.parse(row)))
    if(record.key!==key||!Number.isSafeInteger(record.started))throw Error('网络记录不完整或编号不符')
    return record
  }
  function latest<T>(summarize:(row:R)=>T):T[]{
    if(!existsSync(folder))return []
    const items:T[]=[]
    for(const file of readdirSync(folder).sort().reverse()){
      if(!file.endsWith('.jsonl')||!uuid.test(file.slice(0,-6)))continue
      try{items.push(summarize(read(file.slice(0,-6))))}catch{continue}
      if(items.length===24)break
    }
    return items
  }
  function begin(fields:Omit<R,'key'|'started'>){
    mkdirSync(folder,{recursive:true})
    const key=randomUUIDv7(),file=path(key)
    const record={...fields,key,started:Date.now()} as R
    const done=Promise.withResolvers<void>()
    function save(part:Partial<R>){
      appendFileSync(file,JSON.stringify(part)+'\n')
      Object.assign(record,part)
    }
    save(record)
    pending.add(done.promise)
    return {record,save,[Symbol.dispose](){pending.delete(done.promise);done.resolve()}}
  }
  return {read,path,latest,begin,running:()=>pending.size,drain:()=>Promise.all(pending)}
}
