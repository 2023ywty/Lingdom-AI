import {createHash,randomUUID} from 'node:crypto'
import {existsSync,linkSync,lstatSync,readFileSync,realpathSync,renameSync,statSync,unlinkSync,writeFileSync} from 'node:fs'
import {dirname,isAbsolute,join,parse,relative,sep} from 'node:path'
import {core,data,root} from './entry.ts'

export type Project={directory:string,identity:string}
const inside=(a:string,b:string)=>{
  const path=relative(a,b)
  return !isAbsolute(path)&&path!=='..'&&!path.startsWith('..'+sep)
}
export function project(directory:string):Project{
  if(typeof directory!=='string'||!isAbsolute(directory)||process.platform==='win32'&&!/^[a-z]:[\\/]/i.test(directory))
    throw Error('请填写本机项目的绝对目录')
  const dir=realpathSync.native(directory)
  if(process.platform==='win32'&&!/^[a-z]:[\\/]/i.test(dir))throw Error('请选择本机磁盘目录')
  const stat=statSync(dir,{bigint:true})
  if(!stat.isDirectory()||parse(dir).root===dir||[root,core,data].some(p=>inside(p,dir)||inside(dir,p)))
    throw Error('请选择独立的项目目录，不能与灵域、运行数据或 Core 重叠')
  return {directory:dir,identity:stat.dev+'-'+stat.ino}
}
export function verifyProject(p:Project){
  const now=project(p.directory)
  if(now.directory!==p.directory||now.identity!==p.identity)throw Error('工作目录已被替换，请重新接入')
  return now
}

// Resolve every component before use. Do not follow junctions, links or alternate streams.
export function locate(p:Project,path:string,create:boolean|'parents'=false){
  if(typeof path!=='string'||!path||isAbsolute(path))throw Error('请使用项目相对路径')
  const parts=path.split(/[\\/]/).filter(x=>x!=='.'&&x!=='')
  let file=p.directory
  for(const [i,name] of parts.entries()){
    if(/[<>:"|?*\x00-\x1f]|[. ]$/.test(name)||/^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(\.|$)/i.test(name))
      throw Error('无效的路径分量')
    file=join(file,name)
    const stat=lstatSync(file,{throwIfNoEntry:false})
    if(!stat&&create==='parents')continue
    if(!stat&&create&&i===parts.length-1)break
    if(!stat)throw Error('文件或父目录不存在')
    if(i<parts.length-1&&!stat.isDirectory())throw Error('父目录不是目录 · '+name)
    if(stat.isSymbolicLink()||!(stat.isDirectory()||stat.isFile())||stat.isFile()&&stat.nlink!==1||
       !inside(p.directory,realpathSync.native(file)))throw Error('不进入链接、设备或目录之外的目标')
  }
  return file
}
export const maxBytes=4*1024*1024
export const digest=(bytes:Buffer)=>createHash('sha256').update(bytes).digest('hex')
export function loadText(file:string){
  const stat=lstatSync(file)
  if(!stat.isFile()||stat.nlink!==1||stat.size>maxBytes)throw Error('只支持 4 MiB 以内的普通文本文件')
  const bytes=readFileSync(file)
  if(bytes.includes(0))throw Error('不读取二进制文件')
  const text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes)
  return {text,version:digest(bytes),bytes:bytes.length}
}
export type WriteArgs={path:string,text:string,version?:string}
export function writeText(p:Project,a:WriteArgs){
  verifyProject(p)
  if(!a||Object.keys(a).some(k=>!['path','text','version'].includes(k))||
    typeof a.text!=='string'||a.text.includes('\0')||!a.text.isWellFormed()||Buffer.byteLength(a.text)>maxBytes)
    throw Error('请提供文件路径和 4 MiB 以内的完整 UTF-8 文本')
  const file=locate(p,a.path,true)
  const bytes=Buffer.from(a.text)
  const previous=existsSync(file)?loadText(file).version:undefined
  if(previous!==a.version)throw Error('文件版本不符，请先读取并核对最新内容')
  const temp=join(dirname(file),'.lingyu-'+randomUUID()+'.tmp')
  try{
    writeFileSync(temp,bytes,{flag:'wx',flush:true})
    verifyProject(p)
    if(locate(p,a.path,true)!==file)throw Error('文件路径已变化')
    if(previous){
      if(loadText(file).version!==previous)throw Error('写入期间文件已改变')
      renameSync(temp,file)
    }else linkSync(temp,file)
  }finally{if(existsSync(temp))unlinkSync(temp)}
  return {path:a.path,created:!previous,previous,version:digest(bytes),bytes:bytes.length}
}
