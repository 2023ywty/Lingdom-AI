import type {Envelope} from '../server/letters.ts'
import type {Preview} from '../server/patch.ts'
import type {HeartCommand,Command,FileCommand,PatchCommand,ImageCommand,TerminalCommand,SearchCommand,HttpCommand,EnvironmentCommand,MindToolCommand} from '../server/actions.ts'
import type {Detail,Profile,State,Store} from '../server/store.ts'
import type {BranchSummary,BranchAction} from '../server/theater/contract.ts'

const storageKey='lingyu.core.access'
const ticket=new URLSearchParams(location.hash.slice(1)).get('token')
if(ticket)history.replaceState(null,'',location.pathname+location.search+(new URLSearchParams(location.hash.slice(1)).has('sandbox')?'#sandbox':''))
let access=localStorage.getItem(storageKey)??''

export async function request<T>(path:string,input?:unknown,key=access,signal?:AbortSignal):Promise<T>{
  const headers:Record<string,string>={authorization:'Bearer '+key}
  if(input)headers['content-type']='application/json'
  const response=await fetch('/api/'+path,{method:input?'POST':'GET',headers,body:input?JSON.stringify(input):undefined,redirect:'error',cache:'no-store',signal})
  const data=await response.json()
  if(!response.ok)throw Error(data.error??'未收到有效回执')
  return data.value
}
export async function pair(code:string){
  access=await request<string>('pair',{},code.trim())
  localStorage.setItem(storageKey,access)
}
export async function connect(){
  if(ticket)try{await pair(ticket)}catch(e){if(!access)throw e}
}
export async function enter(){
  await connect()
  return sync()
}
export const sync=()=>request<State>('state')
export type Branch={show:string,actor:string}
export const structure=(id:string,branch?:Branch)=>request<ReturnType<Store['structure']>&{branches:BranchSummary[],actions?:BranchAction[]}>('structure?'+new URLSearchParams({id,...branch}))
export const part=(id:string,path:string,branch?:Branch)=>request<string>('structure?'+new URLSearchParams({id,path,...branch}))
export const spirit=(key:string)=>request<Profile>('spirit?id='+encodeURIComponent(key))
export const compare=(against:string,id:string)=>request<ReturnType<Store['compare']>>('compare?'+new URLSearchParams({against,id}))
export const impressions=(name:string)=>request<ReturnType<Store['impressions']>>('impressions?id='+encodeURIComponent(name))
export const trail=(id:string)=>request<ReturnType<Store['trail']>>('trail?id='+encodeURIComponent(id))
export const linkedFile=(link:string)=>request<string>('trail?id='+encodeURIComponent(link))
export const detail=(key:string)=>request<Detail>('run?id='+encodeURIComponent(key))
export const act=(action:Exclude<Command,HeartCommand|FileCommand|PatchCommand|ImageCommand|TerminalCommand|SearchCommand|HttpCommand|EnvironmentCommand|MindToolCommand|import('../server/actions.ts').SandboxCommand>)=>request<string>('action',action)
export const mindTool=<T>(input:MindToolCommand)=>request<{version:string,result:T}>('action',input)
export const heartAction=(input:HeartCommand)=>request<ReturnType<ReturnType<Store['space']>['apply']>>('action',input)
export const inspectEnvironment=(input:EnvironmentCommand,signal:AbortSignal)=>request<Awaited<ReturnType<Store['environmentFor']>>>('action',input,access,signal)
export const communicate=(args:HttpCommand['args'],signal?:AbortSignal)=>request<import('../server/http.ts').Receipt>('action',{op:'http_request',args},access,signal)
export const httpHistory=()=>request<ReturnType<Store['http']['recent']>>('http')
export const httpRecord=(key:string)=>request<ReturnType<Store['http']['read']>>('http?id='+encodeURIComponent(key))
export const searchAction=(action:SearchCommand,signal:AbortSignal)=>request<import('../server/search.ts').SearchRecord>('action',action,access,signal)
export const searches=()=>request<ReturnType<Store['search']['recent']>>('search')
export const searchRecord=(id:string)=>request<import('../server/search.ts').SearchRecord>('search?id='+encodeURIComponent(id))
export const terminalAction=(action:TerminalCommand,signal?:AbortSignal)=>request<Awaited<ReturnType<Store['terminal']['execute']>>>('action',action,access,signal)
export const imageAction=(action:ImageCommand,signal:AbortSignal)=>request<import('../server/images.ts').ImageData>('action',action,access,signal)
export const patchAction=(action:PatchCommand,signal:AbortSignal)=>request<Preview & {applied?:boolean}>('action',action,access,signal)
export const fileAction=(action:FileCommand,signal:AbortSignal)=>request<Awaited<ReturnType<typeof import('../server/files.ts').files>>|ReturnType<typeof import('../server/project.ts').writeText>>('action',action,access,signal)

export const letter=(id:string)=>request<Envelope & {body:string}>('letter?id='+encodeURIComponent(id))
