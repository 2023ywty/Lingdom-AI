import {hash,randomUUIDv7} from 'node:crypto'
import {lstatSync,mkdirSync,mkdtempSync,readdirSync,readFileSync,renameSync,rmSync,writeFileSync} from 'node:fs'
import {basename,dirname,join,resolve} from 'node:path'
import {deflateRawSync,inflateRawSync} from 'node:zlib'
import {letterLink} from '../letters.ts'
import {publishDirectory} from '../publish.ts'
import {birth,validName} from '../store.ts'

type Unfinished={id:string,status:'running'|'paused',thought:string}
export type Version={id:string,name:string,at:number,action?:string,thought?:string,unfinished:Unfinished[]}
type Row=[path:string,hash?:string,readonly?:1]
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
const digest=(data:Buffer)=>hash('sha256',data,'hex')
const stat=(file:string)=>lstatSync(file,{throwIfNoEntry:false})
function leaf(name:string){
  if(!name||/[\\/:*?"<>|\x00-\x1f]|[. ]$/.test(name)||/^(con|prn|nul|aux|com\d|lpt\d)(\.|$)/i.test(name))
    throw Error('版本中有无效路径')
  return name
}
// Check ancestors before creating a directory or opening a file, including NTFS junctions.
function directory(path:string,create=false):string{
  const parent=dirname(path)
  if(parent!==path)directory(parent,create)
  if(create&&!stat(path))mkdirSync(path)
  if(!lstatSync(path).isDirectory())throw Error('不可跟随链接或使用无效目录 '+path)
  return path
}
function bytes(file:string){
  const s=lstatSync(file)
  if(!s.isFile()||s.nlink!==1)throw Error('版本不接受链接或特殊文件 '+file)
  return readFileSync(file)
}
function stamp(file:string){
  const s=lstatSync(file,{bigint:true})
  if(!s.isFile()||s.nlink!==1n)throw Error('版本不接受链接或特殊文件 '+file)
  return [s.ino,s.size,s.ctimeNs,s.mtimeNs].join(':')
}
const json=(file:string)=>JSON.parse(bytes(file).toString())
function write(file:string,data:Buffer|string){
  const tmp=file+'.'+randomUUIDv7()+'.tmp'
  writeFileSync(tmp,data,{flag:'wx'})
  try{renameSync(tmp,file)}finally{rmSync(tmp,{force:true})}
}

// A version references a compressed file list. Byte-identical files in any
// mind, action, experience or earlier version share one immutable object.
export function versions(root:string){
  root=resolve(root)
  const base=join(root,'版本'),objects=join(base,'对象')
  const known=new Map<string,{key:string,source:string,copy:string}>()
  function index(name:string){
    if(!validName(name))throw Error('版本的灵名无效')
    return join(base,'灵',name)
  }
  function put(data:Buffer){
    const key=digest(data),file=join(objects,key)
    if(!stat(file))write(file,data)
    else if(!bytes(file).equals(data))throw Error('已有版本对象损坏')
    return key
  }
  function get(key:string){
    if(typeof key!=='string'||!/^[0-9a-f]{64}$/.test(key))throw Error('无效版本对象')
    const data=bytes(join(objects,key))
    if(digest(data)!==key)throw Error('版本对象损坏')
    return data
  }
  // Per-store memoization avoids reading every historical receipt on every
  // turn. Revalidate both files, and always verify the bytes when restoring.
  function snapshot(file:string){
    const source=stamp(file),old=known.get(file)
    if(old?.source===source&&old.copy===stamp(join(objects,old.key)))return old.key
    const key=put(bytes(file))
    if(stamp(file)===source)known.set(file,{key,source,copy:stamp(join(objects,key))})
    return key
  }
  function read(name:string,id:string,folder=directory(index(name))):{version:Version,tree:string}{
    if(typeof id!=='string'||!uuid.test(id))throw Error('版本编号无效')
    const {version,tree,checksum}=json(join(folder,id+'.json'))
    if(version?.id!==id||version.name!==name)throw Error('版本与灵不符')
    if(checksum!==digest(Buffer.from(JSON.stringify({version,tree}))))throw Error('版本清单损坏')
    return {version,tree}
  }
  function list(name:string){
    const path=index(name)
    if(!stat(path))return []
    return readdirSync(directory(path)).filter(f=>f.endsWith('.json'))
      .map(f=>read(name,f.slice(0,-5),path).version).sort((a,b)=>b.at-a.at||b.id.localeCompare(a.id))
  }
  // Called synchronously at completion, or explicitly for a current entry.
  // Never synthesize a version from a previous action when restoring.
  function capture(name:string,action?:string):Version{
    const dir=directory(index(name),true)
    if(action!==undefined){
      if(typeof action!=='string'||!uuid.test(action))throw Error('行动编号无效')
      if(stat(join(dir,action+'.json')))return read(name,action).version
    }
    const at=Date.now(),spirit='灵/'+name,shared='往来/信件',refs=spirit+'/'+shared
    const master='原点/'+name+'.md'
    directory(join(root,spirit))
    directory(join(root,'原点'))
    const origin=bytes(join(root,master))
    if(birth(origin.toString()).name!==name||!bytes(join(root,spirit,'原点.md')).equals(origin))
      throw Error('原点未与封存版本一致')
    directory(objects,true)
    const rows:Row[]=[],unfinished:Unfinished[]=[],received=new Set<string>()
    function walk(path:string){
      const file=join(root,path),s=lstatSync(file)
      if(s.isDirectory()){
        rows.push([path])
        for(const child of readdirSync(file).sort()){
          if(path===refs&&child.endsWith('.md')&&uuid.test(child.slice(0,-3))&&!includeLetter(child.slice(0,-3)))continue
          walk(path+'/'+leaf(child))
        }
      }else{
        const key=snapshot(file)
        rows.push(s.mode&0o200?[path,key]:[path,key,1])
      }
    }
    function includeLetter(id:string){
      const path=shared+'/'+id,folder=directory(join(root,path))
      const envelope=json(join(folder,'信封.json'))
      if(envelope.id!==id||envelope.link!==letterLink(id)||![envelope.from,envelope.to].includes(name))
        throw Error('信件与本灵不符')
      const history=stat(join(folder,'历史'))
      // The original inbox may already contain the index while delivery is pending.
      if(!history&&envelope.to===name&&!received.has(id)&&!manual.includes(name))return false
      walk(path)
      if(!history)rows.push([path+'/历史',put(Buffer.alloc(0))])
      return true
    }
    const personal=join(root,'往来','亲自收发.json')
    const manual:string[]=stat(personal)?json(join(directory(dirname(personal)),basename(personal))):[]
    let thought:string|undefined,ended:number|undefined,latest=0
    for(const file of readdirSync(directory(join(root,'行动'))).sort()){
      const id=file.slice(3)
      if(!/^(唤醒|收信|启蒙)-/.test(file)||!uuid.test(id))continue
      const folder=directory(join(root,'行动',file)),command=join(folder,'行动.json')
      if(!stat(command))continue
      const spec=json(command)
      if(spec.name!==name||spec.mode==='trial')continue
      if(spec.mode==='letter')received.add(id)
      const title=spec.pause?.thought??spec.thought??(spec.mode==='letter'?id:'启蒙')
      if(spec.status==='running'||spec.status==='paused')unfinished.push({id,status:spec.status,thought:title})
      else if(spec.status==='done'){
        latest=Math.max(latest,spec.ended)
        if(id===action){thought=title;ended=spec.ended}
      }
      walk('行动/'+file)
    }
    if(action&&(!ended||ended!==latest))throw Error('仅可在完整行动结束时保存版本')
    walk(master)
    walk(spirit)
    const version:Version={id:action??randomUUIDv7(),name,at:ended??at,unfinished}
    if(action)Object.assign(version,{action,thought})
    const tree=put(deflateRawSync(JSON.stringify(rows)))
    const checksum=digest(Buffer.from(JSON.stringify({version,tree})))
    write(join(dir,version.id+'.json'),JSON.stringify({version,tree,checksum}))
    return version
  }
  function restore(name:string,id:string,destination:string):Version{
    const {version,tree}=read(name,id)
    directory(objects)
    const rows:Row[]=JSON.parse(inflateRawSync(get(tree)).toString())
    const target=resolve(destination)
    if(stat(target))throw Error('入场目录已存在，不能覆盖')
    const parent=directory(dirname(target),true)
    const stage=mkdtempSync(join(parent,'.entry-'))
    try{
      for(const [path,key,readonly] of rows){
        const file=join(stage,...path.split('/').map(leaf))
        if(key===undefined)mkdirSync(file,{recursive:true})
        else{
          mkdirSync(dirname(file),{recursive:true})
          writeFileSync(file,get(key),{flag:'wx',mode:readonly?0o444:0o666})
        }
      }
      publishDirectory(stage,target)
      return version
    }finally{if(stat(stage))rmSync(stage,{recursive:true,force:true})}
  }
  return {capture,list,restore}
}
