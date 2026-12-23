import {cadence} from './cadence.ts'
import {stageFrame} from './theater/plan.ts'
import type {BoxCommand} from './sandbox/contract.ts'
import {period,type HeartInput,type StageHeart} from './heart.ts'
import type {HttpArgs} from './http.ts'
import type {SearchArgs} from './search.ts'
import {presets} from './store.ts'
import type {TerminalArgs} from './terminal.ts'
import {attachments,viewImage,type ImageArgs,type Upload} from './images.ts'
import {planPatch,commitPatch,type PatchArgs,type Preview} from './patch.ts'
import {files,type FileArgs} from './files.ts'
import {project,writeText,type WriteArgs} from './project.ts'
import type {Pause} from './segments.ts'
import {execution} from './execution.ts'
import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import {existsSync} from 'node:fs'
import {join} from 'node:path'
import type {Live, Mode, Model, Run, Scene, Status, Store} from './store.ts'
import {nextBatch,type Letter,type Source} from './letters.ts'

import {binary} from './entry.ts'
export type MindToolCommand={op:'mind_tool'}&import('./mind-tool.ts').PausedEdit
export type FileCommand={directory:string}&({op:'files',args:FileArgs}|{op:'write_file',args:WriteArgs})
export type PatchCommand={op:'apply_patch',directory:string,args:PatchArgs,version?:string}
export type ImageCommand={op:'view_image',directory:string,args:ImageArgs}
type RunCommand={op:'run',system?:string}&Omit<Run,'system'>
type ImageRun=RunCommand&{images:Upload[]}
export type TerminalCommand={op:'terminal',id?:string,directory?:string,args:TerminalArgs}
export type SearchCommand={op:'web_search',model?:string,session?:string,args:SearchArgs}
export type HttpCommand={op:'http_request',args:HttpArgs}
export type EnvironmentCommand={op:'environment',args:Parameters<Store['environmentFor']>[0]}&Parameters<Store['environmentFor']>[2]
export type HeartCommand={op:'select_context',name:string,thought:string,args:HeartInput}
export type SandboxCommand={op:'sandbox'}&BoxCommand
export type Command=SandboxCommand|MindToolCommand|HeartCommand|EnvironmentCommand|HttpCommand|SearchCommand|TerminalCommand|ImageCommand|ImageRun|FileCommand|PatchCommand|NormalCommand
type NormalCommand=
  | {op:'experiment',name:string,thought:string,on:boolean}
  | {op:'create',name:string,fields:Record<string,string>}
  | {op:'pause',id:string}
  | {op:'resume',id:string,after:number,steps:number,text?:string}
  | {op:'stop',id:string}
  | {op:'interact',id:string,entry:import('./interactions.ts').Entry}
  | {op:'input',id:string,token:string,text:string|null}
  | {op:'decide',id:string,token:string,allow:boolean}
  | {op:'clock_now'}
  | {op:'clock_wait',ms:number}
  | {op:'wake',id:string,token:string}
  | {op:'retry',id:string}
  | {op:'variant',id:string,system:string}
  | ({op:'send_letter',name:string}&Letter)
  | ({op:'receive_model',channels?:import('./store.ts').Channels}&Model)
  | {op:'system',scene:Scene,previous:string,text:string}
  | (RunCommand&{images?:never})

