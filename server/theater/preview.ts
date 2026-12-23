import {execFile} from 'node:child_process'
import {cp,lstat,mkdtempDisposable} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,relative,sep} from 'node:path'
import {isDeepStrictEqual} from 'node:util'
import {binary} from '../entry.ts'
import {groupMaterials} from '../materials.ts'
import {modelCatalog,storage,type Store} from '../store.ts'
import type {OpeningPreview,OpeningRequest,OpeningSeat} from './contract.ts'
import {branchRoot,minds,type State} from './ensemble.ts'
import {binding,opening,planAction,stageFrame} from './plan.ts'

// The ordinary action setup initializes files and corrects defaults. Do that only
// on a disposable branch, with the same documents and the selected parent action.
async function copyBranch(source:string,target:string,parent?:{id:string}){
  if(!(await lstat(join(source,'..'))).isDirectory())throw Error('分支目录无效')
  await cp(source,target,{recursive:true,filter:async file=>{
    const [top,run]=relative(source,file).split(sep)
    if(top&&!['灵','原点','行动','往来'].includes(top))return false
    if(top==='行动'&&run&&(!parent||!run.endsWith('-'+parent.id)))return false
    const stat=await lstat(file)
    if(!stat.isDirectory()&&(!stat.isFile()||stat.nlink!==1))throw Error('预览不读取链接或特殊文件')
    return true
  }})
}

function assemble(core:string,store:Store,run:ReturnType<Store['stageRun']>,tick:number){
  const frame=stageFrame(store,{...run,round:0,text:'',stopping:false},tick,1)
  return new Promise<OpeningRequest>((resolve,reject)=>{
    const child=execFile(join(core,binary),['--preview-opening',run.id,run.model,run.effort,modelCatalog],{
      cwd:core,windowsHide:true,timeout:30000,maxBuffer:64*1024*1024,encoding:'utf8',
      env:{...process.env,LINGYU_STAGE_ROOT:store.root}
    },(error,stdout,stderr)=>{
      if(error)return reject(Error('Core 预览失败 · '+(stderr.trim()||error.message)))
      try{
        const {at,thread_id,...request}=JSON.parse(stdout)
        if(request.model!==run.model||request.effort!==run.effort||typeof request.base!=='string'||
           request.tick!==tick||request.thought!==run.thought||!request.tools||!groupMaterials(request))
          throw Error('Core 返回的首份上下文不完整')
        resolve(request)
      }catch(e){reject(e)}
    })
    child.stdin!.on('error',()=>{}).end(JSON.stringify(frame)+'\n')
  })
}

export async function previewOpening(base:Store,core:string,dir:string,state:State):Promise<OpeningPreview>{
  if(state.phase!=='ready'||state.office)throw Error('仅可预览待开幕的通用场次')
  const at=Date.now(),snapshot=structuredClone(state),s=structuredClone(snapshot)
  const targets=new Map(s.cast.map(c=>[c.id,minds({root:branchRoot(dir,c.id)},c,s)]))
  const seats:OpeningSeat[]=[]
  for(const c of s.cast){
    if(s.script.dialogue&&c===s.cast[1])s.tick=1
    const seat={actor:c.id,address:c.address,name:c.name}
    try{
      const plan=planAction(s,c,opening(c),a=>targets.get(a.id)!)
      if(!plan.create)throw Error(plan.reason)
      await using temp=await mkdtempDisposable(join(tmpdir(),'lingyu-preview-'))
      await copyBranch(branchRoot(dir,c.id),temp.path,plan.parent)
      const store=storage(temp.path,base.assets,undefined,true,{...base,target:binding(s)})
      store.enforce()
      const request=await assemble(core,store,plan.create(store),s.tick)
      seats.push({...seat,parent:plan.parent,request})
    }catch(e){seats.push({...seat,error:e instanceof Error?e.message:String(e)})}
  }
  if(!isDeepStrictEqual(state,snapshot))throw Error('场次在预览期间已变化，请重新查看')
  return {id:s.id,at,seats}
}
