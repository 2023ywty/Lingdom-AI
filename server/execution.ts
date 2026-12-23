import {validateQuestion,type Question} from './interactions.ts'
import type {EnvironmentArgs} from './environment.ts'
import type {HttpArgs} from './http.ts'
import type {SearchArgs} from './search.ts'
import type {TerminalArgs} from './terminal.ts'
import {planPatch,commitPatch,type PatchArgs,type Plan} from './patch.ts'
import {viewImage,type ImageArgs} from './images.ts'
import {files,type FileArgs} from './files.ts'
import {writeText,type WriteArgs} from './project.ts'
import {task,type Handler} from './task.ts'
import {randomUUID} from 'node:crypto'
import {clockWait,duration} from './clock.ts'
import {hostTools,type Live,type Store} from './store.ts'
import type {Letter,Source,Envelope} from './letters.ts'

type Request={call:string}&({tool:'environment',args:EnvironmentArgs}|{tool:'http_request',args:HttpArgs}|{tool:'web_search',args:SearchArgs}|{tool:'terminal',args:TerminalArgs}|{tool:'view_image',args:ImageArgs}|{tool:'apply_patch',args:PatchArgs}|{tool:'files',args:FileArgs}|{tool:'write_file',args:WriteArgs}|{tool:'clock_wait',args:{ms:number}}|{tool:'request_input',args:Question}|{tool:'notify',args:{text:string}}|{tool:'send_letter',args:Letter}|{tool:'clock_now',args:Record<string,never>})
type Decision='allowed'|'denied'|'cancelled'|'expired'|'closed'

