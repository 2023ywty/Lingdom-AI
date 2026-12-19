import {randomUUIDv7 as uuid} from 'node:crypto'
import {existsSync,mkdirSync,readdirSync,mkdtempSync,rmSync,lstatSync} from 'node:fs'
import {join} from 'node:path'
import {presets,put,type Store} from '../store.ts'
import {publishDirectory} from '../publish.ts'
import type {WorkerFactory} from '../actions.ts'
import {script} from './config.ts'
import type {Production,TheaterCommand,TheaterView} from './contract.ts'
import {createShow,read,summary,type State} from './ensemble.ts'
import {session} from './session.ts'

const uuidPattern=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/
function check(id:string){
  if(typeof id!=='string'||!uuidPattern.test(id))throw Error('剧场或场次编号无效')
  return id
}
export function theater(base:Store,core:string,worker?:WorkerFactory,now=Date.now){
  const root=join(base.root,'小剧场'),scripts=join(root,'剧场'),shows=join(root,'场次')
  for(const dir of [root,scripts,shows])mkdirSync(dir,{recursive:true})
  const sessions=new Map<string,ReturnType<typeof session>>()
  const states=new Map<string,State>()
  function load(id:string){
    const dir=join(shows,check(id))
    if(!lstatSync(dir).isDirectory())throw Error('无效的场次目录')
    const s=read<State>(join(dir,'场次.json'))
    if(s.id!==id||s.cast.some(c=>!uuidPattern.test(c.id)))throw Error('场次信息不一致')
    if(s.phase==='running'||s.phase==='opening'||s.runs.some(r=>r.status==='running')){
      const restored=session(dir,s,base.assets,core,worker,now,base)
      restored.recover()
      sessions.set(id,restored)
    }
    states.set(id,s)
  }
  for(const id of readdirSync(shows).filter(x=>uuidPattern.test(x))){
    try{load(id)}catch(e){console.error('场次记录无法读取',id,e)}
  }
  function find(id:string){
    const s=states.get(check(id))
    if(!s)throw Error('场次不存在')
    return s
  }
  function open(id:string){
    const state=find(id)
    if(!sessions.has(id))sessions.set(id,session(join(shows,id),state,base.assets,core,worker,now,base))
    return sessions.get(id)!
  }
  function production(id:string){
    const file=join(scripts,check(id)+'.json')
    if(!existsSync(file)||!lstatSync(file).isFile())throw Error('剧场不存在')
    const p=read<Production>(file)
    return {...p,id}
  }
  function view(id?:string):TheaterView{
    const list=[...states.values()].sort((a,b)=>b.created-a.created||b.id.localeCompare(a.id))
    const selected=id?find(id):list[0]
    const people=base.names().map(name=>{
      try{return {name,versions:base.history.list(name)}}
      catch(e){console.error('版本记录无法读取',name,e);return {name,versions:[]}}
    })
    const library=readdirSync(scripts).filter(f=>f.endsWith('.json')&&uuidPattern.test(f.slice(0,-5))).sort().reverse().flatMap(f=>{
      try{return [production(f.slice(0,-5))]}catch(e){console.error('剧场记录无法读取',f,e);return []}
    })
    return {models:presets,people,scripts:library,
      shows:list.map(summary),show:selected?open(selected.id).inspect():undefined}
  }
  function act(cmd:TheaterCommand){
    if(cmd.op!=='theater')throw Error('无效操作')
    if(cmd.do==='save'){
      const id=uuid()
      put(join(scripts,id+'.json'),JSON.stringify({...script(cmd.script),id}))
      return id
    }
    if(cmd.do==='prepare'){
      const id=uuid(),p={...script(production(cmd.script)),id:cmd.script},stage=mkdtempSync(join(shows,'.prepare-'))
      try{
        const state=createShow(stage,id,p,cmd.seats,base,now())
        publishDirectory(stage,join(shows,id))
        states.set(id,state)
      }finally{if(existsSync(stage))rmSync(stage,{force:true,recursive:true})}
      return id
    }
    return open(cmd.id).command(cmd)
  }
  return {view,act,detail:(id:string,run:string)=>open(id).detail(run),
    busy:()=>[...sessions.values()].some(x=>x.busy()),
    close:()=>Promise.all([...sessions.values()].map(x=>x.close()))}
}
