import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import {dirname,join,relative,sep} from 'node:path'
import {existsSync,mkdirSync,realpathSync,rmdirSync,unlinkSync} from 'node:fs'
import {core,binary} from './entry.ts'
import {digest,loadText,locate,maxBytes,verifyProject,writeText,type Project} from './project.ts'

export type PatchArgs={patch:string}
type Target={op:'add'|'update'|'delete',path:string,to:string|null}
type Result={after:string|null,diff:string,same:boolean}
type Snapshot=ReturnType<typeof loadText>
export type PatchSummary=Target & {before?:string,after?:string,diff:string}
export type Preview={version:string,changes:PatchSummary[]}
type Edit={path:string,before?:Snapshot,text?:string}
export type Plan={project:Project,preview:Preview,edits:Edit[]}

function snapshot(p:Project,path:string,add:boolean){
  const file=locate(p,path,add?'parents':false)
  if(!add)return loadText(file)
  if(existsSync(file))throw Error('目标已存在 · '+path)
}

// The helper sees only numbered snapshots and returns proposed contents. No project mutation here.
export async function planPatch(p:Project,args:PatchArgs,signal:AbortSignal):Promise<Plan>{
  verifyProject(p)
  const {changes,edits}=await calculatePatch(args,signal,async targets=>{
    verifyProject(p)
    const used=new Set<string>()
    function reserve(path:string,add:boolean){
      const before=snapshot(p,path,add)
      const file=locate(p,path,'parents')
      const key=(before?realpathSync.native(file):file).toLowerCase()
      if(used.has(key))throw Error('同一路径只能操作一次 · '+path)
      used.add(key)
      return before
    }
    const sources=targets.map(({op,path,to})=>{
      const s=reserve(path,op==='add')
      if(to!==null)reserve(to,true)
      return s
    })
    for(const file of used){
      for(let dir=dirname(file);dir!==dirname(dir);dir=dirname(dir)){
        if(used.has(dir))throw Error('补丁文件同时被用作父目录 · '+relative(p.directory,dir))
      }
    }
    return sources
  })
  const version=digest(Buffer.from(JSON.stringify([p,args.patch,changes])))
  return {project:p,edits,preview:{changes,version}}
}

export async function calculatePatch(args:PatchArgs,signal:AbortSignal,
  snapshots:(targets:Target[])=>Promise<(Snapshot|undefined)[]>){
  const patch=args?.patch
  if(typeof patch!=='string'||!patch.trim()||Object.keys(args).length!==1||!patch.isWellFormed()||
    patch.includes('\0')||Buffer.byteLength(patch)>1024*1024)throw Error('请提供 1 MiB 内的补丁原文')
  signal.throwIfAborted()
  const child=spawn(join(core,binary),['--patch-plan'],{windowsHide:true,stdio:['pipe','pipe','pipe'],timeout:30000})
  let failure=''
  child.on('error',e=>{failure=e.message})
  child.stdin.on('error',e=>{failure=e.message})
  child.stderr.on('data',b=>{failure=(failure+String(b)).slice(-500)})
  const kill=()=>child.kill()
  signal.addEventListener('abort',kill,{once:true})
  const lines=createInterface({input:child.stdout})
  const it=lines[Symbol.asyncIterator]()
  async function receive(){
    const line=await it.next()
    signal.throwIfAborted()
    if(line.done)throw Error(failure||'补丁处理进程中断或超时')
    const data=JSON.parse(line.value)
    if(data.error)throw Error(data.error)
    return data
  }
  try{
    child.stdin.write(JSON.stringify(patch)+'\n')
    const targets:Target[]=(await receive()).targets
    const sources=await snapshots(targets)
    if(sources.reduce((n,s)=>n+(s?.bytes??0),0)>16*1024*1024)throw Error('单份补丁的源文件总量超过 16 MiB')
    signal.throwIfAborted()
    child.stdin.end(JSON.stringify(sources.map(s=>s?.text))+'\n')
    const results:Result[]=(await receive()).changes
    const edits:Edit[]=[]
    const changes=targets.map((target,i)=>{
      const {path,to}=target,source=sources[i],{after,diff,same}=results[i]
      const text=after??undefined
      if(text!==undefined&&Buffer.byteLength(text)>maxBytes)throw Error('补丁结果超过 4 MiB · '+path)
      if(to!==null)edits.push({path:to,text},{path,before:source})
      else if(!same)edits.push({path,before:source,text})
      return {...target,before:source?.version,after:text===undefined?undefined:digest(Buffer.from(text)),diff}
    })
    return {changes,edits}
  }finally{
    signal.removeEventListener('abort',kill)
    lines.close()
    if(child.exitCode==null)kill()
  }
}

function remove(p:Project,path:string,version:string){
  verifyProject(p)
  const file=locate(p,path)
  if(loadText(file).version!==version)throw Error('文件已变化 · '+path)
  unlinkSync(file)
}

// Check the entire plan first. On I/O failure undo only versions we wrote ourselves.
export function commitPatch(plan:Plan,version:string){
  const {project:p,preview,edits}=plan
  if(version!==preview.version)throw Error('补丁或文件已变化，请重新预览')
  verifyProject(p)
  for(const {path,before,to} of preview.changes){
    if(snapshot(p,path,!before)?.version!==before)throw Error('文件已变化 · '+path)
    if(to!==null)snapshot(p,to,true)
  }
  const undo:{path:string,run:()=>void}[]=[]
  try{
    for(const {path,before,text} of edits){
      if(text===undefined){
        remove(p,path,before!.version)
        undo.push({path,run:()=>writeText(p,{path,text:before!.text})})
      }else{
        const folders=relative(p.directory,dirname(locate(p,path,'parents'))).split(sep).filter(Boolean)
        let parent=''
        for(const part of folders){
          parent=join(parent,part)
          const dir=locate(p,parent,true)
          if(!existsSync(dir)){
            mkdirSync(dir)
            const created=parent
            undo.push({path:created,run:()=>rmdirSync(locate(p,created))})
          }
        }
        const {version}=writeText(p,{path,text,version:before?.version})
        undo.push({path,run:()=>before?writeText(p,{path,version,text:before.text}):remove(p,path,version)})
      }
    }
  }catch(error){
    const residual:string[]=[]
    for(const entry of undo.reverse())try{entry.run()}catch{residual.push(entry.path)}
    const reason=error instanceof Error?error.message:String(error)
    throw Error(reason+(residual.length?'，无法恢复，请检查 '+residual.join('、'):undo.length?'，先前改动已撤回':''))
  }
  return applied(preview.changes)
}

export function applied(changes:PatchSummary[]){
  return {applied:true,changes:changes.map(({path,to,op,before,after})=>({path,to,op,changed:!!to||before!==after}))}
}
