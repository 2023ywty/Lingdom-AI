import type {Request,Entry} from './store.ts'

// Offsets refer to the input before Core encoding. Invalid spans cannot prove a change.
export function groupMaterials({parts,keys,input}:Pick<Request,'parts'|'keys'|'input'>){
  if(!Array.isArray(parts)||!Array.isArray(keys)||!Array.isArray(input)||parts.length!==keys.length)return null
  const groups=new Map<string,{source:string,start:number,items:Entry[]}>()
  let start=0
  for(const [i,p] of parts.entries()){
    if(!p||typeof p.key!=='string'||!p.key||p.key!==keys[i]||groups.has(p.key)||typeof p.source!=='string'
      ||!Number.isSafeInteger(p.count)||p.count<0||start+p.count>input.length)return null
    groups.set(p.key,{source:p.source,start,items:input.slice(start,start+p.count)})
    start+=p.count
  }
  return start===input.length?groups:null
}
