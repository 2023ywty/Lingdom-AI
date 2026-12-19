import {publishDirectory} from './publish.ts'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {closeSync,cpSync,existsSync,lstatSync,mkdirSync,mkdtempSync,openSync,readFileSync,readdirSync,readSync,writeFileSync} from 'node:fs'
import {basename,join} from 'node:path'
import {isDeepStrictEqual} from 'node:util'
import {access,binary,core,data,root} from './entry.ts'

const home=join(root,'../灵域·AI-备份')
const repos=[root,core]
const git=(cwd:string,...args:string[])=>execFileSync('git',args,{cwd,windowsHide:true,encoding:'utf8'}).trim()
// Snapshots include arbitrary binary responses and terminal workspace files.
const buffer=Buffer.allocUnsafe(1024*1024)
function hash(file:string){
  const h=createHash('sha256'),fd=openSync(file,'r')
  try{
    for(let n;(n=readSync(fd,buffer))>0;)h.update(buffer.subarray(0,n))
    return h.digest('hex')
  }finally{closeSync(fd)}
}
const ensure=(ok:boolean,reason:string)=>{if(!ok)throw Error(reason)}
function inventory(dir:string){
  const entries:Record<string,string>={}
  function walk(key:string){
    const path=join(dir,key)
    const st=lstatSync(path)
    if(st.isFile())entries[key]=hash(path)
    else{
      ensure(st.isDirectory(),'不复制链接或特殊文件 '+key)
      entries[key]='directory'
      for(const name of readdirSync(path).sort())walk(key+'/'+name)
    }
  }
  walk('.')
  return entries
}
function versions(){
  return Object.fromEntries([...repos,join(core,'upstream')].map(dir=>{
    ensure(!git(dir,'status','--porcelain'),'有未提交的源码 '+dir)
    return [basename(dir),git(dir,'rev-parse','HEAD')]
  }))
}
function backup(){
  ensure(!existsSync(access),'请先正常停止本机服务')
  const heads=versions(),files=inventory(data)
  const helper=join(core,binary)
  const helperHash=existsSync(helper)?hash(helper):undefined
  const stage=mkdtempSync(join(home,'.pending-'))
  const bundles:Record<string,string>={}
  for(const dir of repos){
    const file=join(stage,basename(dir)+'.bundle')
    git(dir,'bundle','create',file,'--all')
    git(dir,'bundle','verify',file)
    bundles[basename(dir)]=hash(file)
  }
  const copy=join(stage,basename(data))
  cpSync(data,copy,{recursive:true,errorOnExist:true,force:false})
  ensure(isDeepStrictEqual(files,inventory(copy))&&isDeepStrictEqual(files,inventory(data)),'备份时数据发生变化')
  ensure(!existsSync(access)&&isDeepStrictEqual(heads,versions()),'服务已启动或源码发生变化')
  if(helperHash)ensure(hash(helper)===helperHash,'备份时 Core 程序发生变化')
  writeFileSync(join(stage,'manifest.json'),JSON.stringify({version:1,heads,bundles,files,helperHash},null,2))
  const target=join(home,new Date().toISOString().replace(/[:.]/g,'-'))
  publishDirectory(stage,target)
  console.log('快照已校验',target)
}
function restore(name:string,withHelper:boolean){
  ensure(/^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z$/.test(name),'请输入快照目录名')
  const snapshot=join(home,name)
  const manifest=JSON.parse(readFileSync(join(snapshot,'manifest.json'),'utf8'))
  const source=join(snapshot,basename(data))
  ensure(manifest.version===1&&isDeepStrictEqual(inventory(source),manifest.files),'数据损坏或格式未知')
  for(const repo of repos)ensure(hash(join(snapshot,basename(repo)+'.bundle'))===manifest.bundles[basename(repo)],'源码包校验失败')
  const helper=join(core,binary)
  if(withHelper)ensure(manifest.helperHash&&existsSync(helper)&&hash(helper)===manifest.helperHash,
    '本机 Core 程序与快照不匹配或没有哈希记录。省略 --with-helper 可只恢复源码和数据。')
  const dest=mkdtempSync(join(home,'恢复检查-'))
  for(const repo of repos){
    const dir=basename(repo)
    git(dest,'clone','-q','-c','core.autocrlf=false',join(snapshot,dir+'.bundle'),dir)
    ensure(git(join(dest,dir),'rev-parse','HEAD')===manifest.heads[dir],'恢复的提交不一致')
  }
  if(withHelper){
    const copy=join(dest,basename(core),binary)
    cpSync(helper,copy,{force:false,errorOnExist:true})
    ensure(hash(copy)===manifest.helperHash,'恢复检查中的 Core 程序校验失败')
  }
  const target=join(dest,basename(data))
  cpSync(source,target,{recursive:true,force:false,errorOnExist:true})
  ensure(isDeepStrictEqual(inventory(target),manifest.files),'复原校验失败')
  console.log('恢复到新目录，未覆盖现役数据',dest,'上游版本',manifest.heads.upstream)
}
const [mode,name,option,...extra]=process.argv.slice(2)
mkdirSync(home,{recursive:true})
if(mode==='backup'&&name===undefined)backup()
else if(mode==='restore'&&name&&!extra.length&&(option===undefined||option==='--with-helper'))restore(name,option==='--with-helper')
else throw Error('支持 backup 或 restore 快照目录名 [--with-helper]')