export type StageHooks=StageHeart&{
  branch?:(id:string,thought:string)=>void
  shared?:boolean
  perception?:()=>object
  send:(name:string,args:Letter,source:Source)=>import('./letters.ts').Envelope
  tool:(live:Live,args:unknown)=>unknown
  tick:()=>number
  finished:(id:string)=>void
}
export type WorkerFactory=typeof launch
function launch(core:string,args:string[],stageRoot?:string){
  return spawn(join(core,binary),args,{cwd:core,env:{...process.env,LINGYU_STAGE_ROOT:stageRoot},windowsHide:true,stdio:['pipe','pipe','pipe']})
}
export function actions(store:Store,core:string,workerFactory=launch,now=Date.now,stage?:StageHooks){
  type Job={live:Live,tools:ReturnType<typeof execution>,stop:()=>void,done:Promise<void>}
  const jobs=new Map<string,Job>()
  const boxes=stage?undefined:store.boxes
  const running=()=>Array.from(jobs.values(),j=>j.live)
  const {tick,occupied,gate,cancel,requested,branch}=cadence(store,now,running,start)
  let timer:NodeJS.Timeout|undefined,closing=false
  const clock=()=>new Date(now()).toISOString()
  function send(name:string,args:Letter,source:Source){
    return stage?stage.send(name,args,source):store.mail.send(name,args,source,now())
  }
  // The envelope is also the durable queue entry. A started action is never billed a second time.
  function drain(){
    if(closing||stage)return
    try{
      for(const letter of store.pending()){
        if(letter.due>now())continue
        try{start(store.receive(letter))}
        catch(error){console.error('无法启动收信',letter.id,error)}
      }
    }catch(error){console.error('无法读取待收信件',error)}
  }
  function schedule(){
    if(closing)return
    clearTimeout(timer)
    const at=now()
    timer=setTimeout(schedule,nextBatch(at)-at)
    timer.unref()
    store.enforce()
    drain()
    try{tick(at)}catch(e){console.error('刻度处理失败',e)}
  }
  function start(input:Model & {id:string,name:string,mode:Mode,after?:number,thought?:string}){
    const {id,name,mode}=input
    let pause:Pause|undefined
    const live:Live={id,name,mode,thought:input.thought??(mode==='letter'?id:'启蒙'),next:input.after?input.after+1:2,after:input.after,round:0,text:'',stopping:false}
    let worker:ReturnType<typeof launch>
    try{worker=workerFactory(core,['--workbench',id,input.model,input.effort],stage?store.root:undefined)}
    catch(e){
      store.finish(id,'failed',e instanceof Error?e.message:String(e))
      throw e
    }
    let deadline:NodeJS.Timeout|undefined,forced=false
    let error='',status:Status='done'
    const answer=(ack:unknown)=>worker.stdin.write(JSON.stringify(ack)+'\n')
    const tools=execution(store,live,clock,send,answer,()=>jobs.get(id)?.stop())
    function follow(thought:string){
      branch(live,thought)
      if(live.thought!==thought)stage?.branch?.(id,thought)
    }
    let lastScene:string|undefined
    const prepareHeart=stage?(line:string)=>{
      try{
        const {thought,round}=JSON.parse(line)
        if(round!==(live.round||live.after||0)+1)throw Error('剧场请求次序不一致')
        follow(thought)
        live.thought=thought
        const frame=stageFrame(store,live,stage.tick(),round)
        const scene=stage.perception&&JSON.stringify(stage.perception())
        answer({...frame,scene_update:round>1&&scene!==lastScene?scene:undefined})
        lastScene=scene
      }catch(e){answer({error:String(e)})}
    }:gate(live,answer)
    const lines=createInterface({input:worker.stdout})
    lines.on('line',line=>{
      if(line.startsWith('request=')){
        live.round=Number(line.slice(8));live.text=''
        try{requested(live)}catch(e){console.error('请求已保存，心中更新失败',live.id,e)}
      }
      if(line.startsWith('delta=')){
        try{live.text+=JSON.parse(line.slice(6))}catch{/* final receipt remains authoritative */}
      }
      if(line.startsWith('boundary=')){
        try{
          const {round,closing}=JSON.parse(line.slice(9))
          const value=store.takeInput(live,round,closing)
          worker.stdin.write(JSON.stringify({round,closing,value})+'\n')
        }catch(e){
          if(!live.stopping)console.error('无法读取排队输入',e)
          worker.stdin.write('{}\n')
        }
      }
      if(line.startsWith('heart='))prepareHeart(line.slice(6))
      if(line.startsWith('tool=')){
        const raw=line.slice(5)
        let req
        try{req=JSON.parse(raw)}catch{ /* execution reports malformed input */ }
        if(stage&&(req?.tool==='stage_action'||req?.tool==='speak')){
          const {tool,call,args}=req
          try{answer({tool,call,result:stage.tool(live,tool==='speak'?{op:tool,text:args?.text}:args)})}
          catch(e){answer({tool,call,result:{error:String(e)}})}
        }else if(req?.tool==='select_context'){
          const {tool,call,args}=req
          try{answer({tool,call,result:store.compose(live,args,stage?stage.tick()*period:now(),stage)})}
          catch(e){answer({tool,call,result:{error:String(e)}})}
        }else tools.request(raw)
      }
      if(line.startsWith('paused=')){
        try{
          const point:Pause=JSON.parse(line.slice(7))
          follow(point.thought)
          pause=point
          status='paused'
        }catch(e){status='failed';error='无法读取暂停点 '+String(e)}
      }
      if(line==='repeated input')status='repeated'
      if(line==='10 calls reached')status='limited'
    })
    worker.stdin.on('error',e=>{error=e.message})
    worker.stderr.setEncoding('utf8').on('data',str=>{error=(error+str).slice(-1000)})
    worker.on('error',e=>{error=e.message})
    const done=new Promise<void>(resolve=>worker.once('close',code=>{
      clearTimeout(deadline)
      tools.close()
      if(live.stopping)status='stopped'
      else if(code!==0)status='failed'
      try{
        store.finish(id,status,status==='failed'?error.trim()||'Core 意外退出':undefined,forced,pause,now())
      }catch(e){console.error('无法更新行动状态',id,e)}
      cancel(id)
      jobs.delete(id)
      resolve()
      if(stage)stage.finished(id)
      drain()
    }))
    jobs.set(id,{live,done,tools,stop(){
      if(live.stopping)return
      live.stopping=true
      const terminate=()=>{forced=worker.kill()}
      try{
        store.requestStop(live)
        tools.cancel()
        if(cancel(id))answer({error:'已停止'})
        deadline=setTimeout(terminate,2000)
      }catch(e){console.error('停止记录写入失败',e);terminate()}
    }})
    return id
  }
  const lifetime=new AbortController()
  async function patch(input:PatchCommand,signal:AbortSignal){
    const plan=await planPatch(project(input.directory),input.args,signal)
    const {preview}=plan
    signal.throwIfAborted()
    if(input.version===undefined)return preview
    if(input.version!==preview.version)throw Error('补丁或文件已变化，请重新预览')
    const log=(state:string)=>store.patchEvent(plan.project.directory,state,preview)
    log('prepared')
    try{commitPatch(plan,input.version)}
    catch(e){log('failed');throw e}
    try{log('applied')}catch{throw Error('补丁已落盘，完成记录写入失败，请核对文件')}
    return {...preview,applied:true}
  }
  function act(input:SandboxCommand,signal?:AbortSignal):ReturnType<Store['boxes']['act']>
  function act(input:MindToolCommand):ReturnType<Store['mindTool']>
  function act(input:HeartCommand):ReturnType<ReturnType<Store['space']>['apply']>
  function act(input:EnvironmentCommand,signal?:AbortSignal):ReturnType<Store['environmentFor']>
  function act(input:HttpCommand,signal?:AbortSignal):ReturnType<Store['http']['execute']>
  function act(input:SearchCommand,signal?:AbortSignal):ReturnType<Store['search']['execute']>
  function act(input:TerminalCommand,signal?:AbortSignal):ReturnType<Store['terminal']['execute']>
  function act(input:ImageCommand,signal?:AbortSignal):ReturnType<typeof viewImage>
  function act(input:ImageRun,signal?:AbortSignal):Promise<string>
  function act(input:PatchCommand,signal?:AbortSignal):Promise<Preview & {applied?:boolean}>
  function act(input:NormalCommand):string
  function act(input:FileCommand,signal?:AbortSignal):ReturnType<typeof files>|ReturnType<typeof writeText>
  function act(input:Command,signal?:AbortSignal){
    if(closing)throw Error('服务正在退出')
    const abort=signal?AbortSignal.any([signal,lifetime.signal]):lifetime.signal
    abort.throwIfAborted()
    const job='id' in input&&input.id?jobs.get(input.id):undefined
    switch(input.op){
      case 'sandbox':
        if(!boxes)throw Error('场次尚未接入沙箱')
        return boxes.act(input,abort)
      case 'mind_tool':return store.mindTool(input)
      case 'select_context':return store.space(input.name,input.thought).apply(input.args,now())
      case 'experiment':
        if(occupied(input.name,input.thought))throw Error('请在思维空闲时切换时序')
        return store.configureHeart(input.name,input.thought,input.on)
      case 'environment':return store.environmentFor(input.args,abort,input)
      case 'http_request':return store.http.execute(input.args,abort)
      case 'web_search':{
        const model=input.model??presets[0].model
        if(!presets.some(p=>p.model===model))throw Error('请检查搜索使用的模型')
        return store.search.execute(input.args,model,abort,input.session)
      }
      case 'terminal':{
        if(input.id&&input.directory)throw Error('请选择行动或独立启动目录')
        const scope=input.id&&input.args?.op==='start'?store.terminalScope(input.id):undefined
        const workspace=input.directory&&input.args?.op==='start'?project(input.directory):scope?.project
        return store.terminal.execute(input.args,abort,workspace,undefined,scope?.variables)
      }
      case 'view_image':return viewImage(project(input.directory),input.args,abort)
      case 'apply_patch':return patch(input,abort)
      case 'files':return files(project(input.directory),input.args,abort)
      case 'write_file':return writeText(project(input.directory),input.args)
      case 'create':return store.create(input.name,input.fields)
      case 'system':store.saveSystem(input.scene,input.previous,input.text);return input.scene
      case 'resume':
      case 'variant':
      case 'retry':
      case 'run':
        if(input.op==='run'&&input.mode==='first'?occupied(input.name,'启蒙'):input.op!=='resume'&&running().some(l=>l.mode==='trial'))throw Error('已有思维在运行')
        if(workerFactory===launch&&!existsSync(join(core,binary)))throw Error('找不到 Core 调用程序，请重新启动灵域')
        if(input.op==='resume')return start(store.resume(input.id,input.after,input.steps,input.text))
        if(input.op==='variant')return start(store.variant(input.id,input.system))
        if(input.op==='retry')return start(store.retry(input.id))
        const run={...input,system:input.system??store.systemFor('被唤醒')}
        if(input.images!==undefined){
          return attachments(input.images,abort).then(images=>{
            abort.throwIfAborted()
            if(input.mode==='first'?occupied(input.name,'启蒙'):running().some(l=>l.mode==='trial'))throw Error('已有思维在运行')
            return start({...run,after:0,id:store.prepare(run,undefined,images)})
          })
        }
        return start({...run,after:0,id:store.prepare(run)})
      case 'clock_now':return clock()
      case 'clock_wait':return store.timer.start(input.ms)
      case 'wake':
        if(input.id==='workbench')return store.timer.wake(input.token)
        if(!job||job.live.id!==input.id)throw Error('这次思维已不在运行')
        job.tools.wake(input.token)
        return input.id
      case 'send_letter':return send(input.name,input,{web:true}).id
      case 'receive_model':store.configure(input);return input.model
      case 'interact':return store.interact(input.id,input.entry,job?.live)
      case 'input':
        if(!job||job.live.id!==input.id)throw Error('这次思维已不在运行')
        job.tools.input(input.token,input.text)
        return input.id
      case 'decide':
        if(!job||job.live.id!==input.id)throw Error('这次思维已不在运行')
        job.tools.decide(input.token,input.allow)
        return input.id
      case 'pause':
        if(!job||job.live.id!==input.id)throw Error('这次思维已不在运行')
        store.requestPause(job.live)
        return input.id
      case 'stop':
        if(!job||job.live.id!==input.id)throw Error('这次思维已不在运行')
        job.stop()
        return input.id
      default:throw Error('未知操作')
    }
  }
  return {act,start,schedule,running,active:(id?:string)=>id?jobs.get(id)?.live:running()[0],async close(){
    closing=true
    lifetime.abort()
    store.timer.close()
    clearTimeout(timer)
    for(const job of jobs.values())job.stop()
    const resources=stage?.shared?[]:[store.terminal.close(),store.search.drain(),store.http.drain()]
    await Promise.all([...Array.from(jobs.values(),j=>j.done),...resources,boxes?.close().catch(e=>console.error('沙箱停机状态待核对',e))])
  }}
}
