import {execFile} from 'node:child_process'
import {appendFileSync,existsSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import {binary,core} from './entry.ts'
import type {Request,ToolAccess} from './store.ts'
import type {Envelope} from './letters.ts'

const methods=['inspect_context','trace_back','revise_context','discover','examine','load'] as const
export type PausedEdit={id:string,after:number,tool:typeof methods[number],args:Record<string,unknown>,version?:string}
export function letterIncluded(r:Request,path:string){
  if(r.keys?.includes(path))return true
  const calls=new Set(r.input?.filter(i=>i.type==='function_call'&&i.namespace==='correspondence'&&i.name==='read_letters').map(i=>i.call_id))
  return !!calls.size&&r.input.some(i=>{
    if(i.type!=='function_call_output'||!calls.has(i.call_id)||typeof i.output!=='string')return false
    try{return JSON.parse(i.output).结果?.some(x=>x.地址===path&&typeof x.正文==='string')}catch{return false}
  })
}

// A local Core subcommand with no authentication, transport, or inference.
function invoke(payload:object){
  return new Promise<{result:any,parts?:unknown[],error?:string}>((resolve,reject)=>{
    const worker=execFile(join(core,binary),['--mind-tool'],{cwd:core,windowsHide:true,timeout:30000,maxBuffer:128*1024*1024},(error,text)=>{
      if(error)return reject(Error('构思进程不可用，请检查 Core 版本'))
      try{resolve(JSON.parse(text))}catch{reject(Error('构思进程返回格式无效'))}
    })
    worker.stdin!.on('error',reject).end(JSON.stringify(payload))
  })
}
export async function editPause(command:PausedEdit,dir:string,thought:string,version:string,
  spec:{people:string[],toolAccess?:Partial<ToolAccess>,letterInSystem?:boolean},letter:(Envelope&{body:string})|undefined,
  verify:()=>void,commit:()=>string,put:(file:string,text:string)=>void){
  const {after,tool,args}=command
  if(!methods.includes(tool))throw Error('暂停时不支持此操作')
  const write=tool==='load'||tool==='revise_context'
  if((write||command.version!==undefined)&&command.version!==version)throw Error('暂停点版本已变化，请刷新')
  const file=join(thought,'脑海.json'),images=join(dir,'图像.json')
  const request=JSON.parse(readFileSync(join(dir,'请求-'+String(after).padStart(2,'0')+'.json'),'utf8'))
  const access={...spec.toolAccess}
  if(!request.modalities?.includes('image'))access.view_image='off'
  const answer=await invoke({thought,tool,args,access,people:spec.people,letter,inSystem:spec.letterInSystem,
    images:existsSync(images)?JSON.parse(readFileSync(images,'utf8')):[]})
  if(answer.error)throw Error(answer.error)
  verify()
  if(write){
    if(!Array.isArray(answer.parts))throw Error('未返回修改后的材料')
    const before=readFileSync(file,'utf8')
    const log=(phase:string)=>appendFileSync(join(dir,'构思.jsonl'),JSON.stringify({round:after,at:Date.now(),event:['mind_tool',tool,phase,args,answer.result,version]})+'\n')
    log('prepared')
    put(file,JSON.stringify({...JSON.parse(before),parts:answer.parts}))
    try{version=commit()}catch(e){put(file,before);throw e}
    try{log('applied')}catch{throw Error('已修改暂停点，完成记录写入失败，请刷新核对')}
  }
  return {version,result:answer.result}
}