// The worker waits for one matching reply. Bind each decision to that exact invocation.
export function execution(store:Store,live:Live,clock:()=>string,
  send:(name:string,args:Letter,source:Source)=>Envelope,reply:(ack:unknown)=>void,stop:()=>void){
  let finish:((state:Decision)=>void)|undefined
  let waiting:ReturnType<typeof clockWait>|undefined
  let submit:((text:string|null)=>void)|undefined
  function request(line:string){
    let r:Request
    try{
      r=JSON.parse(line)
    }catch{return reply({error:'无效的工具请求'})}
    invoke(r,reply)
  }
  // Programmatic callers use the same declaration, actor and per-call checks as worker RPC.
  function invoke(r:Request,receive:(ack:unknown)=>void){
    if(typeof r?.call!=='string'||!r.call.trim()||!hostTools.includes(r.tool))
      return receive({error:'无效的工具请求'})
    const {call,tool,args}=structuredClone(r)
    const answer=(result:unknown)=>receive({call,tool,result})
    const fail=(e:unknown)=>answer({...(tool==='send_letter'?{sent:false}:{}),error:e instanceof Error?e.message:String(e)})
    const check=()=>store.authorize(live,tool,tool==='send_letter'?args.to:undefined)
    function rejectExpired({expires,confirm}:ReturnType<typeof check>){
      if(Date.now()<expires)return false
      stop()
      if(confirm||tool==='request_input'){
        const question=!confirm&&tool==='request_input'?args.question:undefined
        store.toolEvent(live,{call,tool,args,expires,question,token:randomUUID()},'expired')
      }
      fail('本次调用已超时')
      return true
    }
    function runTask<T>(handler:Handler<T>,expires:number,done:(value:T)=>void=answer){
      let settled=false
      const job=task(handler,question=>{
        const p={call,tool,args,token:randomUUID(),expires,question,options:tool==='request_input'?args.options:undefined}
        store.toolEvent(live,p,'waiting')
        live.pending=p
      })
      const timer=setTimeout(expire,Math.max(0,expires-Date.now()))
      function clear(){
        settled=true
        clearTimeout(timer)
        delete live.pending
        finish=submit=waiting=undefined
      }
      finish=state=>{
        const p=live.pending
        clear()
        job.cancel(Error('本次调用已取消'))
        try{if(p)store.toolEvent(live,p,state)}
        catch(e){console.error('无法写入交互结束记录',e)}
        if(state!=='closed')fail('本次调用已取消')
      }
      submit=text=>{
        check()
        store.toolEvent(live,live.pending!,text===null?'skipped':'answered')
        delete live.pending
        if(text===null){clear();job.cancel(Error('已跳过'));fail('已跳过本次问题')}
        else job.input(text)
      }
      function settle(deliver:()=>void){
        if(settled)return
        if(Date.now()>=expires)return expire()
        clear()
        try{deliver()}catch(e){fail(e)}
      }
      job.done.then(result=>settle(()=>done(result)),e=>settle(()=>fail(e)))
    }
    function execute(grant:ReturnType<typeof check>,plan?:Plan){
      if(rejectExpired(grant))return
      const {expires,workspace,target}=grant
      if(target&&(tool==='files'||tool==='view_image'||tool==='write_file'||tool==='apply_patch'||
          tool==='terminal'||tool==='environment'||tool==='http_request')){
        return runTask(async({signal})=>{
          const result=await store.boxes.tool({id:target.id,do:'tool',tool,args,scope:grant.scope},
            {actor:live.name,show:target.show,run:live.id,call},signal)
          if(tool==='environment'&&result.scope){
            store.saveBoxScope(live,result.scope)
            delete result.scope
          }
          return result
        },expires)
      }
      if(tool==='apply_patch'){
        if(!plan||!workspace||workspace.identity!==plan.project.identity||workspace.directory!==plan.project.directory)
          throw Error('补丁工作目录或授权已失效')
        return answer(commitPatch(plan,plan.preview.version))
      }
      if(tool==='files'||tool==='view_image'||tool==='write_file'){
        if(!workspace)throw Error('工作目录授权已失效')
        if(tool==='view_image')return runTask(({signal})=>viewImage(workspace,args,signal),expires)
        if(tool==='write_file')return answer(writeText(workspace,args))
        return runTask(async({signal})=>{
          if(args.op==='watch')live.watch={path:args.path??'.',ms:args.ms??5000}
          try{return await files(workspace,args,signal,expires)}
          finally{delete live.watch}
        },expires)
      }
      if(tool==='environment')return runTask(({signal})=>store.environmentFor(args,signal,{id:live.id},{live,call}),expires)
      if(tool==='http_request')return runTask(async({signal})=>{
        live.communicating=true
        try{return await store.http.execute(args,signal,{run:live.id,round:live.round,call})}
        finally{delete live.communicating}
      },expires)
      if(tool==='web_search')return runTask(async({signal})=>{
        live.searching=true
        try{return await store.search.execute(args,grant.model,signal,grant.thread??live.id,
          {run:live.id,round:live.round,call})}
        finally{delete live.searching}
      },expires)
      if(tool==='terminal')return runTask(({signal})=>store.terminal.execute(args,signal,workspace,
        {run:live.id,name:live.name,round:live.round,call},grant.variables),expires)
      if(tool==='clock_now')return answer({utc:clock()})
      if(tool==='clock_wait')return runTask(async({signal})=>{
        const timer=clockWait(args.ms,expires)
        waiting=timer
        signal.addEventListener('abort',timer.cancel,{once:true})
        const p={call,tool,args,token:timer.token,expires,wait:timer.timing}
        try{
          store.toolEvent(live,p,'waiting')
          live.pending=p
          const result=await timer.done
          if(!signal.aborted)store.toolEvent(live,p,result.reason)
          return result
        }finally{timer.cancel()}
      },expires)
      if(tool==='notify')return answer({id:store.interact(live.id,{kind:'notify',text:args.text},live,call)})
      if(tool==='request_input'&&args.async)return answer({question_id:store.interact(live.id,
        {kind:'question',question:args.question,options:args.options},live,call)})
      if(tool==='request_input')return runTask(async({ask})=>({text:await ask(args.question)}),expires)
      const letter=send(live.name,args,{run:live.id,call})
      answer({sent:true,id:letter.id,to:letter.to,link:letter.link,due:letter.due})
    }
    function offer(grant:ReturnType<typeof check>,plan?:Plan){
      const {confirm,expires}=grant
      if(plan)store.patchEvent(plan.project.directory,'preview',plan.preview,live,call)
      if(!confirm)return execute(grant,plan)
      const pending={tool,call,args,preview:plan?.preview,token:randomUUID(),expires}
      store.toolEvent(live,pending,'waiting')
      live.pending=pending
      const timer=setTimeout(expire,Math.max(0,expires-Date.now()))
      finish=state=>{
        clearTimeout(timer)
        finish=undefined
        delete live.pending
        try{
          store.toolEvent(live,pending,state)
          if(state==='closed')return
          if(state!=='allowed')return fail(state==='denied'?'本次调用未获允许':'本次调用已取消')
          execute(check(),plan)
        }catch(e){if(state!=='closed')fail(e)}
      }
    }
    try{
      if(finish)throw Error('上一条工具请求仍在等待处理')
      if(!args||typeof args!=='object'||Array.isArray(args)||
        (tool==='notify'&&(Object.keys(args).length!==1||typeof args.text!=='string'||!args.text.trim()))||
        (tool==='clock_now'&&Object.keys(args).length))throw Error('无效的工具参数')
      if(tool==='request_input')validateQuestion(args)
      const grant=check(),{expires}=grant
      if(rejectExpired(grant))return
      if(tool==='clock_wait'){
        if(Object.keys(args).length!==1)throw Error('只接受 ms 参数')
        duration(args.ms)
      }
      if(tool==='apply_patch'&&!grant.target){
        const p=grant.workspace
        if(!p)throw Error('没有可用的工作目录')
        return runTask(({signal})=>planPatch(p,args,signal),expires,plan=>offer(check(),plan))
      }
      offer(grant)
    }catch(e){fail(e)}
  }
  function expire(){
    if(!finish)return
    // Block the next inference before releasing the worker from its synchronous read.
    const complete=finish
    finish=undefined
    stop()
    complete('expired')
  }
  function decide(token:string,allow:boolean){
    const p=live.pending
    if(!finish||submit||!p||live.stopping||token!==p.token||typeof allow!=='boolean')throw Error('确认请求无效或已经处理')
    if(Date.now()>=p.expires){expire();throw Error('确认已超时')}
    finish(allow?'allowed':'denied')
  }
  function input(token:string,text:string|null){
    const p=live.pending
    if(!submit||!p?.question||live.stopping||token!==p.token)throw Error('输入请求无效或已经处理')
    if(Date.now()>=p.expires){expire();throw Error('答复已超时')}
    if(text!==null&&(typeof text!=='string'||!text.trim()))throw Error('请填写答复或跳过')
    submit(text)
  }
  function wake(token:string){
    const p=live.pending
    if(!waiting||!p?.wait||live.stopping||token!==p.token)throw Error('等待标识无效或已经结束')
    if(Date.now()>=p.expires){expire();throw Error('本轮已超时')}
    waiting.wake(token)
  }
  return {request,invoke,input,decide,wake,cancel:()=>finish?.('cancelled'),close:()=>finish?.('closed')}
}
