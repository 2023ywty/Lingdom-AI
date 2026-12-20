import {randomUUIDv7 as uuid} from 'node:crypto'
import {existsSync,mkdirSync,readdirSync,mkdtempSync,rmSync,lstatSync} from 'node:fs'
import {join} from 'node:path'
import {presets,put,validName,type Store} from '../store.ts'
import {excerpts,outline,readPart} from '../structure.ts'
import {publishDirectory} from '../publish.ts'
import type {WorkerFactory} from '../actions.ts'
import {script} from './config.ts'
import type {BranchAction,BranchSummary,Production,TheaterCommand,TheaterView} from './contract.ts'
import {branchRoot,createShow,read,save,summary,uuidPattern,type State} from './ensemble.ts'
import {session} from './session.ts'
import {office} from './office.ts'
import {people} from './office-data.ts'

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
  const listed=()=>[...states.values()].sort((a,b)=>b.created-a.created||b.id.localeCompare(a.id))
  const branches=():BranchSummary[]=>listed().map(s=>({...summary(s),office:!!s.office,cast:s.cast.map(({id,name,address})=>({id,name,address}))}))
  // A structural inspection must not initialize a store or resume the show.
  function structure(show:string,actor:string,name:string,path=''){
    const state=find(show),c=state.cast.find(c=>c.id===actor)
    if(!c||c.name!==name||!validName(name))throw Error('场次、分支与灵不匹配')
    let dir=root
    for(const folder of ['场次',show,'分支',check(actor),'灵',name]){
      dir=join(dir,folder)
      if(!lstatSync(dir).isDirectory())throw Error('分支目录无效')
    }
    if(path)return readPart(dir,path)
    const actions:BranchAction[]=[]
    state.runs.forEach(({id,actor:owner,thought,kind,tick},i)=>{
      if(owner===actor)actions.push({id,thought,kind,tick,order:i+1})
    })
    return {name,people:['默认',...base.names()],items:outline(dir),code:excerpts(base.assets),actions}
  }
  function view(id?:string):TheaterView{
    const list=listed()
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
    const first=cmd.do==='office'
    if(cmd.do==='prepare'||first){
      const id=uuid()
      const p:Production=first?{
        id:uuid(),title:'第一场 · 灵域科技',system:'',model:presets[0],retries:2,seconds:10,skipIdle:true,
        scene:'23:40，写字楼十六楼。员工已经下班，十二台电脑全部关机。北侧长窗映着邻楼的光，南侧门厅亮着夜灯。四处座位同时有了动静。'
      }:{...script(production(cmd.script)),id:cmd.script}
      const seats=first?people.map(({name,entry})=>({name,entry,fields:{domain:'格林童话'}})):cmd.seats
      const stage=mkdtempSync(join(shows,'.prepare-'))
      try{
        const state=createShow(stage,id,p,seats,base,now())
        if(first){
          state.office=office()
          state.cast.forEach((c,i)=>{
            c.address='甲乙丙丁'[i]
            put(join(branchRoot(stage,c.id),'灵',c.name,'自我.md'),people[i].self)
          })
          save(stage,state)
        }
        publishDirectory(stage,join(shows,id))
        states.set(id,state)
      }finally{if(existsSync(stage))rmSync(stage,{force:true,recursive:true})}
      return id
    }
    return open(cmd.id).command(cmd)
  }
  return {view,act,branches,structure,detail:(id:string,run:string)=>open(id).detail(run),
    busy:()=>[...sessions.values()].some(x=>x.busy()),
    close:()=>Promise.all([...sessions.values()].map(x=>x.close()))}
}
