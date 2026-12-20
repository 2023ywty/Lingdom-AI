import type {Store} from '../../server/store'
import type {Icon} from '../marks'
export type Structure=ReturnType<Store['structure']>
export type View='tree'|'nodes'|'pulse'
export const modes={tree:'文件结构',nodes:'脉络结构',pulse:'运行结构'}
export const origin='原点.md',images='意象/初始意象.md'
export const parent=(p:string)=>p.slice(0,Math.max(0,p.lastIndexOf('/')))
export const base=(p:string)=>p.split('/').at(-1)!
export const title=(p:string)=>base(p).replace(/\.(md|json)$/i,'').replace(/^@/,'')
export const glyph=(path:string):Icon=>({
  原点:'lotus',初始意象:'stars',自我:'person',思维:'pulse',念头:'stars',印象:'book',经历:'clock',记忆:'box',认识:'nodes',见闻:'eye',
  往来:'mail',关系:'link',能力:'settings',造物:'box',算力:'pulse',启蒙:'lotus',心中:'book',脑海:'paper',思考:'pulse',
  触发:'clock',行动:'play',构思:'settings',拼装:'tree',推理:'stars',交接:'link'
} as Record<string,Icon>)[title(path)]??'paper'
export const accent=(path:string)=>['初始意象','原点','自我','意象'].includes(title(path))?'gold':
  ['印象','经历','记忆','认识','见闻'].includes(title(path))?'lilac':
  ['造物','算力','能力','往来','关系'].includes(title(path))?'blue':'mint'

export function concept(path:string){
  if(path.startsWith('经历/'))return '经历'
  if(path===images)return '脉络'
  if(path==='思维/启蒙')return '启蒙'
  if(parent(path).endsWith('/思考'))return '思考'
  if(path.startsWith('思维/')&&parent(path)==='思维')return '思维'
  if(path.startsWith('往来/'))return '往来'
  return title(path)
}
export const steps:Record<string,[string,string,string]>={
  意象:['灵域世界里的基本概念','意象/初始意象.md · 意象/意象.md','初始意象每刻与默认原文对齐。意象.md 由各灵独立维护。'],
  触发:['检查行动入口','server/cadence.ts · tick','手动启蒙从调试终端进入，收信检查到期信封，三分钟刻度检查已接入的思维。到期事项、定向提醒和待梳理行动按思维合并。正在运行或暂停的思维不会再启动一段并行行动。'],
  行动:['登记本次调用','server/store.ts · wake','一次行动可包含多次模型请求。刻度唤醒会创建一条行动记录，保存思维名、事件和系统文字，按当前默认配置使用 Luna low。暂停续发沿用原行动编号。'],
  构思:['读取构思方案','server/heart.ts · apply','用 arrange 局部增删和移动引用，用 compose 整体重排。引用从 a00 到 z99 排列，同位保留放入顺序。原文件正文保持不变。新事件默认放到 z99。'],
  启蒙:['首个请求','server/cadence.ts · prepareHeart','启蒙首次请求将原点正文放在 a00，自我正文放在 a01。后续仍带入自我。预建的脑海为 null，首次请求前才写入实际内容。'],
  自我:['每次固定带入','server/heart.ts · fixed','每次请求固定在 a01 放入自我正文，清空引用或重新排列可选材料都不能移除它。'],
  思绪:['心中想法的排序表','server/heart.ts · frame','a00 至 z99 按编码排列。同位按放入顺序，固定材料优先，新事件默认放在 z99。思绪由选取方案与固定位置合成。'],
  心中:['重读选中的原件','server/heart.ts · frame','每次请求前，服务按引用重新读取原件并加入新事件。心中.json 保存选取方案和调度信息。梳理印象开始行动时带入自我、选中的印象与新事件。'],
  拼装:['合入系统与工具','engine/mind.rs · weave','Core 保留工具声明，将心中各份材料按顺序转成 user 输入，再衔接本次行动的其他内容。启蒙首次带入 a00 原点正文，所有请求都有 a01 自我正文。'],
  脑海:['保存请求快照','engine/mind.rs · Action::prepare','系统文字和输入在请求模型前写入这段思维唯一的脑海.json。保存成功后才通知调度器请求已准备。下一次会更新这份文件，旧请求另存于行动记录中。'],
  推理:['访问 Codex Core','engine/step.rs · run','模型、思考强度和拼装后的输入进入 Core 的流式调用。工具可能促成下一次推理。接入刻度的思维每刻最多发起一次推理。'],
  思考:['保存本次输出','engine/mind.rs · Action::run','模型返回后，思考目录新增一份以独立编号命名的 JSON，保存响应编号和输出项。输出可能是文字，也可能包含工具调用。'],
  能力:['执行工具调用','engine/initial.rs · dispatch','当输出要求调用工具，程序执行已开放的操作并记录事件。工具结果可进入下一轮请求，基础工具本身不额外占用一个刻度。'],
  交接:['判断是否排队','server/store.ts · finish','格林童话中启用梳理的灵，在本体行动结束且有模型回执时登记编号。停止和失败也计入。暂停暂不交接，试跑和梳理自身除外。'],
  经历:['不可修改的详细事件记录','server/trail.ts · saveExperience','本体行动结束时，按行动编号保存请求、回执、事件和当时的行动状态。暂停等待续发，独立试跑单独留存。'],
  印象:['下个可用刻度','server/heart.ts · triggers','梳理思维在空闲刻度接收最后一段思考与行动脉络。是否写入印象、是否将它选入心中是两个独立决定。文字答复不会自动转存为印象。'],
  原点:['诞生时的起点','server/store.ts · create','创建灵时复制默认结构，将名字、域和唤醒者等信息填入原点。初始脉络中的链接指向这个灵自己的文件或目录。'],
  脉络:['文档之间的索引','server/structure.ts · links','脉络视图从原件中的相对链接生成。目录归属在文件结构中展示。选入心中、模型请求和回执的关系在运行结构中展示。'],
  往来:['信件原件与索引','server/letters.ts · send','一封信的正文与信封保存在共用的往来目录。收发双方各自的信件目录存放指向同一原件的索引。'],
  文档:['属于灵的文件','server/heart.ts · document','灵可通过构思工具读取原件。写入时可以核对旧版本，修改后的内容在下次按引用读取时生效。此处只展示文件内容。']
}
export const route=['触发','行动','构思','心中','拼装','脑海','推理','思考','能力','交接','印象']
export function prepare(data:Structure,table:string){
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
  const children=(p:string)=>items.filter(i=>parent(i.path)===p)
  const label=(path:string)=>parent(path).endsWith('/思考')?'思考 · '+base(path).slice(-13,-5):title(path)
  const meaning=(path:string)=>path===images?'意象与对应含义':terms[concept(path)]??''
  const related=(key:string)=>items.filter(i=>concept(i.path)===key)
  return {...data,items,byPath,terms,children,label,meaning,related,thoughts}
}
export type Model=ReturnType<typeof prepare>
