import {existsSync,lstatSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import layout from '../engine/thought.json' with {type:'json'}

type Policy='missing'|'mirror'
const spiritRules:Record<string,Policy>={
  '意象/世界意象.md':'mirror',
  '意象/意象.md':'missing',
  '自我.md':'missing'
}
function directory(p:string){
  if(!existsSync(p))mkdirSync(p)
  if(!lstatSync(p).isDirectory())throw Error('无效的初始化目录 '+p)
  return p
}
function ensure(base:string,path:string,policy:Policy,initial:()=>string,put:(p:string,v:string)=>void){
  const parts=path.split('/'),name=parts.pop()!
  let dir=directory(base)
  for(const part of parts)dir=directory(join(dir,part))
  if(!name)return
  const p=join(dir,name),s=lstatSync(p,{throwIfNoEntry:false})
  if(!s){writeFileSync(p,initial(),{flag:'wx'});return}
  if(!s.isFile())throw Error('无效的初始化文件 '+path)
  if(policy==='mirror'){
    const text=initial()
    if(readFileSync(p,'utf8')!==text)put(p,text)
  }
}
export function restoreOrigin(base:string,text:string,put:(p:string,v:string)=>void){
  ensure(base,'原点.md','mirror',()=>text,put)
}
export function initializeMind(base:string,title:string){
  const dir=directory(join(directory(join(directory(base),'思维')),title))
  for(const [path,text] of Object.entries(layout))ensure(dir,path,'missing',()=>text,writeFileSync)
}
export function defaults(source:string,put:(p:string,text:string)=>void){
  const rules=Object.entries(spiritRules).map(([path,policy])=>{
    const text=readFileSync(join(source,path),'utf8')
    return {path,policy,text}
  })
  return (base:string,options:{tick?:boolean,personal?:(path:string)=>string}={})=>{
    for(const {path,policy,text} of rules){
      if(options.tick&&policy!=='mirror')continue
      ensure(base,path,policy,()=>policy==='missing'&&options.personal?options.personal(path):text,put)
    }
  }
}
