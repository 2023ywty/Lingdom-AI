import {editPause,letterIncluded,type PausedEdit} from './mind-tool.ts'
import {versions} from './theater/versions.ts'
import {defaults as spiritDefaults,initializeMind,restoreOrigin} from './defaults.ts'
import {outline,readPart,excerpts} from './structure.ts'
import {actionLogs,saveExperience,actionTrail,finishedAction,readActionFile} from './trail.ts'
import {usage} from './usage.ts'
import {heartSpace,trialSnapshot,reviewer,period,tickAt,type Delivery,type HeartInput,type StageHeart} from './heart.ts'
import {add,boundary,type Entry as Interaction,type Message} from './interactions.ts'
import {environment,fileModes,modify,type Environment,type EnvironmentArgs,type Scope} from './environment.ts'
import {communications} from './http.ts'
import {searches,type SearchTransport} from './search.ts'
import {terminals} from './terminal.ts'
import {sandbox} from './sandbox/index.ts'
import type {BoxScope} from './sandbox/contract.ts'
import type {Attachment} from './images.ts'
import type {Preview} from './patch.ts'
import {project,verifyProject,type Project} from './project.ts'
import {workbenchClock,type Timing} from './clock.ts'
import {publishDirectory} from './publish.ts'
import {budget,checkpoint,hasNextRequest,resultPending,type Pause,type Segment} from './segments.ts'
import {appendFileSync,existsSync, readFileSync, writeFileSync, readdirSync, lstatSync, mkdirSync, cpSync, renameSync, rmSync} from 'node:fs'
import {materialChanges,measure,textDifference} from './context.ts'
import {isDeepStrictEqual} from 'node:util'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {randomUUID, randomUUIDv7} from 'node:crypto'

import {batchMinutes,letterLink,letters,type Envelope} from './letters.ts'

const defaults = [
  {model:'gpt-6-luna', effort:'low'},
  {model:'gpt-6-luna', effort:'high'},
  {model:'gpt-6.2-sol', effort:'high'}
]
type CatalogItem={slug:string,visibility:string,context_window?:number,input_modalities?:string[],use_responses_lite?:boolean,supported_reasoning_levels:{effort:string}[]}
export const modelCatalog=join(process.env.CODEX_HOME||join(homedir(),'.codex'),'models_cache.json')
function catalog():CatalogItem[]{
  try{
    const data=json<{models:CatalogItem[]}>(modelCatalog)
    return data.models.filter(m=>m.visibility==='list'&&/^[a-zA-Z0-9_.-]+$/.test(m.slug)&&Array.isArray(m.supported_reasoning_levels))
  }catch{return []}
}
const models=catalog()
export const capabilities=models.map(m=>({model:m.slug,window:m.context_window,inputs:m.input_modalities,lite:m.use_responses_lite,efforts:m.supported_reasoning_levels.map(r=>r.effort)}))
export const presets=[...defaults,...capabilities.flatMap(m=>m.efforts.map(effort=>({model:m.model,effort}))).filter(p=>!defaults.some(d=>d.model===p.model&&d.effort===p.effort))]
export type Scene='被唤醒'|'收信寄信'|'格林童话·梳理印象'
const channels=['request_input','notify','clock_wait'] as const
export type Channels=Partial<Record<typeof channels[number],'off'|'deferred'|'confirm'>>
export type Model={model:string,effort:string}
export type Mode = 'trial'|'first'|'letter'|'wake'
export type ToolMode='initial'|'deferred'|'off'
export const hostTools=['clock_now','send_letter','request_input','clock_wait','files','write_file','apply_patch','view_image','terminal','web_search','http_request','environment','notify'] as const
export type ToolAccess=Record<typeof hostTools[number],ToolMode>
export function accessFor(name:string,input:Partial<ToolAccess>={},workspace?:Project|boolean):ToolAccess{
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.entries(input).some(([k,v])=>
    !hostTools.includes(k as HostTool)||!['initial','deferred','off'].includes(v)))throw Error('无效的工具设置')
  if(name==='默认'&&input.send_letter&&input.send_letter!=='off')throw Error('默认模板不能寄信')
  const mode=workspace?'initial':'off'
  const files=input.files??mode,write_file=input.write_file??mode
  if(!workspace&&(files==='initial'||write_file==='initial'))throw Error('请先填写工作目录')
  if(input.apply_patch!==undefined&&input.apply_patch!==write_file)throw Error('补丁与写入共用加载设置')
  if(input.view_image!==undefined&&input.view_image!==files)throw Error('看图与读取共用加载设置')
  return {environment:input.environment??'deferred',http_request:input.http_request??'deferred',web_search:input.web_search??'deferred',terminal:input.terminal??'initial',...(workspace?fileModes(files,write_file):fileModes('off','off')),notify:input.notify??'deferred',clock_wait:input.clock_wait??'deferred',request_input:input.request_input??'deferred',clock_now:input.clock_now??'deferred',send_letter:input.send_letter??(name==='默认'?'off':'initial')}
}
export function mailAccess(name:string,options:Channels){
  const access=accessFor(name)
  for(const key of channels)if(options[key]==='off')access[key]='off'
  return access
}
export const stageAccess=(name:string,dialogue?:boolean|'native',sandbox=false)=>
  accessFor(name,dialogue?{send_letter:'off'}:{},sandbox)
export type HostTool=keyof ToolAccess
export type Approval={preview?:Preview,wait?:Timing,options?:string[],question?:string,token:string,call:string,tool:HostTool,args:unknown,expires:number}
const permission=(tool:HostTool)=>tool==='apply_patch'?'write_file':tool==='view_image'?'files':tool
function confirmations(names:HostTool[]=[]){
  if(!Array.isArray(names)||names.some(name=>!hostTools.includes(name)))throw Error('无效的确认设置')
  return [...new Set(names.map(permission))]
}
export type Run = Model & {directory?:string,steps?:number,confirmTools?:HostTool[],toolAccess?:Partial<ToolAccess>,timeout?:number,name:string,mode:'trial'|'first',system:string,origin:string}
export type Status = 'running'|'paused'|'done'|'stopped'|'limited'|'repeated'|'failed'|'interrupted'|'unknown'
type Baseline={id:string,round:number,heart:string,thread?:string}|{id:string,thread:string,heart?:never,round?:never}
type SceneInput={dialogue?:boolean|'native',peer?:string,context:string,office?:boolean,sandbox?:{id:string,show:string},scope?:BoxScope,parent?:{id:string,round:number,mode?:string},judge?:{targets:string[],retries:number}}
type StageStart={thought:string,stage:SceneInput,people:string[],retryOf?:string,retryRound?:number,retryThread?:string,inbox?:Message[]}
type Spec = Model & Scope & {toolEdition?:'lingyu',stage?:SceneInput,weave?:boolean,thought?:string,delivery?:Delivery,interactive?:boolean,inbox?:Message[],steps?:number,segments?:Segment[],pause?:Pause,seal?:string,variantOf?:string,retryOf?:string,retryRound?:number,retryThread?:string,timeout?:number,name:string,mode:Mode,letterInSystem?:boolean,people:string[],started:number,status:Status,error?:string,ended?:number,forced?:boolean}
export type Live = {thought?:string,waitingTick?:number,next?:number,closed?:boolean,communicating?:boolean,searching?:boolean,watch?:{path:string,ms:number},pausing?:boolean,after?:number,pending?:Approval,id:string, name:string, mode:Mode, round:number, text:string, stopping:boolean}
type Content={type?:string,text?:string,detail?:string,image_url?:string}
export type Entry = {type:string,phase?:string|null,namespace?:string,call_id?:string, role?:string, name?:string,arguments?:string,content?:Content[],output?:string|Content[]}
export type Heart = {model:string,effort:string,base:string,parts:{key:string,source:string,items:Entry[]}[]}
export type Usage = {input_tokens:number,output_tokens:number,total_tokens:number,reasoning_output_tokens:number,cached_input_tokens:number,cache_write_input_tokens:number}
export type Receipt = {end_turn?:boolean|null,at?:number, elapsed_ms:number,duration_ms?:number,model:string,effort:string,response_id:string,items:Entry[],usage:Usage|null,reasoning_removals?:Record<string,number>|null}
export type Request = {tick?:number,thread_id?:string,at:number,tools?:{registered:string[],visible:string[],access?:Record<string,ToolMode>},thought:string,base:string,keys:string[],input:Entry[],parts?:{key:string,source:string,count:number}[]}
const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/
export const validName=(s:string)=>typeof s==='string' && s===s.trim() && /^[\p{L}\p{N}· _-]{1,64}$/u.test(s) && !/^(默认|CON|AUX|NUL|PRN|COM\d|LPT\d)$/i.test(s)
const files=(p:string)=>readdirSync(p,{withFileTypes:true}).filter(e=>e.isFile()).map(e=>e.name).sort()
const folders=(p:string)=>readdirSync(p,{withFileTypes:true}).filter(e=>e.isDirectory()).map(e=>e.name).sort()
function read(path:string){
  if(!lstatSync(path).isFile()) throw Error('无法读取文件')
  return readFileSync(path,'utf8')
}
function json<T>(path:string):T {return JSON.parse(read(path))}
// Parts count model input items, not characters. Use the actual request when
// a subsequent tool has already replaced the local selection.
function requestParts(request:Request){
  let offset=0
  return request.parts?.map(({count,key,source})=>{
    const items=request.input.slice(offset,offset+count)
    offset+=count
    return {key,source,items}
  })
}
export function put(path:string,value:string){
  const tmp=path+'.'+randomUUID()+'.tmp'
  writeFileSync(tmp,value,{flag:'wx'})
  try {renameSync(tmp,path)} finally {rmSync(tmp,{force:true})}
}

