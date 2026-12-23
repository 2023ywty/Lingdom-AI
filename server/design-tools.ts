import {execFile} from 'node:child_process'
import {join} from 'node:path'
import {binary,core} from './entry.ts'
import {accessFor,capabilities,mailAccess,presets,stageAccess,validName,type Entry,type Store,type ToolAccess,type ToolMode} from './store.ts'
import {officeSeats,seatAddress} from './theater/ensemble.ts'
import type {theater} from './theater/index.ts'
import {fileModes} from './environment.ts'

export type Setting='template'|'spirit'|'wake'|'receive'|'stage'|'office'|'native'|'speak'|'show'
export type ToolSetup={setting?:Setting,model?:string,workspace?:boolean,names?:string[],show?:string,modes?:Partial<ToolAccess>}
export type Declaration=Entry&{tools:{name:string,description:string,tools:{name:string,description:string,parameters:unknown}[]}[]}
type Encoded={initial:Declaration,members:Record<string,Declaration>,access:Record<string,ToolMode>}
export type ToolBook=Encoded&{
  vision:boolean,model:string,sandbox:boolean,workspace:boolean,
  attach?:Pick<Encoded,'members'|'access'>
}
type StoreView=Pick<Store,'names'|'manual'|'receiveTools'|'receiveModel'>
type Scenes=Pick<ReturnType<typeof theater>,'toolScene'>
const fail=():never=>{throw Error('请检查工具适用场景、模型和名单')}

// The executable's preview branch only constructs selectors and encodes declarations.
function encode(batch:unknown[]):Promise<Encoded[]>{
  return new Promise((resolve,reject)=>{
    const child=execFile(join(core,binary),['--preview-tools'],{cwd:core,windowsHide:true,timeout:10000,maxBuffer:8*1024*1024},(error,stdout)=>{
      if(error)return reject(Error('Core 无法生成工具声明，请检查本机引擎版本。'))
      try{
        const books=JSON.parse(stdout)
        if(!Array.isArray(books)||books.length!==batch.length||books.some(b=>b?.initial?.type!=='additional_tools'||!b.members||!b.access))throw Error()
        resolve(books)
      }catch{reject(Error('未收到完整的 Core 工具声明。'))}
    })
    child.stdin!.on('error',reject)
    child.stdin!.end(JSON.stringify(batch))
  })
}

export async function designTools(store:StoreView,scenes:Scenes,setup:ToolSetup):Promise<ToolBook>{
  if(!setup||typeof setup!=='object'||Array.isArray(setup))fail()
  const {setting='template',names=[],modes={},show,workspace=false}=setup
  if(!Array.isArray(names)||!names.every(validName)||typeof workspace!=='boolean'||!modes||typeof modes!=='object'||Array.isArray(modes))fail()
  const editable=setting==='template'||setting==='spirit'
  if(!editable&&Object.keys(modes).length)fail()
  const model=setting==='receive'?store.receiveModel().model:setting==='wake'?presets[0].model:setup.model??presets[0].model
  const info=capabilities.find(c=>c.model===model)
  if(!info)throw Error('本机模型目录中缺少所选模型，无法判断看图能力。')
  const vision=info.inputs?.includes('image')??false
  let people:string[]=[],access:ToolAccess,sandbox=false
  let stage:{office?:boolean,dialogue?:boolean|'native',sandbox?:{}}|undefined
  switch(setting){
    case 'template':access=accessFor('默认',modes,workspace);break
    case 'spirit':case 'wake':case 'receive':{
      const existing=store.names(),name=names[0]??existing.find(n=>!store.manual().includes(n))
      if(!name||store.manual().includes(name))throw Error('请填写可自主行动的灵名。仅用于推演，不会创建灵。')
      people=[...new Set([...existing,...names])].sort()
      access=setting==='receive'?mailAccess(name,store.receiveTools()):accessFor(name,modes,editable&&workspace)
      break
    }
    case 'stage':case 'office':case 'speak':case 'native':case 'show':{
      const scene=setting==='show'?scenes.toolScene(show??''):{
        office:setting==='office',sandbox:setting!=='office'&&workspace,
        dialogue:setting==='native'?'native' as const:setting==='speak',
        people:setting==='stage'?['公开',...names.map(seatAddress)]:setting==='office'?['公开',...officeSeats]:[]
      }
      if(setting==='stage'&&!names.length)throw Error('请至少填写一位入场的灵。')
      people=scene.people
      sandbox=scene.sandbox
      stage={office:scene.office,dialogue:scene.dialogue,sandbox:sandbox?{}:undefined}
      access=stageAccess('场内分支',scene.dialogue,sandbox)
      break
    }
    default:return fail()
  }
  const input={access,stage,people,vision,incoming:setting==='receive'}
  const project=stage?sandbox:editable&&workspace
  const batch=[input]
  if(!project&&access.environment!=='off'){
    const after=fileModes(modes.files??'initial',modes.write_file??'initial')
    batch.push({...input,access:{...access,...after}})
  }
  const [book,attached]=await encode(batch)
  const attach=attached&&{access:attached.access,members:Object.fromEntries(Object.entries(attached.members).filter(([k])=>book.access[k]==='off'))}
  return {...book,model,vision,sandbox,workspace:project,attach}
}
