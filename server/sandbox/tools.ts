import {applied,calculatePatch,type PatchArgs} from '../patch.ts'
import {digest} from '../project.ts'
import {attachments} from '../images.ts'
import type {BoxOps} from './contract.ts'
import {inside} from './docker.ts'

export type GuestCall=BoxOps['tool'][0]&{do:'tool'}

// The Core helper receives only text snapshots. It never resolves a sandbox path on Windows.
export async function invoke(cid:string,{tool,args,scope}:GuestCall,signal:AbortSignal){
  if(tool==='apply_patch'){
    const {changes,edits}=await calculatePatch(args as PatchArgs,signal,async targets=>{
      const paths=targets.flatMap(({path,to})=>to===null?[path]:[path,to])
      if(new Set(paths).size!==paths.length)throw Error('补丁包含重复路径')
      const request={do:'snapshot',paths,scope}
      const snapshots:{path:string,text:string|null}[]=await inside(cid,request,signal)
      const before=new Map(snapshots.map(s=>[s.path,s.text]))
      return targets.map(({op,path,to})=>{
        if(to!==null&&before.get(to)!==null)throw Error('移动目标已存在 · '+to)
        const text=before.get(path)
        if(text===undefined)throw Error('没有收到文件快照 · '+path)
        if(op==='add'&&text!==null)throw Error('目标已存在 · '+path)
        if(text===null){
          if(op!=='add')throw Error('文件不存在 · '+path)
          return
        }
        const bytes=Buffer.from(text)
        return {text,version:digest(bytes),bytes:bytes.length}
      })
    })
    const files=edits.map(({path,before,text})=>({path,before:before?.text??null,after:text??null}))
    const request={do:'commit',files,scope}
    if(!(await inside(cid,request,signal))?.applied)throw Error('补丁回执不完整，请检查文件')
    return applied(changes)
  }
  const request={do:'tool',tool,args,scope}
  const result=await inside(cid,request,signal)
  if(tool==='view_image'){
    const [image]=await attachments([{url:result.url,detail:result.detail,send:false}],signal)
    return {...image,path:result.path}
  }
  return result
}
