// Run inside /workspace only. The server passes data through stdin, never as shell syntax.
import {createHash,randomUUID} from 'node:crypto'
import {readFileSync,writeFileSync,renameSync,readdirSync,lstatSync,mkdirSync,unlinkSync,createReadStream,watch,statfsSync} from 'node:fs'
import {dirname,posix} from 'node:path'
import {spawn} from 'node:child_process'
import {isUtf8} from 'node:buffer'
import * as os from 'node:os'
import {setTimeout as sleep} from 'node:timers/promises'

const maxText=1024*1024
const maxFile=4*maxText
const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
function check(path,dir=false,make=false,missing=false){
  if(dir!==false&&path==='')return '.'
  if(typeof path!=='string'||/[\\:\x00-\x1f]/.test(path)||path.split('/').some(p=>!p||p==='.'||p==='..'))
    throw Error('请使用工作区内的相对路径')
  let current=''
  for(const part of path.split('/')){
    current+=current?'/'+part:part
    const s=lstatSync(current,{throwIfNoEntry:false})
    if(!s&&missing)return null
    if(!s&&make){
      if(current!==path)mkdirSync(current)
    }else if(!s)throw Error('文件不存在 · '+current)
    else if(s.isSymbolicLink()||(!s.isDirectory()&&(!s.isFile()||s.nlink!==1)))throw Error('不访问链接或设备 · '+current)
    else if(current!==path ? !s.isDirectory() : dir!==null&&dir!==s.isDirectory())throw Error('请核对目录和文件 · '+current)
  }
  return path
}
function read(path,max=maxText){
  if(lstatSync(path).size>max)throw Error('只读取 '+max/maxText+' MiB 以内的文本')
  const b=readFileSync(path)
  if(b.includes(0)||b.length>max)throw Error('请使用 UTF-8 文本文件')
  const text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(b)
  return {path,text,version:hash(b)}
}
function validateText(text,max){
  if(typeof text!=='string'||text.includes('\0')||!text.isWellFormed()||Buffer.byteLength(text)>max)
    throw Error('请提供 '+max/maxText+' MiB 以内的完整 UTF-8 文本')
}
function write({path,text,version},max=maxText){
  validateText(text,max)
  check(path,false,version===undefined)
  if(version===undefined){
    try{writeFileSync(path,text,{flag:'wx'})}catch(e){
      if(e.code==='EEXIST')throw Error('文件已存在，请先读取')
      throw e
    }
  }else{
    const temp=dirname(path)+'/.lingyu-'+randomUUID()
    writeFileSync(temp,text,{flag:'wx'})
    try{
      if(read(path,max).version!==version)throw Error('文件版本已变化，请先重新读取')
      renameSync(temp,path)
    }catch(e){unlinkSync(temp);throw e}
  }
  return {path,text,version:hash(text)}
}
function files(path){
  return readdirSync(check(path,true),{withFileTypes:true}).filter(f=>f.isDirectory()||f.isFile()).map(f=>{
    const name=(path?path+'/':'')+f.name
    return {path:name,dir:f.isDirectory(),bytes:f.isDirectory()?0:lstatSync(name).size}
  }).sort((a,b)=>Number(b.dir)-Number(a.dir)||a.path.localeCompare(b.path,'zh'))
}
async function changes(baseline){
  const before=new Map(baseline.map(b=>[b.path,b.hash])),out=[],todo=['']
  while(todo.length)for(const {path,dir,bytes} of files(todo.pop())){
    if(dir){todo.push(path);continue}
    const expected=before.get(path)
    if(expected){
      before.delete(path)
      const h=createHash('sha256')
      for await(const chunk of createReadStream(path))h.update(chunk)
      if(h.digest('hex')===expected)continue
    }
    out.push({path,bytes,kind:expected?'changed':'added'})
  }
  for(const path of before.keys())out.push({path,bytes:0,kind:'deleted'})
  return out.sort((a,b)=>a.path.localeCompare(b.path,'zh'))
}
async function execute(command,env){
  if(typeof command!=='string'||!command.trim()||command.includes('\0')||Buffer.byteLength(command)>65536)
    throw Error('请提供 64 KiB 以内的命令')
  const start=Date.now()
  const proc=spawn('/usr/bin/timeout',['-k','2','60','/bin/bash',env?'-c':'-lc',command],{env,stdio:['ignore','pipe','pipe']})
  let truncated=false
  function collect(stream){
    const chunks=[]
    let left=256*1024
    stream.on('data',chunk=>{
      if(chunk.length>left)truncated=true
      if(left)chunks.push(chunk.subarray(0,left))
      left=Math.max(0,left-chunk.length)
    })
    return ()=>Buffer.concat(chunks).toString('utf8')
  }
  const stdout=collect(proc.stdout),stderr=collect(proc.stderr)
  const exit=await new Promise((ok,fail)=>{proc.on('error',fail);proc.on('close',code=>ok(code??137))})
  return {stdout:stdout(),stderr:stderr(),exit,truncated,ms:Date.now()-start}
}
// Each RPC runs in a fresh process, initially in /workspace. Paths below follow the action directory.
function filePath(path){
  if(typeof path!=='string'||!path||/^[\\/]/.test(path))throw Error('请使用工作目录内的相对路径')
  return path.split(/[\\/]/).filter(p=>p&&p!=='.').join('/')
}
function snapshot(path){
  const file=check(filePath(path),false,false,true)
  return file===null?null:read(file,maxFile).text
}
function commit(edits){
  const paths=new Set()
  for(const {path,before,after} of edits){
    const file=filePath(path)
    if(paths.has(file))throw Error('同一路径只能操作一次 · '+path)
    paths.add(file)
    if(snapshot(path)!==before)throw Error('文件已变化 · '+path)
    if(after!==null)validateText(after,maxFile)
  }
  for(const file of paths)for(let p=dirname(file);p!=='.';p=dirname(p))
    if(paths.has(p))throw Error('补丁文件同时被用作父目录 · '+p)
  function replace(path,from,to){
    if(to!==null)return write({path:filePath(path),text:to,version:from===null?undefined:hash(from)},maxFile)
    if(snapshot(path)!==from)throw Error('文件已变化 · '+path)
    unlinkSync(filePath(path))
  }
  const done=[]
  try{
    for(const e of edits)if(e.before!==e.after){
      replace(e.path,e.before,e.after)
      done.push(e)
    }
  }catch(e){
    const left=[]
    for(const {path,before,after} of done.reverse()){
      try{replace(path,after,before)}catch{left.push(path)}
    }
    if(left.length)throw Error(e.message+'，无法恢复，请检查 '+left.join('、'))
    throw e
  }
  return {applied:true}
}
const kind=s=>s.isFile()?'file':s.isDirectory()?'directory':'other'
const boundary=(text,i)=>/[\uDC00-\uDFFF]/.test(text[i])?i-1:i
function search(file,query,offset){
  if(typeof query!=='string'||!query)throw Error('请提供搜索文字')
  const hits=[]
  let visited=0,skipped=0,bytes=0
  function walk(dir){
    for(const item of readdirSync(dir,{withFileTypes:true})){
      if(visited>=offset&&(hits.length>=40||visited-offset>=500||bytes>=16*maxText))return true
      const path=posix.join(dir,item.name)
      if(visited++>=offset){
        if(item.name.includes(query))hits.push({path})
        if(item.isFile())try{
          const {text}=read(check(path),maxFile)
          bytes+=Buffer.byteLength(text)
          const at=text.indexOf(query)
          if(at!==-1)hits.push({path,line:text.slice(0,at).split('\n').length,
            sample:text.slice(boundary(text,Math.max(0,at-60)),boundary(text,at+160))})
        }catch{skipped++}
        else if(!item.isDirectory())skipped++
      }
      if(item.isDirectory())try{if(walk(check(path,true)))return true}catch{skipped++}
    }
    return false
  }
  const more=walk(file)
  return {hits,skipped,offset:more?visited:undefined}
}
function fileTool({op,path='.',offset=0,ms=5000,query}){
  if(!Number.isSafeInteger(offset)||offset<0)throw Error('offset 应为非负整数')
  const file=check(filePath(path),null)
  if(op==='stat'){
    const s=lstatSync(file)
    return {path,kind:kind(s),bytes:s.size,modified:s.mtimeMs}
  }
  if(op==='list'){
    const list=readdirSync(file,{withFileTypes:true})
    const entries=list.slice(offset,offset+100).map(e=>({name:e.name,kind:kind(e)}))
    return {path,entries,offset:offset+100<list.length?offset+100:undefined}
  }
  if(op==='read'){
    if(!lstatSync(file).isFile())throw Error('请指定普通文本文件')
    const {text,version}=read(file,maxFile)
    if(boundary(text,offset)!==offset)throw Error('请使用上一页返回的 offset')
    const end=boundary(text,offset+16384)
    return {path,text:text.slice(offset,end),bytes:Buffer.byteLength(text),version,offset:end<text.length?end:undefined}
  }
  if(op==='search')return {path,...search(file,query,offset)}
  if(op==='watch'){
    if(!Number.isInteger(ms)||ms<1||ms>60000)throw Error('沙箱监听时长应在 1 到 60000 毫秒内')
    return new Promise((resolve,reject)=>{
      const w=watch(file,(event,name)=>{close();resolve({path,event,name:name??undefined})})
      const t=setTimeout(()=>{close();resolve({path,event:'timeout'})},ms)
      function close(){clearTimeout(t);w.close()}
      w.on('error',e=>{close();reject(e)})
    })
  }
  throw Error('未知文件操作')
}
function image({path,detail='high'}){
  const file=check(filePath(path))
  if(!['high','original'].includes(detail)||lstatSync(file).size>12*maxText)throw Error('请提供 12 MiB 以内的图片和正确的精度')
  const data=readFileSync(file)
  const mime=data.subarray(0,3).equals(Buffer.from([255,216,255]))?'image/jpeg':
    data.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'))?'image/png':
    /^GIF8[79]a/.test(data.toString('latin1',0,6))?'image/gif':
    data.toString('latin1',0,4)==='RIFF'&&data.toString('latin1',8,12)==='WEBP'?'image/webp':undefined
  if(!mime)throw Error('请使用 PNG、JPEG、WebP 或 GIF')
  return {path,detail,bytes:data.length,mime,url:'data:'+mime+';base64,'+data.toString('base64')}
}
function workspace(directory,missing=false){
  if(typeof directory!=='string'||!/^\/workspace(?:\/|$)/.test(directory))throw Error('请使用 /workspace 内的绝对路径')
  const path=directory.slice('/workspace/'.length).split('/').filter(p=>p&&p!=='.').join('/')
  return check(path,true,false,missing)===null?null:posix.join('/workspace',path)
}
function environmentValues(variables){
  const values=new Map(Object.entries(process.env))
  for(const [name,value] of Object.entries(variables)){
    if(value===null)values.delete(name)
    else values.set(name,value)
  }
  return values
}
async function environment(args,{directory,variables}){
  const {op,ms=5000,names,all}=args,at=Date.now()
  switch(op){
    case 'status':
      return {op,at,os:{platform:os.platform(),version:os.version(),release:os.release(),arch:os.arch()},
        node:process.version,shell:'/bin/bash',shellAvailable:true,project:directory,terminalDirectory:directory,
        terminalUser:os.userInfo().username,overridden:Object.keys(variables)}
    case 'devices':{
      const cpu=os.cpus(),disk=statfsSync('/workspace')
      return {op,at,cpu:{model:cpu[0]?.model,logical:cpu.length,available:os.availableParallelism()},
        memory:{totalBytes:process.constrainedMemory()||os.totalmem(),freeBytes:process.availableMemory()},
        disks:[{drive:'/workspace',totalBytes:disk.bsize*disk.blocks,freeBytes:disk.bsize*disk.bavail}]}
    }
    case 'wait':{
      if(!Number.isInteger(ms)||ms<0||ms>30000)throw Error('等待时长应在 0 到 30000 毫秒内')
      while(true){
        const ready=workspace(args.directory,true)!==null,elapsed=Date.now()-at
        if(ready||elapsed>=ms)return {op,ready,directory:args.directory,elapsed}
        await sleep(Math.min(150,ms-elapsed))
      }
    }
    case 'variables':{
      if(names!==undefined&&(!Array.isArray(names)||all)||all!==undefined&&typeof all!=='boolean')throw Error('请指定变量名数组或 all=true')
      const env=environmentValues(variables)
      if(!all&&!names)return {op,names:Array.from(env.keys()).sort()}
      return {op,variables:(names??Array.from(env.keys())).map(name=>env.has(name)?{name,value:env.get(name)}:{name,missing:true})}
    }
    case 'change':{
      if(args.directory===undefined&&!args.variables?.length)throw Error('请提供新目录或要修改的变量')
      const overrides=new Map(Object.entries(variables)),seen=new Set()
      for(const {name,value} of args.variables??[]){
        if(typeof name!=='string'||!name.trim()||/[\0=]/.test(name)||seen.has(name)||!name.isWellFormed())throw Error('环境变量名无效或重复')
        seen.add(name)
        if(value===undefined)overrides.delete(name)
        else if(typeof value!=='string'||value.includes('\0')||!value.isWellFormed())throw Error('环境变量值无效')
        else overrides.set(name,value)
      }
      const scope={directory:workspace(args.directory===undefined?directory:args.directory),variables:Object.fromEntries(overrides)}
      return {op,directory:scope.directory,overridden:Array.from(overrides.keys()),scope}
    }
    default:throw Error('未知环境操作')
  }
}
async function http({url,method='GET',body,headers=[],bodyEncoding='utf8',timeoutMs=45000,limit=16384,encoding='auto',key,offset}){
  if(key!==undefined||offset!==undefined)throw Error('沙箱 HTTP 仅返回首段')
  if(!Number.isInteger(limit)||limit<4||limit>262144||!['auto','utf8','base64'].includes(encoding))throw Error('响应长度或编码无效')
  if(!Number.isInteger(timeoutMs)||timeoutMs<1||timeoutMs>60000)throw Error('沙箱 HTTP 超时范围 1 至 60000 毫秒')
  if(typeof url!=='string'||!/^https?:\/\//i.test(url)||!Array.isArray(headers)||!['utf8','base64'].includes(bodyEncoding))throw Error('请检查请求地址、请求头和编码')
  if(body!==undefined&&typeof body!=='string')throw Error('请求正文无效')
  const payload=body===undefined?undefined:Buffer.from(body,bodyEncoding)
  if(payload?.length>maxText||bodyEncoding==='base64'&&payload?.toString('base64')!==body)throw Error('请求正文超过 1 MiB 或 Base64 无效')
  const started=Date.now()
  const r=await fetch(url,{method,headers:headers.map(({name,value})=>[name,value]),body:payload,
    redirect:'manual',signal:AbortSignal.timeout(timeoutMs)})
  const received=Date.now(),chunks=[]
  let bytes=0
  if(r.body)for await(const chunk of r.body){
    chunks.push(chunk.subarray(0,Math.max(0,limit-bytes)))
    bytes+=chunk.length
    if(bytes>limit)break
  }
  const data=Buffer.concat(chunks),codec=encoding==='auto'?(isUtf8(data)&&!data.includes(0)?'utf8':'base64'):encoding
  return {started,received,ended:Date.now(),status:r.status,statusText:r.statusText,
    headers:Array.from(r.headers,([name,value])=>({name,value})),bytes:data.length,offset:0,
    truncated:bytes>limit,encoding:codec,body:data.toString(codec)}
}
async function run(a){
  if(['tool','snapshot','commit'].includes(a.do)){
    const {directory='/workspace',variables={}}=a.scope??{}
    if(a.do==='tool'&&a.tool==='environment')return environment(a.args,{directory,variables})
    process.chdir(workspace(directory))
    if(a.do==='snapshot')return a.paths.map(path=>({path,text:snapshot(path)}))
    if(a.do==='commit')return commit(a.files)
    switch(a.tool){
      case 'files':return fileTool(a.args)
      case 'view_image':return image(a.args)
      case 'write_file':{
        const {path,text,version}=a.args
        const result=write({path:filePath(path),text,version},maxFile)
        return {path,version:result.version,previous:version,created:version===undefined,bytes:Buffer.byteLength(text)}
      }
      case 'terminal':
        if(a.args.op!=='start'||a.args.tty||a.args.offset)throw Error('沙箱只支持 start 非交互 Bash 命令，单次最长 60 秒')
        return execute(a.args.command,Object.fromEntries(environmentValues(variables)))
      case 'http_request':return http(a.args)
      default:throw Error('未知沙箱工具')
    }
  }
  switch(a.do){
    case 'seed':{
      for(const d of ['实验','造物'])mkdirSync(d)
      for(const file of a.files)writeFileSync(check(file.path,false,true),Buffer.from(file.data,'base64'),{flag:'wx'})
      return a.files.length
    }
    case 'files':return files(a.path)
    case 'read':return read(check(a.path))
    case 'write':return write(a)
    case 'changes':return changes(a.baseline)
    case 'exec':return execute(a.command)
    default:throw Error('未知工作区操作')
  }
}
try{
  const value=await run(JSON.parse(readFileSync(0,'utf8')))
  console.log(JSON.stringify({value}))
}catch(e){console.log(JSON.stringify({error:e.message}))}
