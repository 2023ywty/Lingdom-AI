import {spawn} from 'node:child_process'
import {randomUUID,randomUUIDv7} from 'node:crypto'
import {appendFileSync,existsSync,mkdirSync,readFileSync,readdirSync} from 'node:fs'
import {join} from 'node:path'
import {createInterface} from 'node:readline'
import {binary,core} from './entry.ts'

export type SearchArgs=Record<string,unknown>
type Input={model:string,id:string,args:SearchArgs}
type Origin={run:string,round:number,call:string}
type Result={output?:string,results?:unknown[]|null,error?:string}
export type SearchRecord=Result & {key:string,started:number,source?:Origin,model:string,session:string,
  args:SearchArgs,request?:Record<string,unknown>,submitted?:number,ended?:number}
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/
const required:Record<string,string>={
  search_query:'q',literature_search_query:'q',image_query:'q',open:'ref_id',find:'ref_id',
  click:'ref_id',screenshot:'ref_id',finance:'ticker',sports:'league',weather:'location',time:'utc_offset'
}
function validate(args:SearchArgs){
  if(!args||typeof args!=='object'||Array.isArray(args))throw Error('需要搜索参数')
  let count=0
  for(const [key,ops] of Object.entries(args)){
    if(['context','response_length','max_output_tokens'].includes(key))continue
    if(!Object.hasOwn(required,key)||!Array.isArray(ops)||!ops.length)throw Error('无效的搜索指令 · '+key)
    for(const op of ops){
      const value=op?.[required[key]]
      if(typeof value!=='string'||!value.trim()||key==='find'&&!(typeof op.pattern==='string'&&op.pattern.trim()))
        throw Error('搜索指令缺少有效字段 · '+key)
      count++
    }
  }
  if(!count)throw Error('至少需要一条搜索指令')
}

export type SearchTransport=(input:Input,signal:AbortSignal,submit:(body:Record<string,unknown>)=>void)=>Promise<Result>
const invoke:SearchTransport=(input,signal,submit)=>new Promise((resolve,reject)=>{
  const worker=spawn(join(core,binary),['--web-search'],{cwd:core,signal,windowsHide:true})
  let result:Result|undefined,problem=''
  const abort=(error:unknown)=>{worker.kill();reject(error)}
  worker.once('error',reject)
  worker.stdin.on('error',()=>{problem='搜索输入管道已关闭'})
  worker.stderr.setEncoding('utf8').on('data',s=>{
    if(s.includes('no current Codex login')||s.includes('requires managed'))problem='需要本机 Codex 的 ChatGPT 订阅登录'
    if(s.includes('custom backend')||s.includes('unexpected model endpoint'))problem='仅支持官方订阅端点'
  })
  const lines=createInterface({input:worker.stdout})
  lines.on('line',line=>{
    try{
      const value=JSON.parse(line)
      if(value.request)submit(value.request)
      else if(typeof value.output==='string'||typeof value.error==='string')result=value
    }catch{abort(Error('无法解析或记录搜索回执'))}
  })
  worker.once('close',code=>{
    if(code===0&&result)resolve(result)
    else reject(Error(problem||'搜索程序未返回完整结果'))
  })
  worker.stdin.end(JSON.stringify(input))
})

export function searches(root:string,transport:SearchTransport=invoke){
  const folder=join(root,'网络搜索')
  function path(key:string){
    if(!uuid.test(key))throw Error('搜索编号无效')
    return join(folder,key+'.jsonl')
  }
  function read(key:string):SearchRecord{
    const rows=readFileSync(path(key),'utf8').split('\n').slice(0,-1)
    return Object.assign({},...rows.map(row=>JSON.parse(row)))
  }
  function recent(){
    if(!existsSync(folder))return []
    return readdirSync(folder).filter(f=>f.endsWith('.jsonl')&&uuid.test(f.slice(0,-6))).sort().reverse().slice(0,24)
      .flatMap(f=>{
        try{
          const {key,model,args,source,started,ended,error}=read(f.slice(0,-6))
          const [kind="",ops]=Object.entries(args).find(([k])=>Object.hasOwn(required,k))??[]
          const item=Array.isArray(ops)?ops[0]:undefined
          const label=String(item?.pattern??item?.[required[kind]]??kind??'搜索').slice(0,100)
          return [{key,model,source,started,ended,error,label}]
        }catch{return []}
      })
  }
  async function execute(args:SearchArgs,model:string,signal:AbortSignal,session:string=randomUUID(),source?:Origin){
    signal.throwIfAborted()
    validate(args)
    if(typeof session!=='string'||!uuid.test(session))throw Error('搜索会话编号无效')
    const key=randomUUIDv7(),file=path(key)
    mkdirSync(folder,{recursive:true})
    const record:SearchRecord={key,started:Date.now(),source,model,session,args}
    const save=(part:Partial<SearchRecord>)=>{
      appendFileSync(file,JSON.stringify(part)+'\n')
      Object.assign(record,part)
    }
    save(record)
    const abort=AbortSignal.any([signal,AbortSignal.timeout(45000)])
    let result:Result
    try{
      result=await transport({id:session,model,args},abort,request=>save({request,submitted:Date.now()}))
      abort.throwIfAborted()
    }catch(e){
      result={error:signal.aborted?'搜索已取消':abort.aborted?'搜索超时':e instanceof Error?e.message:'搜索失败'}
    }
    save({...result,ended:Date.now()})
    return record
  }
  return {execute,read,recent}
}
