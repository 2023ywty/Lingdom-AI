import type {Store} from '../../server/store'
import type {BranchAction} from '../../server/theater/contract'
import type {Icon} from '../marks'
import {chapters,entry,topic,type Domain} from './domain'
export type Structure=ReturnType<Store['structure']>&{actions?:BranchAction[]}
export type View='tree'|'nodes'|'pulse'
export const modes={tree:'文件结构',nodes:'脉络结构',pulse:'运行结构'}
export const origin='原点.md',images='意象/世界意象.md'
export const parent=(p:string)=>p.slice(0,Math.max(0,p.lastIndexOf('/')))
export const base=(p:string)=>p.split('/').at(-1)!
export const title=(p:string)=>base(p).replace(/\.(md|json)$/i,'').replace(/^@/,'')
export const glyph=(path:string):Icon=>({
  意象:'stars',原点:'lotus',世界意象:'stars',脉络:'nodes',自我:'person',思维:'pulse',念头:'stars',印象:'book',经历:'clock',记忆:'box',认识:'nodes',见闻:'eye',
  往来:'mail',关系:'link',能力:'settings',造物:'box',算力:'pulse',启蒙:'lotus',心中:'book',思绪:'tree',脑海:'paper',思考:'pulse',
  触发:'clock',行动:'play',构思:'settings',拼装:'tree',推理:'stars',交接:'link',收信:'mail',临时收信:'mail',事项:'clock',分支:'split',装载:'settings'
} as Record<string,Icon>)[title(path)]??'paper'
export const accent=(path:string)=>['世界意象','原点','自我','意象','脉络'].includes(title(path))?'gold':
  ['印象','经历','记忆','认识','见闻'].includes(title(path))?'lilac':
  ['造物','算力','能力','往来','关系','收信','临时收信','装载'].includes(title(path))?'blue':'mint'

export function concept(path:string){
  if(path.startsWith('@'))return title(path)
  if(path==='思维/启蒙')return '启蒙'
  if(path.startsWith('思维/')){
    if(parent(path)==='思维')return '思维'
    if(parent(path).endsWith('/思考'))return '思考'
    return title(path)
  }
  // A document named 自我.md in 印象/ is still an impression.
  return path.includes('/')?path.split('/')[0]:title(path)
}

