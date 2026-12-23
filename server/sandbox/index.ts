import {appendFileSync,existsSync,mkdirSync,readdirSync,readFileSync,writeFileSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {join} from 'node:path'
import {docker,image,inside,inventory,provision,running} from './docker.ts'
import {invoke,type GuestCall} from './tools.ts'
import {seed} from './source.ts'
import {guestTools,type BoxCommand,type BoxEvent,type BoxInfo,type BoxList,type BoxSource} from './contract.ts'

type Saved=Omit<BoxInfo,'status'>&{cid:string}
const valid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/
const message=(e:unknown)=>e instanceof Error?e.message:String(e)
function view({cid,...info}:Saved,state?:string):BoxInfo{
  return {...info,status:state==='running'?'running':!state?'missing':state==='exited'||state==='created'?'stopped':'offline'}
}

export function sandbox(root:string,assets:string){
  const dir=join(root,'沙箱')
  const pending=new Set<Promise<unknown>>(),changing=new Set<string>()
  const writes=new Map<string,Promise<unknown>>()
  const listeners=new Set<(id:string)=>void>()
  function onStop(listener:(id:string)=>void){
    listeners.add(listener)
    return ()=>listeners.delete(listener)
  }
  function stopped(id:string){for(const listener of listeners)listener(id)}
  const shutdown=new AbortController()
  const folder=(id:string)=>{
    if(typeof id!=='string'||!valid.test(id))throw Error('无效的沙箱编号')
    return join(dir,id)
  }
  function load(id:string):Saved{
    const path=join(folder(id),'环境.json')
    if(!existsSync(path))throw Error('沙箱记录不存在')
    const info:Saved=JSON.parse(readFileSync(path,'utf8'))
    if(info.id!==id||!/^[0-9a-f]{64}$/.test(info.cid))throw Error('沙箱记录不完整')
    return info
  }
  function all(){
    return (existsSync(dir)?readdirSync(dir):[]).filter(id=>valid.test(id)&&existsSync(join(dir,id,'环境.json')))
      .map(load).sort((a,b)=>b.created-a.created)
  }
  async function list():Promise<BoxList>{
    const saved=all()
    const engine='Docker Desktop · Linux'
    try{
      const [states,installed]=await Promise.all([inventory(),docker(['image','inspect','--format','{{.Os}}',image]).then(os=>os==='linux',()=>false)])
      return {boxes:saved.map(b=>view(b,states.get(b.cid))),engine,image,installed}
    }catch(e){
      return {boxes:saved.map(b=>view(b,'offline')),engine,image,installed:false,error:'请检查 Docker Desktop 是否已启动 · '+message(e)}
    }
  }
  const log=(id:string)=>join(folder(id),'操作.jsonl')
  function record(id:string,event:BoxEvent){
    appendFileSync(log(id),JSON.stringify(event)+'\n')
  }
  async function create(name:string){
    if(typeof name!=='string'||!name.trim()||name.length>80||/[\x00-\x1f]/.test(name))throw Error('请填写 1 到 80 字的沙箱名称')
    const id=randomUUID(),base=folder(id),created=Date.now()
    const {files,baseline,bytes}=seed(assets)
    const cid=await provision(id)
    const info={cid,id,name:name.trim(),created,files:files.length,bytes,image}
    try{
      // Root only initializes the empty Docker volume. All files and commands use the node account.
      await docker(['exec','--user','0',cid,'chmod','1777','/workspace'])
      const request={do:'seed',files}
      if(await inside(cid,request)!==files.length)throw Error('副本写入不完整')
      mkdirSync(base,{recursive:true})
      writeFileSync(join(base,'起点.json'),JSON.stringify(baseline),{flag:'wx'})
      record(id,{at:created,do:'create',ms:Date.now()-created})
      writeFileSync(join(base,'环境.json'),JSON.stringify(info),{flag:'wx'})
      return view(info,'running')
    }catch(e){
      // Only this failed, unpublished instance and its anonymous volume.
      await docker(['rm','-f','-v',cid]).catch(err=>console.error('未能清理新建失败的沙箱',id,err))
      throw e
    }
  }
  function binding(id:string){
    return {id,name:load(id).name}
  }
  function requireRunning(id:string){
    if(changing.has(id)||!running(load(id).cid,id))throw Error('本场沙箱未就绪，请先启动绑定的沙箱')
  }
  async function run(input:BoxCommand|GuestCall,signal?:AbortSignal,source?:BoxSource|{show:string}){
    if(input.do==='list')return list()
    if(input.do==='create')return create(input.name)
    const {id}=input,box=load(id),{cid}=box
    if(input.do==='history'){
      const rows:BoxEvent[]=readFileSync(log(id),'utf8').trimEnd().split('\n').slice(-150).map(line=>JSON.parse(line))
      return rows.reverse()
    }
    if(input.do==='receipt'){
      if(typeof input.receipt!=='string'||!/^\d{13}-[a-f0-9-]{36}$/.test(input.receipt))throw Error('无效的沙箱回执编号')
      return JSON.parse(readFileSync(join(folder(id),input.receipt+'.json'),'utf8'))
    }
    const at=Date.now()
    const event:BoxEvent={at,do:input.do,...source}
    if(input.do==='tool'){
      if(!guestTools.includes(input.tool)||
          !input.args||typeof input.args!=='object'||Array.isArray(input.args))throw Error('未知沙箱工具或参数无效')
      if(!source)event.actor='手动'
      const args=input.args
      event.do=input.tool==='terminal'?'exec':input.tool
      if(typeof args.op==='string')event.operation=args.op
      if(input.tool==='terminal'&&typeof args.command==='string')event.command=args.command
      if(input.scope&&typeof input.scope.directory==='string')event.directory=input.scope.directory
      const path=args.path??args.directory
      if(typeof path==='string')event.path=path
    }else{
      if('path' in input)event.path=input.path
      if(input.do==='exec')event.command=input.command
    }
    const exclusive=input.do==='start'||input.do==='stop'
    if(changing.has(id))throw Error('沙箱正在切换状态，请稍后重试')
    if(exclusive)changing.add(id)
    try{
      if(input.do==='stop')stopped(id)
      const state=(await inventory().catch(e=>{stopped(id);throw e})).get(cid)
      if(state!=='running'&&!exclusive)stopped(id)
      if(!state)throw Error('原容器已不在本机，请核对 Docker Desktop')
      if(input.do==='start'){
        if(state!=='running')await docker(['start',cid])
        return view(box,'running')
      }
      if(input.do==='stop'){
        if(state!=='exited')await docker(['stop','-t','2',cid])
        return view(box,'exited')
      }
      if(state!=='running')throw Error('沙箱未运行，请先启动')
      if(!['files','read','write','exec','changes','tool'].includes(input.do))throw Error('未知沙箱操作')
      const request=input.do==='changes'?{do:'changes',baseline:JSON.parse(readFileSync(join(folder(id),'起点.json'),'utf8'))}:input
      // Browser disconnects cannot retract a command already handed to the container.
      signal?.throwIfAborted()
      const changesWorkspace=input.do==='exec'||input.do==='write'||input.do==='tool'&&['terminal','write_file','apply_patch','http_request'].includes(input.tool)
      const abort=changesWorkspace?shutdown.signal:signal
      const operation=input.do==='tool'?invoke(cid,input,abort??shutdown.signal):inside(cid,request,abort)
      const result=await operation.catch(e=>{
        if(source&&/not running|no such container|is restarting|is paused/i.test(message(e)))stopped(id)
        if(changesWorkspace)throw Error('未取得完整回执，操作可能已经生效。'+message(e))
        throw e
      })
      if(event.do==='exec'){
        if(!Number.isInteger(result.exit)||typeof result.stdout!=='string'||typeof result.stderr!=='string')throw Error('命令回执无效，结果未知')
        const receipt=at+'-'+randomUUID()
        writeFileSync(join(folder(id),receipt+'.json'),JSON.stringify({...result,at,command:event.command,directory:event.directory,...source}),{flag:'wx'})
        event.receipt=receipt
        event.exit=result.exit
      }
      return result
    }catch(e){
      event.error=message(e)
      throw e
    }finally{
      if(exclusive)changing.delete(id)
      record(id,{...event,ms:Date.now()-at})
    }
  }
  function submit(input:BoxCommand|GuestCall,signal?:AbortSignal,source?:BoxSource|{show:string}){
    const write=input.do==='write'||input.do==='tool'&&(input.tool==='write_file'||input.tool==='apply_patch')
    const key=write?input.id:undefined
    const previous=key&&writes.get(key)
    const start=()=>run(input,signal,source)
    const task=previous?previous.then(start,start):start()
    if(key)writes.set(key,task)
    pending.add(task)
    const clear=()=>{
      if(key&&writes.get(key)===task)writes.delete(key)
      pending.delete(task)
    }
    task.then(clear,clear)
    return task
  }
  const act=(input:BoxCommand,signal?:AbortSignal)=>submit(input,signal)
  const tool=(input:GuestCall,source:BoxSource,signal:AbortSignal)=>submit(input,signal,source)
  const stopOnEnd=async(id:string,show:string)=>{await submit({op:'sandbox',do:'stop',id},undefined,{show})}
  async function close(){
    shutdown.abort()
    if(!pending.size&&!existsSync(dir))return
    await Promise.allSettled(pending)
    const saved=all()
    if(!saved.length)return
    const states=await inventory()
    await Promise.all(saved.filter(b=>states.get(b.cid)==='running').map(b=>run({op:'sandbox',do:'stop',id:b.id})))
  }
  return {act,tool,binding,requireRunning,onStop,stopOnEnd,close}
}
