import http,{validateHeaderName,validateHeaderValue,type IncomingMessage} from 'node:http'
import https from 'node:https'
import {pipeline} from 'node:stream/promises'
import {randomUUIDv7} from 'node:crypto'
import {appendFileSync,closeSync,createWriteStream,existsSync,mkdirSync,openSync,readFileSync,readSync,readdirSync,statSync} from 'node:fs'
import {join} from 'node:path'
import {isUtf8} from 'node:buffer'

type Header={name:string,value:string}
type Page={limit?:number,offset?:number,encoding?:'auto'|'utf8'|'base64'}
type Send={url:string,method?:string,headers?:Header[],body?:string,bodyEncoding?:'utf8'|'base64',timeoutMs?:number}
export type HttpArgs=Page&(Send|{key:string})
type Source={run:string,round:number,call:string}
type Meta={key:string,started:number,source?:Source,request:Send,sent?:number,received?:number,ended?:number,
  status?:number,statusText?:string,version?:string,peer?:string,headers?:Header[],trailers?:Header[],error?:string}
export type Receipt=Omit<Meta,'request'|'source'>&{bytes:number,offset:number,next?:number,body:string,encoding:'utf8'|'base64'}
const valid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/
const pairs=(raw:string[]):Header[]=>Array.from({length:raw.length/2},(_,i)=>({name:raw[i*2],value:raw[i*2+1]}))
function checkPage({offset=0,limit=16384,encoding='auto'}:Page){
  if(!Number.isSafeInteger(offset)||offset<0||!Number.isInteger(limit)||limit<4||limit>262144||
     !['auto','base64','utf8'].includes(encoding))throw Error('响应偏移、长度或编码无效')
}
function prepare(input:Send){
  const {method='GET',headers=[],body,bodyEncoding='utf8',timeoutMs=45000}=input
  if(typeof input.url!=='string'||!/^https?:\/\//i.test(input.url))throw Error('需要 HTTP 或 HTTPS 地址')
  const url=new URL(input.url)
  if(url.username||url.password)throw Error('请将凭据放在请求头中')
  url.hash=''
  if(typeof method!=='string'||!/^[a-z]+$/i.test(method)||method.toUpperCase()==='CONNECT')throw Error('不支持的 HTTP 方法')
  if(!Number.isInteger(timeoutMs)||timeoutMs<1||timeoutMs>90000)throw Error('超时范围 1 至 90000 毫秒')
  if(!Array.isArray(headers))throw Error('请求头须为数组')
  const fields:Record<string,string>=Object.create(null)
  for(const h of headers){
    if(typeof h?.name!=='string'||typeof h.value!=='string')throw Error('需要请求头名称和值')
    validateHeaderName(h.name)
    validateHeaderValue(h.name,h.value)
    const name=h.name.toLowerCase()
    if(name in fields||/^(host|content-length|connection|transfer-encoding|upgrade|expect|trailer|proxy-connection)$/.test(name))
      throw Error('重复或由传输层管理的请求头 · '+name)
    fields[name]=h.value
  }
  fields['accept-encoding']??='identity'
  if(!['base64','utf8'].includes(bodyEncoding)||body!==undefined&&typeof body!=='string')throw Error('请求正文或编码无效')
  const payload=Buffer.from(body??'',bodyEncoding)
  if(bodyEncoding==='base64'&&payload.toString('base64')!==(body??''))throw Error('请求正文需要标准 Base64')
  if(payload.length>1048576)throw Error('请求正文超过 1 MiB')
  if(body!==undefined||/^(post|put|patch)$/i.test(method))fields['content-length']=String(payload.length)
  fields.host=url.host
  fields.connection='close'
  const request={url:url.href,method:method.toUpperCase(),headers:Object.entries(fields).map(([name,value])=>({name,value})),
    body,bodyEncoding,timeoutMs}
  return {url,fields,payload,request}
}

export function communications(root:string){
  const folder=join(root,'网络通信')
  function path(key:string,ext='.jsonl'){
    if(typeof key!=='string'||!valid.test(key))throw Error('通信编号无效')
    return join(folder,key+ext)
  }
  function read(key:string):Meta{
    const rows=readFileSync(path(key),'utf8').split('\n').slice(0,-1)
    return Object.assign({},...rows.map(row=>JSON.parse(row)))
  }
  function recent(){
    if(!existsSync(folder))return []
    return readdirSync(folder).filter(f=>f.endsWith('.jsonl')&&valid.test(f.slice(0,-6))).sort().reverse().slice(0,24)
      .flatMap(f=>{
        try{
          const {key,started,source,request,status,error}=read(f.slice(0,-6))
          return [{key,started,source,status,error,method:request.method,url:request.url}]
        }catch{return []}
      })
  }
  function page(meta:Meta,{offset=0,limit=16384,encoding='auto'}:Page):Receipt{
    const {request,source,...info}=meta
    const file=path(meta.key,'.bin')
    const bytes=existsSync(file)?statSync(file).size:0
    if(offset>bytes)throw Error('读取偏移超过响应长度')
    let data=Buffer.alloc(Math.min(limit,bytes-offset))
    if(data.length){
      const fd=openSync(file,'r')
      try{data=data.subarray(0,readSync(fd,data,0,data.length,offset))}
      finally{closeSync(fd)}
    }
    // Keep a split UTF-8 character intact. next always addresses the original bytes.
    if(encoding!=='base64'&&offset+data.length<bytes&&!isUtf8(data)&&!data.includes(0)){
      try{
        const complete=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(data,{stream:true})
        if(complete)data=data.subarray(0,Buffer.byteLength(complete))
      }catch{/* Invalid bytes are binary, not an incomplete UTF-8 character. */}
    }
    const codec=encoding==='auto'?(isUtf8(data)&&!data.includes(0)?'utf8':'base64'):encoding
    const end=offset+data.length
    return {...info,bytes,offset,next:end<bytes?end:undefined,encoding:codec,body:data.toString(codec)}
  }
  async function execute(args:HttpArgs,signal:AbortSignal,source?:Source){
    signal.throwIfAborted()
    if(!args||typeof args!=='object'||Array.isArray(args))throw Error('需要通信参数')
    const allowed='key' in args?['key','offset']:['url','method','headers','body','bodyEncoding','timeoutMs']
    if(Object.keys(args).some(k=>!['limit','encoding',...allowed].includes(k)))throw Error('请分开发送请求和读取记录，检查参数名')
    checkPage(args)
    if('key' in args)return page(read(args.key),args)
    const {url,fields,payload,request}=prepare(args)
    mkdirSync(folder,{recursive:true})
    const key=randomUUIDv7(),meta:Meta={key,started:Date.now(),source,request}
    function save(part:Partial<Meta>){
      appendFileSync(path(key),JSON.stringify(part)+'\n')
      Object.assign(meta,part)
    }
    save(meta)
    const abort=AbortSignal.any([signal,AbortSignal.timeout(request.timeoutMs)])
    let req:http.ClientRequest|undefined
    try{
      const client=url.protocol==='https:'?https:http
      const res=await new Promise<IncomingMessage>((resolve,reject)=>{
        req=client.request(url,{method:request.method,headers:fields,agent:false,signal:abort},resolve)
        req.on('error',reject)
        req.once('finish',()=>{try{save({sent:Date.now()})}catch(e){reject(e)}})
        req.once('upgrade',(_,socket)=>{socket.destroy();reject(Error('不支持协议升级'))})
        req.end(payload)
      })
      save({received:Date.now(),peer:res.socket.remoteAddress,status:res.statusCode,statusText:res.statusMessage,
        version:res.httpVersion,headers:pairs(res.rawHeaders)})
      await pipeline(res,createWriteStream(path(key,'.bin'),{flags:'wx'}),{signal:abort})
      save({ended:Date.now(),trailers:pairs(res.rawTrailers)})
    }catch(e){
      req?.destroy()
      save({ended:Date.now(),error:signal.aborted?'通信已取消':abort.aborted?'通信超时':e instanceof Error?e.message:'连接失败'})
    }
    return page(meta,args)
  }
  return {execute,read,recent}
}