// Short captions also appear on the running diagram. Definitions come only
// from the selected spirit's 世界意象.md, never from these implementation notes.
export const steps:Record<string,[string,string,string]>={
  意象:['两份意象文件','server/defaults.ts · spiritRules','世界意象.md 跟随默认原文，每个时点校正。意象.md 留给各灵自行补充，已有内容会保留。'],
  原点:['封存诞生原文','server/store.ts · create','创建时填入名字、诞生的域与唤醒者。来自唤醒者的祈愿空一行接在默认祈愿之后。原点单独封存，启动和时点检查会校正工作副本。'],
  自我:['每次固定带入','server/heart.ts · fixed','同一个灵的各段思维共用自我.md。每次正常组装都会重读正文，固定在 a01，梳理印象也会带入。'],
  脉络:['沿索引查找原件','server/structure.ts · links','脉络图呈现当前灵目录内的 Markdown 相对链接。行动另有按轮次建立的索引，可沿它找到请求、事件和回执。'],
  算力:['核对实际用量','engine/initial.rs · report','算力.md 留有来源和账户两栏。每次模型返回的用量另记在行动回执里。修改这里的文字不会改变订阅额度。'],
  思维:['一段连续的会话','engine/mind.rs · Thinking','每段思维独立保存心中、脑海和逐次思考。同一思维可以经历多次唤醒，每次行动都可能包含多次模型请求。'],
  心中:['按引用重读原件','server/heart.ts · frame','心中.json 记录这段思维选了哪些文件、各放在哪里。组装时再取原文，之后修改文件不会回写先前请求。'],
  思绪:['按位置排列材料','server/heart.ts · ordered','位置从 a00 到 z99。同位先放固定材料，再按放入顺序排列引用。常规交付的新事件默认放在 z99，可另选位置。'],
  构思:['选择与组织材料','engine/abilities.rs · run','构思可以改变下一次请求的材料，也可以改变这段思维以后持续读取的原件。两种操作各有独立的回执。'],
  脑海:['保存请求快照','engine/mind.rs · Action::prepare','每段思维只有一份脑海.json。程序在请求前写入系统文字、模型设置和有序材料，保存成功后才通知调度器准备完成。'],
  行动:['登记系统调用','server/store.ts · record','行动有单独的编号，记录入口、模型、思考强度与工具设置。一次行动能有多次思考。暂停后续发沿用同一编号。'],
  思考:['对照调用与返回','engine/mind.rs · Action::run','在行动记录中按轮次对照模型请求和回执。思维下的思考目录单独保存返回部分，每份 JSON 记录响应编号与输出项。'],
  经历:['封存行动细节','server/trail.ts · saveExperience','本体行动结束时，系统按行动编号保存请求、事件、回执与结束状态的只读副本。暂停时等待续发，独立试跑另存。'],
  印象:['整理事件摘要','server/heart.ts · triggers','梳理思维收到最后一段有回执的思考和整段行动的脉络。写入印象文档、把它放进心中是两次独立操作。'],
  念头:['一个具体的想法','原点.md · 最初的念头','原点承载诞生时的最初念头。其他念头可以出现在思考、信件或文档里，系统没有规定它们的保存形式。'],
  记忆:['灵对自己的认识','世界意象.md · 记忆','记忆没有独立的文档或目录。可对照自我、印象和经历查看留下的材料。仅凭文件存在，无法判断灵是否已经认识到它。'],
  认识:['记录理解与判断','server/heart.ts · resolve','认识目录可以按主题保存多份 Markdown。每份文档都能单独查阅，也可以选入某段思维，持续重读。'],
  关系:['分别维护关联','server/heart.ts · resolve','原点记录诞生时的初始关系。后来形成的关联可以在关系目录分开记录。改写这些文档不会修改封存的原点。'],
  能力:['按声明执行工具','engine/dispatch.rs · prepare','能力目录存放灵自己的材料。真正可执行的操作由本次行动开放，再按本次模型请求中声明的命名空间和函数名核对。'],
  造物:['文档和工作目录','server/store.ts · prepare','造物目录可以记录作品、位置与说明。要读写实际工程，还要看行动接入的工作目录和工具权限。'],
  见闻:['保存外界信息','server/heart.ts · apply','搜索、读取文件或网络请求的工具回执留在行动中。要作为见闻长期保留，灵可以另外写入见闻目录。'],
  往来:['共享信件原件','server/letters.ts · send','主库将信封和正文保存到共用信件库。寄件灵与收件灵的信件目录各留一份索引，指向同一封信。'],
  启蒙:['诞生后的第一段思维','server/cadence.ts · prepareHeart','常规启蒙的首次请求将原点正文放在 a00，自我正文放在 a01。以后再次唤醒这段思维，仍会读自我。'],
  触发:['检查行动入口','server/cadence.ts · tick','手动启蒙、自动收信、到期事项和提醒都能启动行动。已接入刻度的思维会合并到期事件，运行或暂停中的思维不会被重复启动。'],
  拼装:['合入系统与工具','engine/mind.rs · weave','程序把心中各项转成有序输入，连同系统文字、工具声明和本次行动保留的材料一起交给 Core。'],
  推理:['访问 Codex Core','engine/step.rs · Step::run','模型、思考强度与本轮输入进入 Core 的流式调用。输出增量用于现场显示，完成后按完整输出项保存。'],
  交接:['排入梳理队列','server/store.ts · finish','自动梳理目前仅接入主库的格林童话域。启用后，本体行动结束且留下回执时登记编号，失败和停止也计入。梳理自身和试跑不交接。'],
  收信:['主库独立收信','server/store.ts · receive','主库每三分钟处理一批到期信件。自动接收时，每封信以自己的编号建立收信思维，先带入链接和短讯。'],
  临时收信:['场内传递判断','server/theater/plan.ts · planAction','同一时点送给同一思维的场内信件合成一批。临时思维从目标思维已完成的行动分出，在一次行动内把判断交给常规思维。'],
  文档:['读写灵的原件','server/heart.ts · apply','文档工具按本灵目录中的相对路径读写。写入时可核对旧版本，原点和经历只读。'],
  事项:['按条件唤醒','server/heart.ts · triggers','事项是带有触发条件的 JSON 文件。写入后，还需把它放在某段思维心中，才能参与该思维的调度。'],
  分支:['沿子思维继续','engine/mind.rs · dispatch','分出思维后，当前行动沿子思维继续。原思维的脑海保留，子思维有自己的心中、脑海和思考目录。'],
  装载:['下一次请求生效','engine/tools.rs · discover','按需工具加载成功后，声明进入后续请求。同一份模型输出中紧随加载发出的调用仍按原声明检查。']
}
// 历史分支按原点中记录的文件位置读取，保留当时的文件名和原文。
export function worldPath(data:Structure){
  if(data.items.some(i=>i.path===images))return images
  return data.items.find(i=>i.path===origin)?.links.find(l=>
    l.target==='意象/初始意象.md')?.target??images
}
export function prepare(data:Structure,table:string,stage=false,office=false,domain?:Domain){
  const images=domain?.shared??worldPath(data)
  const terms:Record<string,string>=Object.create(null)
  for(const line of table.split(/\r?\n/).filter(l=>l.startsWith('|')).slice(2)){
    const [,name,def]=line.split('|').map(v=>v.trim())
    if(name)terms[name]=def
  }
  const items=data.items.map(i=>({...i,virtual:false}))
  const exists=new Set(items.map(i=>i.path))
  const thoughts=items.filter(i=>i.dir&&parent(i.path)==='思维')
  for(const mind of thoughts){
    for(const file of ['心中.json','脑海.json']){
      const path=mind.path+'/'+file
      if(!exists.has(path))items.push({path,dir:false,links:[],virtual:true})
    }
  }
  const byPath=new Map(items.map(i=>[i.path,i]))
  const records=new Map<string,BranchAction>()
  for(const run of data.actions??[]){
    records.set('经历/'+run.id,run)
    if(run.kind==='mail'&&!records.has('思维/'+run.thought))records.set('思维/'+run.thought,run)
  }
  const alias=(path:string)=>{
    const run=records.get(path)
    if(!run)return ''
    const name=run.kind==='mail'?'收信':run.kind==='opening'?'入场':'唤醒'
    return name+' · 刻度 '+run.tick+' · 第 '+run.order+' 条'
  }
  const children=(p:string)=>items.filter(i=>parent(i.path)===p)
  const label=(path:string)=>domain?topic(path)?.name??title(path):alias(path)||(parent(path).endsWith('/思考')?'思考 · '+base(path).slice(-13,-5):title(path))
  const meaning=(path:string)=>domain?topic(path)?.hint??'':path===images?'意象与对应含义':terms[concept(path)]??''
  const related=(key:string)=>items.filter(i=>concept(i.path)===key)
  const home=domain?entry:origin,notes=domain?chapters(domain.guide):undefined
  return {...data,home,notes,images,stage,office,items,byPath,terms,children,alias,records,label,meaning,related,thoughts}
}
export type Model=ReturnType<typeof prepare>
