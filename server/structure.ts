import {lstatSync,readdirSync,readFileSync} from 'node:fs'
import {join,posix} from 'node:path'

export type Item={path:string,dir:boolean,links:{label:string,target:string,href:string}[]}
const document=/\.(md|json)$|^经历\/[^/]+\/[^/]+\.(txt|jsonl)$/i
// Resolve only actual local Markdown references. The reader never fetches a URL from a document.
export function links(path:string,text:string){
  const out:Item['links']=[]
  for(const match of text.replace(/```[\s\S]*?```/g,'').matchAll(/(?<!!)\[([^\]\n]+)\]\(([^)\n]+)\)/g)){
    const [,label,href]=match
    let dest=href.split('#')[0]
    try{dest=decodeURIComponent(dest)}catch{continue}
    if(!dest||/^(\/|[a-z]+:)|\\|\0/i.test(dest))continue
    const target=posix.join(posix.dirname(path),dest).replace(/\/$/,'')
    if(!target.startsWith('../')&&target!=='..')out.push({label,href,target})
  }
  return out
}

export function outline(base:string){
  const items:Item[]=[]
  function visit(folder:string){
    const dir=join(base,folder)
    if(!lstatSync(dir).isDirectory())throw Error('结构目录不可用')
    for(const f of readdirSync(dir,{withFileTypes:true})){
      if(f.name.startsWith('.')||f.isSymbolicLink())continue
      const path=posix.join(folder,f.name)
      if(f.isDirectory()){
        items.push({path,dir:true,links:[]})
        visit(path)
      }else if(f.isFile()&&document.test(path)){
        items.push({path,dir:false,links:path.endsWith('.md')?links(path,readFileSync(join(base,path),'utf8')):[]})
      }
    }
  }
  visit('')
  return items
}

export function readPart(base:string,path:string){
  if(!document.test(path)||/[\\:\0]/.test(path)||!lstatSync(base).isDirectory())throw Error('无效文档')
  let dir=base
  const parts=path.split('/')
  for(const [i,p] of parts.entries()){
    if(!p||p.startsWith('.')||!readdirSync(dir).includes(p))throw Error('文档不在当前灵内')
    dir=join(dir,p)
    const s=lstatSync(dir)
    if(i===parts.length-1?!s.isFile():!s.isDirectory())throw Error('无效文档路径')
  }
  return readFileSync(dir,'utf8')
}

// Anchor to the owning function. Only these small excerpts are served.
const anchors:Record<string,[string,string,number]>={
  原点:['server/store.ts','const text=createOrigin(',3],
  脉络:['server/structure.ts','const target=posix.join(',2],
  思维:['engine/mind.rs','pub fn reopen(',4],
  触发:['server/cadence.ts','const hit=heart.triggers(at)',6],
  行动:['server/store.ts','function wake(',5],
  构思:['server/heart.ts',"if(args.op==='compose')",10],
  启蒙:['server/cadence.ts','const first=round===1',2],
  思绪:['server/heart.ts','for(const entry of deliveries)',2],
  自我:['server/heart.ts','const fixed=',4],
  心中:['server/heart.ts','const onlyImpressions=',7],
  拼装:['engine/mind.rs','for (i, row) in rows.iter()',6],
  脑海:['engine/mind.rs','self.persist(model',5],
  推理:['engine/step.rs','let mut stream = session',8],
  思考:['engine/mind.rs','&outputs.join(',4],
  能力:['engine/initial.rs','let result = mind.dispatch(',4],
  往来:['server/letters.ts',"writeFileSync(join(stage,'正文.md')",7],
  经历:['server/trail.ts','export function saveExperience',6],
  交接:['server/store.ts',"if(spec.thought!==reviewer)deliver",4],
  印象:['server/heart.ts','if(opening&&title===reviewer',7],
  文档:['server/heart.ts','const file=resolve(base,path,true)',4],
}
export function excerpts(root:string){
  const files=new Map<string,string[]>()
  return Object.fromEntries(Object.entries(anchors).map(([key,[path,needle,count]])=>{
    if(!files.has(path))files.set(path,readFileSync(join(root,path),'utf8').split(/\r?\n/))
    const lines=files.get(path)!
    const index=lines.findIndex(line=>line.includes(needle))
    return [key,{path,line:index+1,text:index<0?'':lines.slice(index,index+count).join('\n')}]
  }))
}
