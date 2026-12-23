import {publishDirectory} from './publish.ts'
import {chmodSync,copyFileSync,existsSync,mkdirSync,mkdtempSync,rmSync,lstatSync,readFileSync,readdirSync} from 'node:fs'
import {join} from 'node:path'
import type {Entry,Receipt,Request} from './store.ts'

// Files are indexed by their real round numbers, including an incomplete final round.
export const actionLogs=['授权.jsonl','交互.jsonl','补丁.jsonl','构思.jsonl'] as const
const document=(file:string)=>actionLogs.some(log=>log===file)||/^(?:行动\.json|原点\.md|系统提示词\.txt|图像\.json|停止\.json|暂停-\d+\.json|(?:请求|回执)-\d+\.json|事件-\d+\.jsonl)$/.test(file)
const roundFile=/^(请求|回执|事件)-(\d+)\./
export type Trail={id:string,files:string[],rounds:{round:number,request?:string,receipt?:string,events?:string}[]}
export type FinishedAction={status:string,ended:number,trail:Trail,last:{round:number,thought:string,output:Entry[]}}

// Publish complete, independent copies once. Later inbox edits cannot rewrite history.
export function saveExperience(base:string,id:string,dir:string){
  const root=join(base,'经历'),dest=join(root,id)
  if(!existsSync(root))mkdirSync(root)
  if(!lstatSync(root).isDirectory())throw Error('经历目录无效')
  if(existsSync(dest))return
  const stage=mkdtempSync(join(root,'.new-'))
  try{
    for(const entry of readdirSync(dir,{withFileTypes:true})){
      if(!entry.isFile()||!document(entry.name))continue
      const file=join(stage,entry.name)
      copyFileSync(join(dir,entry.name),file)
      chmodSync(file,0o444)
    }
    publishDirectory(stage,dest)
  }finally{if(existsSync(stage))rmSync(stage,{recursive:true,force:true})}
}

export function actionTrail(id:string,dir:string):Trail{
  const rounds=new Map<number,Trail['rounds'][number]>()
  const files:string[]=[]
  for(const item of readdirSync(dir,{withFileTypes:true})){
    if(!item.isFile()||!document(item.name))continue
    const link='行动/'+id+'/'+item.name
    const match=roundFile.exec(item.name)
    if(!match){files.push(link);continue}
    const round=Number(match[2])
    const entry=rounds.get(round)??{round}
    const key=match[1]==='请求'?'request':match[1]==='回执'?'receipt':'events'
    entry[key]=link
    rounds.set(round,entry)
  }
  return {id,files:files.sort(),rounds:Array.from(rounds.values()).sort((a,b)=>a.round-b.round)}
}

export function readActionFile(dir:string,file:string){
  if(!document(file))throw Error('行动脉络中没有这份文件')
  const p=join(dir,file)
  if(!lstatSync(p).isFile())throw Error('行动记录不可用')
  return readFileSync(p,'utf8')
}

export function finishedAction(id:string,dir:string,status:string,ended:number):FinishedAction|undefined{
  const trail=actionTrail(id,dir)
  const last=trail.rounds.findLast(r=>r.receipt)
  if(!last?.request||!last.receipt)return
  const request:Request=JSON.parse(readActionFile(dir,last.request.split('/')[2]))
  const receipt:Receipt=JSON.parse(readActionFile(dir,last.receipt.split('/')[2]))
  // The original receipt also carries transport metadata and opaque encrypted state.
  // Keep those bytes in the source file, out of the text fed to the next model.
  const output=receipt.items.map((item:Entry & {encrypted_content?:unknown,internal_chat_message_metadata_passthrough?:unknown})=>{
    const {encrypted_content,internal_chat_message_metadata_passthrough,...visible}=item
    return visible
  })
  return {status,ended,trail,last:{round:last.round,thought:request.thought,output}}
}