export function birth(text:string){
  const row=text.split(/^## 诞生\s*$/m)[1]?.split(/^## /m)[0].trim().split(/\r?\n/)[2]
  const [,name,domain,by,method]=row?.split('|').map(v=>v.trim())??[]
  return {name,domain,by,method}
}
function createOrigin(template:string,name:string,fields:Record<string,string>){
  const {domain='',by='',idea='',wish='',relations=''}=fields
  if([domain,by].some(s=>/[|\r\n]/.test(s)))throw Error('域和唤醒者请各填一行，不含竖线')
  const sections:Record<string,string>={'最初的念头':idea,'唤醒祈愿':wish,'初始关系':relations}
  // Match only the original template. Submitted Markdown may quote another section's heading.
  const text=template.replace('| | | | 祈愿 |',()=>['',name,domain,by,'祈愿',''].join(' | ').trim())
    .split(/(?=^## )/m).map(block=>{
      const key=block.split(/\r?\n/,1)[0].slice(3)
      const extra=sections[key]
      if(!extra?.trim())return block
      const body=block.trimEnd()
      return body+'\n\n'+extra+block.slice(body.length)
    }).join('')
  if(birth(text).name!==name)throw Error('默认原点的诞生表已改变')
  return text
}

type Services={root:string,terminal:ReturnType<typeof terminals>,http:ReturnType<typeof communications>,search:ReturnType<typeof searches>,boxes:ReturnType<typeof sandbox>,target?:SceneInput['sandbox']}
export function storage(root:string,assets:string,searchTransport?:SearchTransport,branch=false,shared?:Services,toolEdition:'lingyu'|'legacy'='lingyu'){
  const history=versions(root)
  const spirits=join(root,'灵'), evidence=join(root,'行动')
  const source=join(assets,'灵/默认')
  for(const dir of [spirits,evidence])mkdirSync(dir,{recursive:true})
  const originals=join(root,'原点')
  mkdirSync(originals,{recursive:true})
  const master=(name:string)=>join(originals,name+'.md')
  const template=read(join(source,'原点.md'))
  // Keep one trusted in-memory copy for the lifetime of this service.
  const sealed=new Map([['默认',template]])
  const original=(name:string)=>{
    const text=sealed.get(name)
    if(text===undefined)throw Error('未找到封存的原点 '+name)
    return text
  }
  const unavailable=new Map<string,string>()
  const names=()=>folders(spirits).filter(name=>validName(name)&&sealed.has(name))
  for(const name of folders(spirits).filter(validName)){
    try{
      const path=master(name)
      if(!existsSync(path))throw Error('原点封存缺失，请从备份恢复 '+path)
      const text=read(path)
      if(birth(text).name!==name)throw Error('封存原点与灵名不符 '+path)
      sealed.set(name,text)
    }catch(e){
      unavailable.set(name,String(e))
      console.error('未载入灵',name,e)
    }
  }
  const spirit=(name:string)=>{
    if(unavailable.has(name))throw Error(unavailable.get(name))
    if(name!=='默认'&&!names().includes(name))throw Error('找不到这个灵')
    return name==='默认'?source:join(spirits,name)
  }
  const origin=(name:string)=>read(join(spirit(name),'原点.md'))
  const applyDefaults=spiritDefaults(source,put)
  if(!branch)initializeMind(source,'启蒙')
  function enforce(){
    for(const name of branch?names():['默认',...names()]){
      const base=name==='默认'?source:join(spirits,name)
      try{
        const text=original(name)
        restoreOrigin(base,text,put)
        if(name!=='默认'){
          const file=master(name)
          if(!existsSync(file))writeFileSync(file,text,{flag:'wx',mode:0o444})
          else if(read(file)!==text)put(file,text)
        }
      }
      catch(e){console.error('原点校正失败',name,e)}
      try{applyDefaults(base,{tick:true})}catch(e){console.error('初始文件校正失败',base,e)}
    }
  }
  // Opening archived theater details must not apply today's template to a past branch.
  if(!branch)enforce()
  const mail=letters(root,names)
  const timer=workbenchClock(),terminal=shared?.terminal??terminals(root)
  const http=shared?.http??communications(root)
  const search=shared?.search??searches(root,searchTransport)
  const boxes=shared?.boxes??sandbox(root,assets),target=shared?.target
  function checkTarget(s:Spec){
    if(!isDeepStrictEqual(target,s.stage?.sandbox)||target&&s.project)throw Error('行动与本场沙箱不一致，已停止操作')
  }
  const terminalRoot=shared?.root??root
  const contexts=join(root,'系统上下文')
  function systemFor(scene:Scene){
    if(scene!=='被唤醒'&&scene!=='收信寄信'&&scene!=='格林童话·梳理印象')throw Error('未知系统上下文')
    const file=join(contexts,scene+'.md')
    if(existsSync(file))return read(file)
    return scene==='格林童话·梳理印象'?read(join(assets,'域/格林童话/梳理印象.md')).trimEnd():''
  }
  function saveSystem(scene:Scene,previous:string,text:string){
    if(typeof text!=='string'||systemFor(scene)!==previous)throw Error('请重新打开，核对系统上下文')
    mkdirSync(contexts,{recursive:true})
    put(join(contexts,scene+'.md'),text)
  }
  const manualFile=join(root,'往来/亲自收发.json')
  const manual=()=>existsSync(manualFile)?json<string[]>(manualFile):[]
  const settings=join(root,'往来/收信设置.json')
  function modelFor(input:Model){
    const preset=presets.find(p=>p.model===input.model&&p.effort===input.effort)
    if(!preset)throw Error('请检查模型和思考强度')
    return preset
  }
  const receiveModel=()=>existsSync(settings)?modelFor(json<Model>(settings)):presets[0]
  const receiveTools=():Channels=>existsSync(settings)?json<{channels?:Channels}>(settings).channels??{}:{}
  function configure(input:Model&{channels?:Channels}){
    const options=input.channels===undefined?receiveTools():input.channels
    if(!options||typeof options!=='object'||Array.isArray(options)||Object.entries(options).some(([key,v])=>
      !channels.some(c=>c===key)||!['deferred','off','confirm'].includes(v)))throw Error('无效的收信交互设置')
    const preset=modelFor(input)
    mkdirSync(join(root,'往来'),{recursive:true})
    put(settings,JSON.stringify({...preset,channels:options}))
  }
  const receiptDir=(id:string)=>join(evidence,'收信-'+id)
  const pending=()=>{
    const personal=manual()
    return mail.list(id=>!existsSync(join(root,'往来','信件',id,'历史'))&&!existsSync(join(receiptDir(id),'行动.json'))).filter(e=>!personal.includes(e.to)).reverse()
  }
  const path=(id:string)=>{
    if(typeof id!=='string'||!uuid.test(id))throw Error('记录编号无效')
    const wake=join(evidence,'唤醒-'+id)
    const dir=existsSync(wake)?wake:existsSync(receiptDir(id))?receiptDir(id):join(evidence,'启蒙-'+id)
    if(!lstatSync(dir).isDirectory())throw Error('找不到记录')
    return dir
  }
  function trail(id:string){
    const dir=path(id)
    const file=join(dir,'行动.json')
    const spec=existsSync(file)?json<Spec>(file):undefined
    const completed=spec?.ended&&spec.status!=='paused'&&spec.status!=='running'
      ?finishedAction(id,dir,spec.status,spec.ended):undefined
    return {index:completed?.trail??actionTrail(id,dir),last:completed?.last}
  }
  function linkedFile(link:string,name?:string){
    const keys=link.split('/')
    if(keys.length!==3||keys[0]!=='行动')throw Error('行动索引无效')
    const dir=path(keys[1])
    if(name!==undefined){
      const spec=json<Spec>(join(dir,'行动.json'))
      if(spec.name!==name||spec.mode==='trial')throw Error('请使用本灵的本体行动索引')
    }
    return readActionFile(dir,keys[2])
  }
  const ids=()=>folders(evidence).filter(s=>/^(启蒙|收信|唤醒)-/.test(s)&&uuid.test(s.slice(3))).map(s=>s.slice(3)).sort().reverse()
  function minds(base:string,requested?:Set<string>){
    const dir=join(base,'思维')
    if(!existsSync(dir))return []
    return folders(dir).filter(f=>(!requested||requested.has(f))&&(f==='启蒙'||f===reviewer||uuid.test(f))).map(title=>{
      const file=join(dir,title,'脑海.json'), outputs=join(dir,title,'思考')
      return {title,heart:existsSync(file)?json<Heart>(file):null,
        thoughts:existsSync(outputs)?files(outputs).filter(f=>f.endsWith('.json')).map(f=>json<Pick<Receipt,'response_id'|'items'>>(join(outputs,f))):[]}
    })
  }
  function structure(name:string){
    return {name,people:['默认',...names()],items:outline(spirit(name)),code:excerpts(assets)}
  }
  const part=(name:string,path:string)=>readPart(spirit(name),path)
  function profile(name:string){
    const dir=spirit(name),text=origin(name)
    return {name,origin:text,self:read(join(dir,'自我.md')),birth:birth(text),images:read(join(dir,'意象/世界意象.md')),minds:minds(dir)}
  }
  function create(name:string,fields:Record<string,string>){
    if(!validName(name))throw Error('名字可用文字、数字、空格、·、_、-，最长 64 字，不能用保留名')
    if(unavailable.has(name))throw Error(unavailable.get(name))
    if(existsSync(join(spirits,name)))throw Error('已有同名的灵')
    if(Object.values(fields).some(v=>typeof v!=='string'))throw Error('原点字段必须是文本')
    const text=createOrigin(template,name,fields)
    const stage=join(spirits,'.new-'+randomUUID())
    try {
      cpSync(source,stage,{recursive:true,filter:s=>!lstatSync(s).isSymbolicLink()&&!s.endsWith('.json')&&!s.endsWith('.gitkeep')})
      applyDefaults(stage)
      initializeMind(stage,'启蒙')
      writeFileSync(join(stage,'原点.md'),text)
      writeFileSync(master(name),text,{flag:'wx',mode:0o444})
      try{publishDirectory(stage,join(spirits,name));sealed.set(name,text)}
      catch(e){rmSync(master(name),{force:true});throw e}
    }finally{rmSync(stage,{recursive:true,force:true})}
    enrollReview(name,text)
    return name
  }

  function retryEnvironment(id:string){
    const previous=json<Spec>(join(path(id),'行动.json')).environment
    return previous?{onAttach:previous.onAttach,overrides:previous.overrides}:undefined
  }
  function prepare(input:Run,baseline?:Baseline,images:Attachment[]=[]){
    const {name,mode,system}=input
    if(manual().includes(name))throw Error("此灵只用于亲自收发信件")
    if(!['trial','first'].includes(mode)||typeof system!=='string')throw Error('请检查运行方式和系统上下文')
    const text=origin(name)
    if(text!==input.origin)throw Error('原点已变动，请刷新后确认')
    if(mode==='first'&&(name==='默认'||json<Heart|null>(join(spirit(name),'思维/启蒙/脑海.json'))!==null))throw Error('已有启蒙或当前为模板，请选独立试跑')
    const timeout=input.timeout??90
    if(!Number.isInteger(timeout)||timeout<1||timeout>90)throw Error('单次推理超时须为 1 到 90 秒的整数')
    const workspace=input.directory===undefined||input.directory===''?undefined:project(input.directory)
    return record(randomUUIDv7(),name,mode,modelFor(input),text,system,undefined,timeout,baseline,accessFor(name,input.toolAccess,workspace),confirmations(input.confirmTools),budget(input.steps),workspace,images,
      baseline?.round?retryEnvironment(baseline.id):
        !workspace&&(input.toolAccess?.files||input.toolAccess?.write_file)?
          {onAttach:fileModes(input.toolAccess.files??'initial',input.toolAccess.write_file??'initial')}:undefined)
  }
  function receive(letter:Envelope){
    if(manual().includes(letter.to))throw Error("此灵只用于亲自收发信件")
    const model=receiveModel()
    const template=systemFor('收信寄信')
    const inline=/^信件地址：$/m.test(template)&&/^对方留言：$/m.test(template)
    const system=inline?template.replace(/^(信件地址：|对方留言：)$/gm,label=>
      label+(label==='信件地址：'?`[${letter.from}的来信](${letter.link})`:letter.summary)):template
    const options=receiveTools(),access=mailAccess(letter.to,options)
    // Only publish the queue acknowledgement (行动.json) after the receiver is ready.
    if(existsSync(join(receiptDir(letter.id),'行动.json')))throw Error('这封信已有收信思维')
    const timed=space(letter.to,'启蒙').enrolled
    initializeMind(spirit(letter.to),letter.id)
    if(timed)space(letter.to,letter.id).configure(true)
    const id=record(letter.id,letter.to,'letter',model,origin(letter.to),system,inline,90,undefined,access,channels.filter(key=>options[key]==='confirm'))
    return {id,name:letter.to,...model,mode:'letter' as const}
  }
  // The roster is part of the model request. New arrivals do not change an existing action.
  function rosterAvailable(spec:Spec){
    if(branch&&spec.stage)return names().includes(spec.name)
    if(spec.name==='默认')return spec.people.length===0
    const current=new Set(names())
    return spec.people.includes(spec.name)&&spec.people.every(name=>current.has(name))
  }
  function record(id:string,name:string,mode:Mode,model:Model,text:string,system:string,letterInSystem?:boolean,timeout=90,baseline?:Baseline,toolAccess=accessFor(name),confirmTools:HostTool[]=[],steps=10,workspace?:Project,images:Attachment[]=[],env?:Environment,wake?:{thought:string,delivery:Delivery}|StageStart){
    if(text!==original(name))throw Error('原点与系统封存的原文不符，请等待刻度校正')
    const dir=mode==='letter'?receiptDir(id):join(evidence,(mode==='wake'?'唤醒-':'启蒙-')+id)
    const reference=mode==='trial'&&baseline?json<Request>(join(path(baseline.id),'请求-'+String(baseline.round??1).padStart(2,'0')+'.json')):undefined
    const restore=reference&&baseline?.round?trialSnapshot(path(baseline.id),reference.thought,baseline.heart):undefined
    mkdirSync(dir,{recursive:mode==='letter'})
    if(mode==='trial'){
      initializeMind(dir,'启蒙')
      restore?.(dir,put)
      const self=reference&&requestParts(reference)?.find(p=>p.key.startsWith('心中/a01/')&&p.source==='自我.md')?.items[0]?.content?.[0]?.text
      applyDefaults(dir,{personal:file=>file==='自我.md'&&self!==undefined?self:part(name,file)})
    }
    writeFileSync(join(dir,'原点.md'),text)
    writeFileSync(join(dir,'系统提示词.txt'),system)
    if(images.length)put(join(dir,'图像.json'),JSON.stringify(images))
    if(baseline?.heart)put(join(dir,'思维/启蒙/脑海.json'),baseline.heart)
    const source=baseline?.id??(wake&&'retryOf' in wake?wake.retryOf:undefined)
    const edition=source?json<Spec>(join(path(source),'行动.json')).toolEdition:toolEdition==='lingyu'?'lingyu':undefined
    const spec:Spec={toolEdition:edition,weave:true,interactive:true,environment:env,project:workspace,steps,confirmTools,toolAccess,variantOf:baseline?.round?undefined:baseline?.id,retryOf:baseline?.round?baseline.id:undefined,
      retryRound:baseline?.round,retryThread:baseline?.thread,name,timeout,mode,letterInSystem,...model,people:baseline?json<Spec>(join(path(baseline.id),'行动.json')).people:name==='默认'?[]:names(),started:Date.now(),status:'running',...wake}
    put(join(dir,'行动.json'),JSON.stringify(spec))
    return id
  }
  function patchEvent(directory:string,state:string,preview:Preview,live?:Live,call?:string){
    const file=live?join(path(live.id),'补丁.jsonl'):join(root,'工作台补丁.jsonl')
    const event=['patch',call??preview.version,directory,state,preview]
    appendFileSync(file,JSON.stringify({round:live?.round,at:Date.now(),event})+'\n')
  }
  function toolEvent(live:Live,request:Approval,state:string){
    const input=request.question!=null||!!request.wait
    const event=[request.wait?'wait':input?'input':'approval',request.call,request.tool,state,request.token,request.expires]
    if(request.wait)event.push(request.wait.ms,request.wait.due)
    appendFileSync(join(path(live.id),input?'交互.jsonl':'授权.jsonl'),JSON.stringify({round:live.round,at:Date.now(),event})+'\n')
  }
  function requestStop(live:Live){
    put(join(path(live.id),'停止.json'),JSON.stringify({at:Date.now(),round:live.round,text:live.text}))
  }
  function requestPause(live:Live){
    if(live.waitingTick)throw Error('正在等待刻度，无法立即暂停。停止会结束本次行动')
    if(live.stopping||live.pausing)throw Error('已有暂停或停止请求')
    put(join(path(live.id),'暂停-'+(live.after??0)+'.json'),JSON.stringify({at:Date.now(),round:live.round}))
    live.pausing=true
  }
  function stamp(id:string,s:Spec,p:Pause){
    const dir=path(id),base=s.mode==='trial'?dir:spirit(s.name)
    const letter=s.mode==='letter'?mail.open(id):undefined
    return checkpoint(dir,base,p,[s.model,s.effort,s.mode,s.name,s.people,s.toolAccess,s.confirmTools,letter,...(s.toolEdition?[s.toolEdition]:[]),...(s.project?[s.project]:[]),...(s.environment?[s.environment]:[]),...(s.inbox?[s.inbox]:[]),...(s.stage?.sandbox?[s.stage.sandbox,s.stage.scope]:[])])
  }
  function mindTool(command:PausedEdit){
    const dir=path(command.id),file=join(dir,'行动.json')
    const verify=()=>{
      const spec=json<Spec>(file),p=spec.pause
      if(!p||spec.status!=='paused'||p.after!==command.after||!spec.seal||stamp(command.id,spec,p)!==spec.seal)
        throw Error('暂停点或现场已变化，请刷新')
      if(spec.toolEdition!=='lingyu')throw Error('旧行动保留原工具与现场，只能沿原路径续发')
      const base=spec.mode==='trial'?dir:spirit(spec.name)
      return {spec,p,thought:join(base,'思维',p.thought),version:spec.seal}
    }
    const {spec,p,thought,version}=verify()
    return editPause(command,dir,thought,version,spec,spec.mode==='letter'?mail.open(command.id):undefined,()=>{
      if(verify().version!==version)throw Error('暂停点已变动，请刷新')
    },()=>{
      const next=stamp(command.id,spec,p)
      put(file,JSON.stringify({...spec,seal:next}))
      return next
    },put)
  }
  function resume(id:string,after:number,steps:number,text=''){
    const dir=path(id),file=join(dir,'行动.json'),s=json<Spec>(file),p=s.pause
    if(s.status!=='paused'||!p||after!==p.after||!s.seal)throw Error('此暂停点已失效或已经续发')
    if(typeof text!=='string'||!Number.isInteger(steps))throw Error('请提供续发次数和有效文字')
    if(manual().includes(s.name)||!rosterAvailable(s)||
       origin(s.name)!==read(join(dir,'原点.md'))||stamp(id,s,p)!==s.seal)throw Error('暂停现场、原点或名单已变动，未续发')
    const model=modelFor(s)
    checkTarget(s)
    if(s.project)verifyProject(s.project)
    const next={...p,steps:budget(steps),text,started:Date.now()}
    put(file,JSON.stringify({...s,interactive:true,segments:[...s.segments??[],next],status:'running',error:undefined,ended:undefined}))
    return {id,name:s.name,mode:s.mode,...model,after,thought:p.thought}
  }
  function finish(id:string,status:Status,error?:string,forced=false,pause?:Pause,ended=Date.now()){
    const file=join(path(id),'行动.json')
    const spec=json<Spec>(file)
    let seal:string|undefined
    const attempt=spec.segments?.at(-1)
    // A worker may fail to boot. Restore the old point only before preparing any new request.
    if(status==='failed'&&attempt&&spec.pause&&spec.seal){
      try{
        if(stamp(id,spec,spec.pause)===spec.seal){
          attempt.error=error||'续发进程启动失败'
          // Core may have taken its batch without persisting a request. Retry all queued inputs together.
          for(const m of spec.inbox??[])if(m.kind==='input'&&m.target>attempt.after)m.target=attempt.after+1
          pause=spec.pause
          status='paused'
        }
      }catch{/* The next request already exists or the saved state changed. */}
    }
    if(status==='paused'){
      try{seal=stamp(id,spec,pause!)}
      catch{status='failed';error='暂停现场不完整，未开放续发'}
    }
    const result={...spec,status,ended,error,forced,pause:seal?pause:undefined,seal}
    put(file,JSON.stringify(result))
    if(status==='paused'||spec.mode==='trial')return
    // Both consumers use the completed record. Failure of one must not suppress the other.
    function deliver(label:string,task:()=>void){
      try{task()}catch(e){
        result.error=[result.error,label+'失败 '+String(e)].filter(Boolean).join('\n')
      }
    }
    deliver('保存经历',()=>saveExperience(spirit(spec.name),id,path(id)))
    if(!branch&&spec.thought!==reviewer)deliver('交接梳理印象',()=>{
      const target=join(spirits,spec.name,'思维',reviewer,'心中.json')
      if(existsSync(target)&&!manual().includes(spec.name)&&birth(original(spec.name)).domain==='格林童话'&&files(path(id)).some(f=>/^回执-\d+\.json$/.test(f)))
        space(spec.name,reviewer).collect(id,ended)
    })
    if(!branch&&status==='done')deliver('保存分支起点',()=>history.capture(spec.name,id))
    if(result.error!==error)put(file,JSON.stringify(result))
  }
  function rows(folder:string,round:number){
    return lines(join(folder,'事件-'+String(round).padStart(2,'0')+'.jsonl'))
  }
  function lines(file:string){
    if(!existsSync(file))return []
    return read(file).split('\n').slice(0,-1).map(line=>{
      try{return JSON.parse(line) as unknown}catch{return {error:'事件损坏'}}
    })
  }
  function compare(against:string,id:string){
    function sample(ref:string){
      const [run,no,...extra]=ref.split(':')
      if(extra.length||!no||!/^[1-9]\d{0,9}$/.test(no))throw Error('请求轮次无效')
      const dir=path(run),round=Number(no)
      const key=no.padStart(2,'0')
      const request=json<Request & Model>(join(dir,'请求-'+key+'.json'))
      const file=join(dir,'回执-'+key+'.json')
      const usage=existsSync(file)?json<Receipt>(file).usage:null
      return {request,events:rows(dir,round),info:{ref,model:request.model,effort:request.effort,thought:request.thought,usage}}
    }
    const a=sample(against),b=sample(id)
    const [before,after]=measure([a.events,b.events])
    if(!before||!after)throw Error('请选择两次已有编码请求记录的推理')
    return {system:textDifference(a.request.base,b.request.base),materials:materialChanges(a.request,b.request),
      before:{...a.info,...before},after:{...b.info,...after}}
  }
  function detail(id:string,active?:string,includeEvents=true){
    const dir=path(id), list=files(dir)
    const spec=list.includes('行动.json')?json<Spec>(join(dir,'行动.json')):null
    const byRound=(a:string,b:string)=>parseInt(a.slice(3))-parseInt(b.slice(3))
    const receipts=list.filter(f=>/^回执-\d+\.json$/.test(f)).sort(byRound).map(f=>json<Receipt>(join(dir,f)))
    const requestFiles=list.filter(f=>/^请求-\d+\.json$/.test(f)).sort(byRound)
    // The overview needs counts and receipts. Only incoming mail needs request keys.
    const hasSystem=list.includes('系统提示词.txt')
    const requests=includeEvents||spec?.mode==='letter'||!hasSystem?
      requestFiles.map(f=>json<Request>(join(dir,f))):[]
    const text=(includeEvents||!spec)&&list.includes('原点.md')?read(join(dir,'原点.md')):null
    // The original named first run stored only receipts. Match its real response ID to a spirit.
    let name=spec?.name||birth(text??'').name||'默认'
    if(!spec&&!text&&receipts.length)name=names().find(s=>minds(spirit(s)).some(m=>m.thoughts.some(r=>r.response_id===receipts[0].response_id)))||'未关联'
    const mode:Mode=spec?.mode??(existsSync(join(dir,'思维'))?'trial':'first')
    const initial=spec?.thought??(mode==='letter'?id:'启蒙')
    const requested=new Set([initial,...requests.map(r=>r.thought)])
    if(spec?.pause)requested.add(spec.pause.thought)
    const history=!includeEvents&&hasSystem?[]:mode!=='trial'&&names().includes(name)?minds(spirit(name),requested):minds(dir)
    const heart=history.find(h=>h.title===(requests.at(-1)?.thought??initial))?.heart
    const system=hasSystem?read(join(dir,'系统提示词.txt')):heart?.base
    const last=receipts.at(-1)
    const counts=usage(requestFiles.length,receipts)
    const calls=last?.items.filter(t=>t.type==='function_call').map(t=>[t.namespace,t.name].filter(Boolean).join('.')||'function_call')??[]
    const final=last?.items.filter(t=>t.type==='message').flatMap(t=>t.content?.map(c=>c.text)??[]).join('\n')??''
    const status:Status=spec?.status==='running'&&active!==id?'interrupted':spec?.status??(final?'done':'unknown')
    const missingResult=status!=='running'&&requestFiles.length>receipts.length&&resultPending(dir,requestFiles.length)
    const bodyAt=mode==='letter'?requests.findIndex(r=>letterIncluded(r,letterLink(id)))+1:0
    const inbox=spec?.inbox??[]
    const unread=inbox.filter(m=>m.kind==='notify'&&!m.read).length
    const questions=['running','paused'].includes(status)?inbox.filter(m=>m.kind==='question'&&!m.answer).length:0
    const summary={id,name,mode,thought:initial,delivery:includeEvents?spec?.delivery:undefined,status,unread,questions,messages:inbox.length,project:spec?.project,onAttach:spec?.environment?.onAttach,steps:spec?.steps,confirmTools:spec?.confirmTools,toolAccess:spec?.toolAccess,timeout:spec?.timeout,bodyAt,
      resultPending:missingResult,error:missingResult?[spec?.error,'末轮已有模型完成或工具执行记录，但缺少回执。已保留现场并停止重试。'].filter(Boolean).join('\n'):spec?.error,
      started:spec?.started??parseInt(id.replaceAll('-','').slice(0,12),16),
      model:spec?.model??last?.model,effort:spec?.effort??last?.effort,system,elapsed:last?.elapsed_ms,
      rounds:receipts.length,total:counts.received&&!counts.unknown?counts.total:null,
      counts,calls,final}
    const events=includeEvents?requests.map((_,i)=>rows(dir,i+1)):[]
    if(includeEvents)for(const file of actionLogs){
      if(!list.includes(file))continue
      for(const row of lines(join(dir,file)) as {round:number,event:unknown[]}[]){
        const group=events[row.round-1]
        if(!group||!Array.isArray(row.event))continue
        const end=group.findIndex(r=>{
          const e=(r as {event?:unknown[]}).event
          return e?.[0]==='tool_end'&&e[1]===row.event[1]
        })
        group.splice(end<0?group.length:end,0,row)
      }
    }
    let source:unknown[]=[],reference:Request|undefined
    const sourceId=spec?.variantOf??spec?.retryOf,sourceRound=spec?.variantOf?1:spec?.retryRound
    if(includeEvents&&sourceId&&sourceRound&&Number.isInteger(sourceRound)){
      try{
        const folder=path(sourceId)
        source=rows(folder,sourceRound)
        reference=json<Request>(join(folder,'请求-'+String(sourceRound).padStart(2,'0')+'.json'))
      }catch{/* source may have been archived */}
    }
    const materials=includeEvents?requests.map((r,i)=>{
      const prior=i?requests[i-1]:reference
      return prior?materialChanges(prior,r):null
    }):[]
    const measurements=measure(events,source)
    if(includeEvents&&spec?.ended&&requests.length>receipts.length){
      events.at(-1)?.push({at:spec.ended,event:['worker_exit',status,spec.error??null]})
    }
    const stop=includeEvents&&list.includes('停止.json')?json<{at:number,round:number,text:string}>(join(dir,'停止.json')):null
    if(stop&&includeEvents){
      events[stop.round-1]?.push({at:stop.at,event:['stop_requested']})
      if(spec?.forced)events.at(-1)?.push({at:spec.ended,event:['forced_exit']})
    }
    const lastRequest=requests.at(-1)
    let projectMissing=false
    if(includeEvents&&spec?.project){
      try{verifyProject(spec.project)}catch{projectMissing=true}
    }
    const compatible=includeEvents&&!!spec&&(mode==='trial'||branch&&mode==='wake'&&!!spec.stage)&&text!==null&&system!=null
      &&(name==='默认'||names().includes(name))&&text===origin(name)
      &&rosterAvailable(spec)
    const images=includeEvents&&list.includes('图像.json')?json<Attachment[]>(join(dir,'图像.json')):[]
    const opening=['tool','心中/a00/0/原点.md','心中/a01/1/自我.md',...images.flatMap((x,i)=>x.send?['图像/'+(i+1)]:[])]
    let openingAvailable=spec?.environment?.opening?true:!projectMissing
    if(includeEvents&&spec?.environment?.opening?.project){
      try{verifyProject(spec.environment.opening.project)}catch{openingAvailable=false}
    }
    const canVary=mode==='trial'&&compatible&&openingAvailable&&status==='done'&&isDeepStrictEqual(requests[0]?.keys,opening)
      &&uuid.test(measurements[0]?.thread??'')
    const recoverable=compatible&&!projectMissing&&!missingResult&&['failed','stopped','interrupted'].includes(status)
      &&!!lastRequest&&requests.length===receipts.length+1
      &&requests.every((_,i)=>list.includes('请求-'+String(i+1).padStart(2,'0')+'.json'))
      &&receipts.every((_,i)=>list.includes('回执-'+String(i+1).padStart(2,'0')+'.json'))
      &&!!heart&&heart.model===spec.model&&heart.effort===spec.effort&&heart.base===system&&lastRequest.base===system
      &&isDeepStrictEqual(heart.parts.map(p=>p.key),lastRequest.keys)
      &&isDeepStrictEqual(heart.parts.flatMap(p=>p.items),lastRequest.input)
    const pause=status==='paused'?spec?.pause:undefined
    const segments=spec?.segments??[]
    if(includeEvents)for(const after of [0,...segments.filter(s=>!s.error).map(s=>s.after)]){
      const marker='暂停-'+after+'.json'
      if(!list.includes(marker))continue
      const when=json<{round:number,at:number}>(join(dir,marker))
      events[Math.max(after,when.round-1)]?.push({at:when.at,event:['pause_requested']})
    }
    const lastSegment=segments.at(-1)
    const retryable=mode==='trial'&&recoverable
    const retrySteps=recoverable?Math.max(1,(lastSegment?.steps??spec?.steps??10)-(requests.length-1-(lastSegment?.after??0))):undefined
    return {inbox,images,environmentChanges:spec?.environment?.changes,projectMissing,pause,segments,retrySteps,materials,measurements,canVary,variantOf:spec?.variantOf,retryable,retryOf:spec?.retryOf,retryRound:spec?.retryRound,stop,forced:spec?.forced,summary,origin:text,receipts,requests,history,events}
  }
  const summaries=new Map<string,ReturnType<typeof detail>['summary']>()
  function state(active?:Live,running:Live[]=active?[active]:[]){
    const records=ids().map(id=>{
      const current=running.find(l=>l.id===id)
      if(!current&&summaries.has(id))return summaries.get(id)!
      try{
        const s=detail(id,current?.id,false).summary
        if(!current&&s.status==='done')summaries.set(id,s)
        return s
      }catch{return {id,unread:0,questions:0,messages:0,status:'unknown' as const,name:'记录异常',bodyAt:0,model:'',effort:'',mode:'trial' as const,rounds:0,total:null,counts:undefined,calls:[],final:'',started:0,error:'记录读取失败',system:undefined,elapsed:undefined}}
    })
    records.sort((a,b)=>b.started-a.started)
    const people=names().map(name=>({name,domain:birth(origin(name)).domain}))
    return {running,unavailable:Object.fromEntries(unavailable),timer:timer.snapshot(),httpCount:http.running(),searchCount:search.running(),terminalCount:terminal.running(),people,records,presets,capabilities,active,manual:manual(),systems:{被唤醒:systemFor('被唤醒'),收信寄信:systemFor('收信寄信'),'格林童话·梳理印象':systemFor('格林童话·梳理印象')},letters:mail.list(),receiveModel:receiveModel(),receiveTools:receiveTools(),batchMinutes,skill:read(join(assets,'.agents/skills/select-context/SKILL.md')).split('---').slice(2).join('---').trim()}
  }
  function variant(id:string,system:string){
    const {summary:r,images,origin,measurements,canVary}=detail(id)
    const thread=measurements[0]?.thread
    if(!canVary||!thread||origin==null||!r.model||!r.effort)throw Error('需要来源明确、原点未变且原名单仍可用的完整独立试跑')
    const {model,effort,name,timeout}=r
    const spec=json<Spec>(join(path(id),'行动.json'))
    const opening=spec.environment?.opening??spec
    const toolAccess:Partial<ToolAccess>={notify:'off',request_input:'off',clock_wait:'off',environment:'off',http_request:'off',web_search:'off',terminal:'off',...opening.toolAccess}
    if(!opening.project){
      delete toolAccess.view_image;delete toolAccess.apply_patch
      for(const key of ['files','write_file'] as const){
        const mode=spec.environment?.onAttach?.[key]
        if(!mode||mode==='initial')delete toolAccess[key]
        else toolAccess[key]=mode
      }
    }
    const directory=opening.project?verifyProject(opening.project).directory:undefined
    const run={model,effort,name,timeout,steps:r.steps,directory,confirmTools:r.confirmTools,toolAccess,system,mode:'trial' as const,origin}
    return {model,effort,name,mode:run.mode,id:prepare(run,{id,thread},images)}
  }
  function retry(id:string){
    const {summary:r,images,origin,retryable,retrySteps,requests,measurements}=detail(id)
    if(!retryable||origin==null||r.system==null||!r.model||!r.effort)throw Error('无法恢复，请核对原点、名单、末次请求、脑海与回执')
    const {model,effort,name,timeout,system}=r
    const heart=read(join(path(id),'思维',requests.at(-1)!.thought,'脑海.json'))
    const thread=measurements.at(-1)?.thread
    const retry={id,round:requests.length,heart,thread:thread&&uuid.test(thread)?thread:undefined}
    return {model,effort,name,mode:'trial' as const,id:prepare({mode:'trial',origin,model,effort,name,timeout,system,steps:retrySteps,directory:r.project?.directory,confirmTools:r.confirmTools,toolAccess:{notify:'off' as const,request_input:'off' as const,clock_wait:'off' as const,environment:'off' as const,http_request:'off' as const,web_search:'off' as const,terminal:'off' as const,...r.toolAccess}},retry,images)}
  }
  function terminalScope(id:string){
    const spec=json<Spec>(join(path(id),'行动.json'))
    if(!['running','paused'].includes(spec.status))throw Error('仅运行或暂停中的行动可启动关联终端')
    return {project:spec.project,variables:spec.environment?.overrides}
  }
  function environmentFor(args:EnvironmentArgs,signal:AbortSignal,
    target:{id?:string,after?:number,revision?:number,preview?:Pick<Run,'name'|'directory'|'toolAccess'|'confirmTools'>},
    source?:{live:Live,call:string}){
    const {id,preview}=target
    if(!id){
      if(!preview)return environment(terminalRoot,args,signal)
      const workspace=preview.directory?project(preview.directory):undefined
      const onAttach=fileModes(preview.toolAccess?.files??'initial',preview.toolAccess?.write_file??'initial')
      return environment(terminalRoot,args,signal,{project:workspace,environment:{onAttach},toolAccess:accessFor(preview.name,preview.toolAccess,workspace),
        confirmTools:confirmations(preview.confirmTools)})
    }
    const dir=path(id),file=join(dir,'行动.json'),spec=json<Spec>(file)
    const round=source?.live.round??spec.pause?.after
    const visible=source?json<Request>(join(dir,'请求-'+String(round).padStart(2,'0')+'.json')).tools?.visible:undefined
    return environment(terminalRoot,args,signal,spec,change=>{
      if(source){
        if(source.live.id!==id||source.live.stopping||spec.status!=='running')throw Error('行动已结束')
      }else{
        if(spec.status!=='paused'||!spec.pause||target.after!==spec.pause.after||
          target.revision!==(spec.environment?.changes?.length??0)||!spec.seal||stamp(id,spec,spec.pause)!==spec.seal)
          throw Error('请从未变动的暂停点修改环境')
      }
      const result=modify(spec,change,round!,source?.call)
      if(!source)spec.seal=stamp(id,spec,spec.pause!)
      put(file,JSON.stringify(spec))
      return result
    },visible)
  }
  function interact(id:string,entry:Interaction,active?:Live,call?:string){
    const file=join(path(id),'行动.json'),spec=json<Spec>(file)
    const live=active?.id===id?active:undefined
    const paused=spec.status==='paused'&&spec.pause
    // Until the next request exists, a failed launch can still return to this checkpoint.
    const booting=spec.status==='running'&&live?.round===0&&spec.pause&&!hasNextRequest(path(id),spec.pause)
    const guard=(paused||booting)&&spec.pause
    if(guard&&(!spec.seal||stamp(id,spec,guard)!==spec.seal))throw Error('暂停现场已变动')
    if(entry.kind!=='read'&&!paused&&(!live||live.stopping||live.closed||spec.status!=='running'))throw Error('行动已结束，未提交')
    const round=paused?paused.after:live?.round??0
    const token=add(spec.inbox??=[],entry,round,paused?paused.after+1:live?.next??round+1,call)
    if(guard)spec.seal=stamp(id,spec,guard)
    put(file,JSON.stringify(spec))
    summaries.delete(id)
    return token
  }
  function takeInput(live:Live,round:number,closing:boolean){
    const spec=json<Spec>(join(path(live.id),'行动.json'))
    const inbox=spec.inbox??[]
    // Stage judgments may join a natural follow-up. They never force a continuation.
    return boundary(live,closing&&spec.stage?inbox.filter(m=>m.call!=='stage:append'):inbox,round,closing)
  }
  function authorize(live:Live,tool:keyof ToolAccess,to?:string){
    const dir=path(live.id),spec=json<Spec>(join(dir,'行动.json'))
    checkTarget(spec)
    if(live.stopping||spec.status!=='running'||spec.name!==live.name||spec.toolAccess?.[tool]==='off'||
       ((tool==='terminal'||tool==='web_search'||tool==='http_request'||tool==='environment')&&!spec.toolAccess?.[tool])||
       ((tool==='request_input'||tool==='clock_wait'||tool==='notify')&&!spec.toolAccess?.[tool])||
       ((permission(tool)==='files'||permission(tool)==='write_file')&&(!(target||spec.project)||!spec.toolAccess?.[tool]))||
       (tool==='send_letter'&&(!to||!spec.people.includes(to))))throw Error('本次行动无权使用该工具或收件人')
    const request=json<Request>(join(dir,'请求-'+String(live.round).padStart(2,'0')+'.json'))
    if(!request.tools?.visible.includes(tool))throw Error('本次请求没有声明该工具')
    const confirm=spec.confirmTools?.includes(permission(tool))
    return {target,scope:spec.stage?.scope,thread:request.thread_id,model:spec.model,workspace:spec.project,variables:spec.environment?.overrides,confirm:!!confirm,expires:(request.at??spec.segments?.at(-1)?.started??spec.started)+90_000}
  }
  function saveBoxScope(live:Live,scope:BoxScope){
    const file=join(path(live.id),'行动.json'),spec=json<Spec>(file)
    checkTarget(spec)
    if(!target||!spec.stage||spec.status!=='running'||live.stopping)throw Error('沙箱行动已失效')
    spec.stage.scope=scope
    put(file,JSON.stringify(spec))
  }
  function completed(name:string,id:string){
    const dir=path(id),s=json<Spec>(join(dir,'行动.json'))
    if(s.name!==name||s.mode==='trial'||s.thought===reviewer||s.status==='paused'||s.status==='running'||!s.ended)return
    return finishedAction(id,dir,s.status,s.ended)
  }
  const space=(name:string,title:string)=>{
    if(name==='默认')throw Error('默认模板只读')
    return heartSpace(spirit(name),title,put,link=>linkedFile(link,name),id=>completed(name,id))
  }
  function impressions(name:string,at=Date.now()){
    if(name==='默认'||manual().includes(name)||birth(origin(name)).domain!=='格林童话')throw Error('请在格林童话域中选择灵')
    const exists=existsSync(join(spirit(name),'思维',reviewer))
    const heart=exists?space(name,reviewer):undefined
    const next=(tickAt(at)+1)*period
    const state={exists,on:!!heart?.enrolled,next,pending:heart?.inspect(at).completed??[],
      model:presets[0],system:systemFor('格林童话·梳理印象')}
    try{
      const warnings:string[]=[]
      const batch=heart?.triggers(next,true,message=>warnings.push(message))
      const frame=heart?.frame(next,batch?.delivery,batch?.remove)
      return {...state,rows:frame?.rows??[],warning:warnings.join('\n')}
    }catch(e){return {...state,rows:[],warning:String(e)}}
  }
  function configureHeart(name:string,title:string,on:boolean){
    if(typeof on!=='boolean'||manual().includes(name))throw Error('此灵不能加入实验')
    if(title===reviewer){
      if(name==='默认'||on&&birth(origin(name)).domain!=='格林童话')throw Error('梳理印象当前接入格林童话域')
      initializeMind(spirit(name),reviewer)
    }
    space(name,title).configure(on)
    return title
  }
  // Enrol once, never scan historical actions or override an explicit opt-out.
  function enrollReview(name:string,text:string){
    if(branch)return
    if(birth(text).domain!=='格林童话'||manual().includes(name))return
    if(!existsSync(join(spirits,name,'思维',reviewer,'心中.json'))||space(name,reviewer).enrolled===undefined)configureHeart(name,reviewer,true)
  }
  if(!branch)for(const name of names()){
    try{
      const base=spirit(name)
      applyDefaults(base)
      initializeMind(base,'启蒙')
      for(const title of folders(join(base,'思维')))if(title===reviewer||uuid.test(title))initializeMind(base,title)
      enrollReview(name,origin(name))
    }
    catch(e){console.error('梳理印象接入失败',name,e)}
  }
  function* participants(){
    const personal=manual()
    for(const name of names()){
      if(personal.includes(name))continue
      const base=join(spirits,name),dir=join(base,'思维')
      if(!existsSync(dir))continue
      for(const thought of folders(dir)){
        if(!existsSync(join(dir,thought,'心中.json')))continue
        try{
          if(thought===reviewer&&birth(origin(name)).domain!=='格林童话')continue
          const heart=heartSpace(base,thought,put,undefined,id=>completed(name,id))
          if(heart.enrolled)yield {name,thought,heart}
        }catch(e){console.error('心中读取失败',name,thought,e)}
      }
    }
  }
  function wake(name:string,thought:string,delivery:Delivery){
    const model=presets[0]
    const system=thought===reviewer?systemFor('格林童话·梳理印象'):''
    const id=record(randomUUIDv7(),name,'wake',model,origin(name),system,undefined,90,undefined,accessFor(name),[],10,undefined,[],undefined,{thought,delivery})
    return {id,name,thought,...model,mode:'wake' as const}
  }
  function stageRun(name:string,thought:string,model:Model,system:string,people:string[],stage:SceneInput){
    if(!branch)throw Error('仅允许在场次内启动')
    initializeMind(spirit(name),thought)
    const id=record(randomUUIDv7(),name,'wake',modelFor(model),origin(name),system,undefined,90,undefined,stageAccess(name,stage.dialogue,!!target),[],10,undefined,[],undefined,{thought,stage:{...stage,sandbox:target},people})
    return {id,name,thought,...model,mode:'wake' as const}
  }
  // Keep the failed action and its evidence intact. A retry starts with the exact
  // unsatisfied request, using the old thread and only the remaining segment.
  function stageRetry(name:string,source:string,round:number){
    const old=json<Spec>(join(path(source),'行动.json'))
    const d=detail(source),req=d.requests.at(-1) as (Request&{corrections_left?:number})|undefined
    const events=(d.events.at(-1)??[]).map(row=>(row as {event?:string[]}).event?.[0]??'')
    if(!branch||old.mode!=='wake'||!old.stage||old.name!==name||old.status!=='failed'||
      !d.retrySteps||d.requests.length!==round||!req||!uuid.test(req.thread_id??'')||!req.thought||
      d.origin==null||d.summary.system==null||d.images.length||
      !events.includes('failed'))
      throw Error('失败请求与当前思维或记录不符，未重发')
    checkTarget(old)
    if(old.project)verifyProject(old.project)
    const model=modelFor(old),thought=req.thought
    const stage=old.stage
    if(stage.judge){
      if(!Number.isInteger(req.corrections_left))throw Error('缺少收信判断剩余次数')
      stage.judge.retries=req.corrections_left!
    }
    // Unconsumed stage appends already returned to the theater clock.
    const inbox=old.inbox?.filter(m=>m.kind==='question'&&!m.answer||m.kind==='input'&&m.target>round&&m.call!=='stage:append')
      .map(m=>m.kind==='input'?{...m,target:2}:m)
    const retry:StageStart={thought,stage,people:old.people,retryOf:source,retryRound:round,retryThread:req.thread_id,inbox}
    const write=()=>{
      const id=record(randomUUIDv7(),name,'wake',model,d.origin!,d.summary.system!,undefined,old.timeout,undefined,
        old.toolAccess,old.confirmTools,d.retrySteps,old.project,[],old.environment,retry)
      return {id,name,thought,...model,mode:'wake' as const}
    }
    return {thought,write}
  }
  function scope(live:Live){
    const dir=path(live.id),spec=json<Spec>(join(dir,'行动.json'))
    if(live.stopping||spec.status!=='running'||spec.name!==live.name)throw Error('行动已结束')
    const title=live.thought??spec.pause?.thought??spec.thought??(live.mode==='letter'?live.id:'启蒙')
    if(live.mode!=='trial')restoreOrigin(spirit(live.name),original(live.name),put)
    const heart=live.mode==='trial'?heartSpace(dir,title,put):space(live.name,title)
    return {spec,heart,dir,title}
  }
  function savedDeliveries(live:Live){
    const base=live.mode==='trial'?path(live.id):spirit(live.name)
    const request=live.after&&json<Request>(join(path(live.id),'请求-'+String(live.after).padStart(2,'0')+'.json'))
    const parts=(request&&requestParts(request))||json<Heart>(join(base,'思维',live.thought!,'脑海.json')).parts
    return parts.flatMap(part=>{
      if(!part.key.startsWith('心中/')||!/^新事件\/\d+$/.test(part.source))return []
      const value:Delivery=JSON.parse(part.items[0]?.content?.[0]?.text??'')
      if(part.source!=='新事件/'+value.tick||!Array.isArray(value.events)||!Array.isArray(value.messages))
        throw Error('暂停时的新事件记录无效')
      return [value]
    })
  }
  function compose(live:Live,args:HeartInput|{op:'letter',path:string},now:number,stage?:StageHeart){
    const {dir,heart}=scope(live)
    const req=json<Request>(join(dir,'请求-'+String(live.round).padStart(2,'0')+'.json'))
    const op=args.op,visible=req.tools?.visible??[]
    const name=op==='letter'?'read_letters':op==='heart'?'inspect_heart':op==='arrange'?'arrange_thoughts':
      op==='document'?(args.text===undefined?'read_documents':'write_document'):op==='remind'?'remind':null
    if(req.thought!==live.thought||!(visible.includes('select_context')||name&&visible.includes(name)))throw Error('当前思维没有对应的构思工具')
    if(op==='letter'){
      let text=stage?.readLetter?.(args.path)
      // Only a branch's own frozen correspondence can use the original-world
      // address in a show. Its clock cannot be compared with the theater tick.
      if(text===undefined&&Boolean(stage)===branch&&live.mode!=='trial'&&typeof args.path==='string'){
        const id=args.path.split('/')[4]
        if(uuid.test(id)&&args.path===letterLink(id)){
          const receipt=join(receiptDir(id),'行动.json')
          const history=join(root,'往来','信件',id,'历史')
          if(lstatSync(receiptDir(id),{throwIfNoEntry:false})?.isDirectory()&&existsSync(receipt)
             &&(!branch||lstatSync(history,{throwIfNoEntry:false})?.isFile())){
            const received=json<Spec>(receipt)
            if(received.mode==='letter'&&received.name===live.name){
              const envelope=mail.envelope(id)
              if(envelope.to===live.name&&(branch||envelope.due<=now))text=mail.open(id).body
            }
          }
        }
      }
      if(text===undefined)throw Error('未找到已投递给本灵的来信')
      return {text}
    }
    return heart.apply(args,now,live.mode==='trial'?'trial':stage)
  }
  function pausedThoughts(){
    const paused=new Set<string>()
    for(const folder of folders(evidence)){
      const file=join(evidence,folder,'行动.json')
      if(!existsSync(file))continue
      try{
        const s=json<Spec>(file)
        if(s.mode!=='trial'&&s.status==='paused')paused.add(s.name+'/'+(s.pause?.thought??'*'))
      }catch(error){
        // A damaged record cannot invalidate every other spirit's clock. Protect
        // its owner unless an independent, completed experience already exists.
        const dir=join(evidence,folder)
        if(!existsSync(join(dir,'思维'))){
          try{
            const owner=birth(read(join(dir,'原点.md'))).name
            if(validName(owner)&&!existsSync(join(spirits,owner,'经历',folder.slice(3),'行动.json')))paused.add(owner+'/*')
          }catch{/* No identifiable thought; its record remains visible as damaged. */}
        }
        console.error('无法判定暂停状态',folder,error)
      }
    }
    return paused
  }
  return {root,assets,boxes,saveBoxScope,names,receiveTools,receiveModel,manual,mindTool,stageRun,stageRetry,history,enforce,structure,part,impressions,trail,linkedFile,space,savedDeliveries,configureHeart,participants,wake,scope,compose,pausedThoughts,interact,takeInput,terminalScope,environmentFor,http,search,terminal,timer,resume,requestPause,patchEvent,toolEvent,authorize,state,profile,create,prepare,retry,variant,compare,requestStop,finish,detail,mail,receive,pending,configure,saveSystem,systemFor}
}
export type Store=ReturnType<typeof storage>
export type State=ReturnType<Store['state']>
export type Profile=ReturnType<Store['profile']>
export type Detail=ReturnType<Store['detail']>

