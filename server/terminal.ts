import {defaultDirectory} from './environment.ts'
import {spawn} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {appendFileSync,mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {createInterface} from 'node:readline'
import {StringDecoder} from 'node:string_decoder'
import {binary,core} from './entry.ts'
import {verifyProject,type Project} from './project.ts'

type Page={offset?:number,limit?:number,waitMs?:number}
export type TerminalArgs=Page & (
  {op:'start',command:string,tty?:boolean}|{op:'list'}|
  {op:'read'|'close'|'stop',id:string}|{op:'write',id:string,text:string})
type Source={name:string,run:string,round:number,call:string}
type Chunk={stream:'stdout'|'stderr',text:string}
const capacity=256*1024
const fields={start:['command','tty'],list:[],read:['id'],write:['id','text'],close:['id'],stop:['id']}
function validate(a:TerminalArgs){
  if(!a||typeof a.op!=='string'||!Object.hasOwn(fields,a.op)||
    Object.keys(a).some(k=>!['op',...fields[a.op],...(a.op==='list'?[]:['offset','limit','waitMs'])].includes(k)))
    throw Error('无效的终端操作或参数')
  for(const [n,min,max] of [[a.offset,0,Number.MAX_SAFE_INTEGER],[a.waitMs,0,30000],[a.limit,1,16384]] as const)
    if(n!==undefined&&(!Number.isSafeInteger(n)||n<min||n>max))throw Error('无效的终端等待或分页参数')
  if(a.op==='start'&&a.offset)throw Error('启动终端时起始位置必须为 0')
  if(a.op==='start'&&(typeof a.command!=='string'||!a.command.trim()||a.command.includes('\0')||
    a.tty!==undefined&&typeof a.tty!=='boolean'))throw Error('请填写终端命令并选择管道或 TTY')
  if(a.op==='write'&&(typeof a.text!=='string'||!a.text))throw Error('请提供输入原文')
}

function open(folder:string,directory:string,command:string,tty:boolean,source?:Source,variables?:Record<string,string>){
  const id=randomUUID(),started=Date.now(),log=join(folder,id+'.jsonl')
  const meta={id,started,directory,command,tty,source}
  const record=(event:unknown)=>appendFileSync(log,JSON.stringify({at:Date.now(),event})+'\n')
  record(['start',meta,variables])
  const child=spawn(join(core,binary),['--terminal'],{cwd:core,windowsHide:true,stdio:'pipe'})
  const stream={stdout:new StringDecoder(),stderr:new StringDecoder()}
  const chunks:Chunk[]=[]
  let first=0,end=0,logged=0,seq=0,ready=false,closed=false,stopping=false
  let code:number|null=null,error='',ended:number|undefined,drained=false,forced=false
  const status=()=>({...meta,ready,ended,code,closed,stopping,forced,drained,error,first,end,running:!ended})
  const notify=new Set<(exited:boolean)=>void>()
  const ack=new Map<number,(ok:boolean)=>void>()
  const send=(msg:unknown)=>child.stdin.write(JSON.stringify(msg)+'\n')
  const done=Promise.withResolvers<void>()
  const fail=(reason:string)=>{
    error||=reason
    if(!ended){forced=true;child.kill()}
  }
  const save=(event:unknown)=>{
    try{record(event)}catch{fail('终端记录写入失败')}
  }
  function push(stream:Chunk['stream'],text:string){
    if(!text)return
    if(logged<4*1024*1024){
      save([stream,end,text])
      logged+=Buffer.byteLength(text)
      if(logged>=4*1024*1024)save(['log_limit',end+text.length])
    }
    end+=text.length
    for(const wake of notify)wake(false)
    const last=chunks.at(-1)
    if(last?.stream===stream&&last.text.length<8192)last.text+=text
    else chunks.push({stream,text})
    while(end-first>capacity&&chunks.length>1)first+=chunks.shift()!.text.length
  }
  child.on('error',e=>fail(e.message))
  child.stdin.on('error',()=>{if(code===null&&!stopping)error||='终端控制管道已断开'})
  child.stderr.setEncoding('utf8').on('data',s=>{error=(error+s).slice(-1000)})
  createInterface({input:child.stdout}).on('line',line=>{
    try{
      const [tag,a,b]=JSON.parse(line)
      if(tag==='ready'){ready=true;save(['ready'])}
      else if(tag==='stdout'||tag==='stderr')push(tag,stream[tag as Chunk['stream']].write(Buffer.from(a,'base64')))
      else if(tag==='ack')ack.get(a)?.(b)
      else if(tag==='exit'){code=a;drained=b}
      else if(tag==='error')error=a
      else fail('未知终端事件')
    }catch{fail('无法读取终端事件')}
  })
  child.once('close',()=>{
    ended=Date.now()
    push('stdout',stream.stdout.end());push('stderr',stream.stderr.end())
    if(code===null&&!stopping)error||='终端异常退出，未收到退出码'
    save(['exit',status()])
    done.resolve()
    for(const finish of ack.values())finish(false)
    for(const wake of notify)wake(true)
  })
  send({directory,command,tty,variables})
  function stop(){
    if(!ended&&!stopping){
      stopping=true
      send({op:'stop'})
      const timer=setTimeout(()=>{if(!ended){forced=true;child.kill()}},1800)
      void done.promise.then(()=>clearTimeout(timer))
    }
    return done.promise
  }
  async function run(a:Exclude<TerminalArgs,{op:'list'}>,signal:AbortSignal,actor?:Source){
    const offset=a.offset??(a.op==='write'||a.op==='close'?end:0)
    if(offset>end)throw Error('起始位置超过当前输出')
    if(a.op!=='read'&&a.op!=='start'){
      if(ended||stopping)throw Error('终端已结束或正在停止')
      if(a.op==='close'&&tty)throw Error('交互终端请使用程序的退出命令或停止')
      if(closed&&a.op!=='stop')throw Error('输入已关闭')
      if(a.op==='stop'){
        save(['stop',actor])
        await stop()
      }else{
        const key=++seq
        record([a.op,actor,a.op==='write'?a.text:undefined,key])
        const ok=await new Promise<boolean>(resolve=>{
          const timer=setTimeout(()=>finish(false),3000)
          function finish(value:boolean){clearTimeout(timer);ack.delete(key);resolve(value)}
          ack.set(key,finish)
          send({op:a.op,seq:key,text:a.op==='write'?a.text:undefined})
        })
        save(['input_ack',key,ok])
        if(!ok)throw Error('终端未确认接收输入，请先核对输出')
        if(a.op==='close')closed=true
      }
    }
    const ms=a.waitMs??(a.op==='start'?1000:200)
    signal.throwIfAborted()
    if(ms&&!ended&&!((a.op==='read')&&offset<end))await new Promise<void>(resolve=>{
      const timer=setTimeout(wake,ms)
      function onOutput(exited:boolean){if(exited||a.op==='read')wake()}
      function wake(){
        clearTimeout(timer);notify.delete(onOutput);signal.removeEventListener('abort',wake);resolve()
      }
      notify.add(onOutput)
      signal.addEventListener('abort',wake,{once:true})
    })
    signal.throwIfAborted()
    const start=Math.max(first,offset)
    let pos=first,next=Math.min(end,start+(a.limit??6000))
    const output:Chunk[]=[]
    for(const c of chunks){
      const from=pos
      pos+=c.text.length
      if(pos<=start)continue
      let text=c.text.slice(Math.max(0,start-from),next-from)
      if(pos>next&&/[\uD800-\uDBFF]$/.test(text)){
        if(next-start===1){next++;text+=c.text[next-from-1]}
        else{next--;text=text.slice(0,-1)}
      }
      output.push({stream:c.stream,text})
      if(pos>=next)break
    }
    return {id,running:!ended,code,error:error||undefined,closed,forced,drained:ended?drained:undefined,
      offset:start,lost:start-offset,next,more:next<end,output}
  }
  return {run,status,stop}
}

export function terminals(root:string){
  const folder=join(root,'终端')
  const sessions=new Map<string,ReturnType<typeof open>>()
  let closing=false
  const list=()=>Array.from(sessions.values(),p=>p.status()).reverse()
  async function execute(a:TerminalArgs,signal:AbortSignal,workspace?:Project,source?:Source,variables?:Record<string,string>){
    validate(a)
    signal.throwIfAborted()
    if(closing)throw Error('服务正在退出')
    if(a.op==='list')return {sessions:list()}
    if(a.op==='start'){
      const directory=workspace?verifyProject(workspace).directory:defaultDirectory(root)
      mkdirSync(workspace?folder:directory,{recursive:true})
      const p=open(folder,directory,a.command,a.tty??false,source,variables)
      sessions.set(p.status().id,p)
      for(const old of list().filter(x=>!x.running).slice(32))sessions.delete(old.id)
      return p.run(a,signal,source)
    }
    const p=sessions.get(a.id)
    if(!p)throw Error('找不到此终端，可能已重启服务')
    return p.run(a,signal,source)
  }
  return {execute,running:()=>list().filter(x=>x.running).length,async close(){
    closing=true
    await Promise.all(Array.from(sessions.values(),p=>p.stop()))
  }}
}
