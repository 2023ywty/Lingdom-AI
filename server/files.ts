import {setImmediate} from 'node:timers/promises'
import {lstatSync,watch} from 'node:fs'
import {readdir} from 'node:fs/promises'
import {posix} from 'node:path'
import {loadText,locate,verifyProject,type Project} from './project.ts'

export type FileArgs={op:'stat'|'list'|'read'|'search'|'watch',path?:string,query?:string,offset?:number,ms?:number}
const options={stat:[],list:['offset'],read:['offset'],search:['offset','query'],watch:['ms']}
const kind=(s:{isFile():boolean,isDirectory():boolean})=>s.isFile()?'file':s.isDirectory()?'directory':'other'
// A Core tool reply must remain valid Unicode even when the page cuts through an emoji.
function boundary(text:string,at:number){
  const code=text.charCodeAt(at)
  return code>=0xdc00&&code<=0xdfff?at-1:at
}

function watchOnce(file:string,ms:number,signal:AbortSignal){
  return new Promise<{event:string,name?:string}>((resolve,reject)=>{
    const watcher=watch(file,(event,name)=>{close();resolve({event,name:name??undefined})})
    const timeout=setTimeout(()=>{close();resolve({event:'timeout'})},ms)
    function abort(){close();reject(signal.reason)}
    function close(){
      clearTimeout(timeout)
      watcher.close()
      signal.removeEventListener('abort',abort)
    }
    watcher.on('error',e=>{close();reject(e)})
    signal.addEventListener('abort',abort,{once:true})
  })
}

// The project can be replaced while an async operation is in flight.
function resume(p:Project,signal:AbortSignal){
  signal.throwIfAborted()
  verifyProject(p)
}

// Offset counts visited entries, so even a page without matches can continue.
async function search(p:Project,base:string,query:string,offset:number,signal:AbortSignal){
  const hits:{path:string,line?:number,sample?:string}[]=[]
  let visited=0,skipped=0,bytes=0
  async function walk(dir:string):Promise<boolean>{
    verifyProject(p)
    const entries=await readdir(locate(p,dir),{withFileTypes:true})
    resume(p,signal)
    for(const e of entries){
      if(visited%16===0){await setImmediate();resume(p,signal)}
      const path=posix.join(dir,e.name)
      if(visited>=offset&&(hits.length>=40||visited-offset>=500||bytes>=16*1024*1024))return true
      if(visited++>=offset){
        if(e.name.includes(query))hits.push({path})
        if(e.isFile()){
          try{
            const doc=loadText(locate(p,path))
            bytes+=doc.bytes
            const at=doc.text.indexOf(query)
            if(at!==-1){
              const line=(doc.text.slice(0,at).match(/\n/g)?.length??0)+1
              hits.push({path,line,sample:doc.text.slice(boundary(doc.text,Math.max(0,at-60)),boundary(doc.text,at+160))})
            }
          }catch{skipped++}
        }else if(!e.isDirectory())skipped++
      }
      if(e.isDirectory()){
        try{if(await walk(path))return true}
        catch{resume(p,signal);skipped++}
      }
    }
    return false
  }
  const more=await walk(base)
  resume(p,signal)
  return {hits,skipped,offset:more?visited:undefined}
}
export async function files(p:Project,a:FileArgs,signal:AbortSignal,expires=Infinity){
  resume(p,signal)
  if(!a||typeof a.op!=='string'||!Object.hasOwn(options,a.op)||
     Object.keys(a).some(k=>!['op','path',...options[a.op]].includes(k)))throw Error('文件操作或参数无效')
  const {path='.',offset=0,ms=5000,query}=a
  if(!Number.isSafeInteger(offset)||offset<0)throw Error('offset 应为非负整数')
  const file=locate(p,path)
  switch(a.op){
    case 'stat':{
      const s=lstatSync(file)
      return {path,kind:kind(s),bytes:s.size,modified:s.mtimeMs}
    }
    case 'list':{
      const list=await readdir(file,{withFileTypes:true})
      resume(p,signal)
      const entries=list.slice(offset,offset+100).map(e=>({name:e.name,kind:kind(e)}))
      return {path,entries,offset:offset+100<list.length?offset+100:undefined}
    }
    case 'read':{
      const {text,version,bytes}=loadText(file)
      if(offset!==boundary(text,offset))throw Error('offset 位于字符中间，请使用前一页的 offset')
      const end=boundary(text,offset+16384)
      return {path,version,bytes,text:text.slice(offset,end),offset:end<text.length?end:undefined}
    }
    case 'search':
      if(typeof query!=='string'||!query)throw Error('请提供搜索文字')
      return {path,...await search(p,path.replaceAll('\\','/'),query,offset,signal)}
    case 'watch':
      if(!Number.isSafeInteger(ms)||ms<1||ms>90000||Date.now()+ms>=expires)throw Error('监听时长须在 1 到 90000 毫秒内且不超过本轮剩余时间')
      const result=await watchOnce(file,ms,signal)
      resume(p,signal)
      return {path,...result}
  }
}
