import {existsSync} from 'node:fs'
import {arch,platform,release,version} from 'node:os'
import {isAbsolute,join} from 'node:path'
import {setTimeout as sleep} from 'node:timers/promises'
import {devices,shell} from './devices.ts'
import {project,verifyProject,type Project} from './project.ts'
import type {HostTool,ToolAccess,ToolMode} from './store.ts'

type Variable={name:string,value?:string}
export type Change={op:'change',directory?:string,variables?:Variable[]}
export type EnvironmentArgs=Change|{op:'status'}|{op:'devices'}|{op:'variables',names?:string[],all?:boolean}|{op:'wait',directory:string,ms?:number}
type Files=Pick<ToolAccess,'files'|'write_file'|'apply_patch'|'view_image'>
type Event={at:number,round:number,call?:string,before?:string,directory?:string,variables?:Variable[]}
export type Environment={opening?:{project?:Project,toolAccess?:ToolAccess},onAttach?:Files,attachedAfter?:number,overrides?:Record<string,string>,changes?:Event[]}
export type Scope={project?:Project,environment?:Environment,toolAccess?:ToolAccess,confirmTools?:HostTool[]}
export const defaultDirectory=(root:string)=>join(root,'终端','工作区')
export function fileModes(files:ToolMode,write_file:ToolMode):Files{
  return {files,view_image:files,write_file,apply_patch:write_file}
}
function variableName(name:string){
  if(typeof name!=='string'||!name.trim()||/[\0=]/.test(name)||!name.isWellFormed())throw Error('环境变量名无效')
  return name.toUpperCase()
}
function values(overrides:Record<string,string>={},base:NodeJS.ProcessEnv=process.env){
  const map=new Map<string,Variable>()
  for(const [name,value] of [...Object.entries(base),...Object.entries(overrides)])map.set(name.toUpperCase(),{name,value})
  return map
}
function update(overrides:Record<string,string>|undefined,edits:Variable[]){
  if(!Array.isArray(edits))throw Error('环境变量修改须为数组')
  const map=values(overrides,{}),seen=new Set<string>()
  for(const item of edits){
    const k=variableName(item?.name)
    if(seen.has(k)||Object.keys(item).some(x=>!['name','value'].includes(x)))throw Error('请检查重复的变量名或多余字段')
    seen.add(k)
    if(item.value===undefined)map.delete(k)
    else{
      if(typeof item.value!=='string'||item.value.includes('\0')||!item.value.isWellFormed())throw Error('环境变量值无效')
      map.set(k,item)
    }
  }
  return Object.fromEntries(Array.from(map.values(),v=>[v.name,v.value!]))
}

const options={status:[],devices:[],variables:['names','all'],wait:['directory','ms'],change:['directory','variables']}
export async function environment(root:string,args:EnvironmentArgs,signal:AbortSignal,scope:Scope={},
  change?:(args:Change)=>ReturnType<typeof modify>,visible?:string[]){
  signal.throwIfAborted()
  if(!args||typeof args.op!=='string'||!Object.hasOwn(options,args.op)||
    Object.keys(args).some(k=>!['op',...options[args.op]].includes(k)))throw Error('无效的环境操作或参数')
  const {project:workspace,environment:env}=scope
  switch(args.op){
    case 'change':
      if(!change)throw Error('请在行动的暂停点修改环境')
      return change(args)
    case 'status':{
      let projectError:string|undefined
      if(workspace)try{verifyProject(workspace)}catch(e){projectError=(e as Error).message}
      return {op:args.op,at:Date.now(),onAttach:!workspace&&scope.toolAccess?env?.onAttach??fileModes('initial','initial'):undefined,os:{platform:platform(),version:version(),release:release(),arch:arch()},
        node:process.version,shell,shellAvailable:existsSync(shell),project:workspace?.directory??null,projectError,
        terminalDirectory:workspace?.directory??defaultDirectory(root),terminalUser:'服务当前 Windows 用户',
        toolAccess:scope.toolAccess,confirmTools:scope.confirmTools,visible,
        overridden:Object.keys(env?.overrides??{}),revision:env?.changes?.length??0}
    }
    case 'devices':return {op:args.op,at:Date.now(),...await devices(signal)}
    case 'variables':{
      const {names,all}=args
      if(all!==undefined&&typeof all!=='boolean'||names!==undefined&&(!Array.isArray(names)||all))throw Error('请传变量名数组或 all=true')
      const vars=values(env?.overrides)
      if(!all&&!names)return {op:args.op,names:Array.from(vars.values(),v=>v.name).sort()}
      return {op:args.op,variables:all?[...vars.values()]:names!.map(name=>vars.get(variableName(name))??{name,missing:true})}
    }
    case 'wait':{
      const {directory,ms=5000}=args
      if(typeof directory!=='string'||!isAbsolute(directory)||!Number.isInteger(ms)||ms<0||ms>30000)
        throw Error('请提供项目绝对目录和 0 至 30000 毫秒等待时间')
      const start=Date.now()
      while(true){
        signal.throwIfAborted()
        try{return {op:args.op,ready:true,directory:project(directory).directory,elapsed:Date.now()-start}}
        catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e}
        const elapsed=Date.now()-start
        if(elapsed>=ms)return {op:args.op,ready:false,directory,elapsed}
        await sleep(Math.min(150,ms-elapsed),undefined,{signal})
      }
    }
  }
}

// All validation precedes the single action-file replacement made by the caller.
export function modify(scope:Scope,args:Change,round:number,call?:string){
  if(args.directory===undefined&&!args.variables?.length)throw Error('请提供新目录或要修改的变量')
  const current=scope.environment??{}
  const next=args.directory===undefined?scope.project:project(args.directory)
  const overrides=update(current.overrides,args.variables??[])
  const activated=!scope.project&&next?current.onAttach??fileModes('initial','initial'):undefined
  const event={at:Date.now(),round,call,before:scope.project?.directory,directory:next?.directory,variables:args.variables}
  const changes=[...current.changes??[],event]
  const opening=current.opening??{project:scope.project,toolAccess:scope.toolAccess&&{...scope.toolAccess}}
  scope.project=next
  if(activated&&scope.toolAccess)Object.assign(scope.toolAccess,activated)
  scope.environment={...current,opening,changes,overrides,attachedAfter:activated?round:current.attachedAfter}
  return {op:args.op,directory:next?.directory??null,overridden:Object.keys(overrides),activated,revision:changes.length}
}
