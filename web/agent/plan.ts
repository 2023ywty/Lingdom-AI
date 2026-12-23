import type {Entry,Request} from '../../server/store.ts'
import type {ToolBook,ToolSetup} from '../../server/design-tools.ts'
import {names,projectCall,type Outcome} from './load.ts'

export const modes={first:'启蒙',next:'继续行动',wake:'再次唤醒',branch:'分支思维'}
export type Mode=keyof typeof modes
export type Row={slot:string,path:string,text:string}
export type Step={
  mode:Mode,parent:number,name:string,when:string,system?:string,self?:string,rows?:Row[],setup?:ToolSetup,attach?:boolean,inheritStage?:boolean,
  events:{role:'user'|'developer',text:string}[],
  answer:string,call:string,args:string,result:string
}
export type Plan={title:string,origin:string,steps:Step[]}
export function step(mode:Mode,parent:number):Step{
  return {mode,parent,name:'',when:'',events:[],answer:'',call:'',args:'{}',result:''}
}
export function begin(origin:string,self:string,system:string):Plan{
  return {title:'默认灵 · 运转设计',origin,steps:[{...step('first',-1),system,self,rows:[]}]}
}
type Block={key:string,source:string,items:Entry[]}
const message=(role:string,text:string):Entry=>({type:'message',role,content:[{type:role==='assistant'?'output_text':'input_text',text}]})
function response(s:Step,i:number,result:string){
  const items:Entry[]=s.answer?[message('assistant',s.answer)]:[]
  if(s.call){
    const [namespace,name]=s.call.split('.'),call_id='draft_'+(i+1)
    items.push({type:'function_call',namespace,name,arguments:s.args,call_id},{type:'function_call_output',call_id,output:result})
  }
  return items
}
export type Frame={request:Request,blocks:Block[],rows:Row[],self:string,tools:string[],warnings:string[],
  setup:ToolSetup,book:ToolBook,outcome:Outcome,origin:number}
const isTool=(b:Block)=>b.key==='tool'||b.key.startsWith('tool/')
const inHeart=(b:Block)=>b.key.startsWith('心中/')
// Design-time projection, before Core encoding. No tool execution or live document reads.
export function assemble(plan:Plan,resolve:(setup:ToolSetup)=>ToolBook){
  const frames:Frame[]=[]
  for(const [i,s] of plan.steps.entries()){
    const prior=frames[s.parent],carry=s.mode==='next'||s.mode==='branch'
    const self=s.self??prior?.self??'',rows=s.rows??prior?.rows??[]
    const setup=(!carry&&s.setup)||prior?.setup||{}
    const book=carry?prior.outcome.book:resolve(setup)
    const base=s.system??(s.mode==='next'?prior.request.base:'')
    const warnings:string[]=[]
    const extra=rows.filter(r=>r.path!=='自我.md'&&(i||r.path!=='原点.md'))
    if(extra.length!==rows.length)warnings.push('已固定载入的文档只拼入一次。')
    const selected=[...(!i?[{slot:'a00',path:'原点.md',text:plan.origin}]:[]),{slot:'a01',path:'自我.md',text:self},...extra]
    const valid=selected.filter(r=>/^[a-z]\d{2}$/.test(r.slot))
    if(valid.length!==selected.length)warnings.push('位置须为 a00 至 z99，无效材料未拼入。')
    const heart:Block[]=valid.toSorted((a,b)=>a.slot.localeCompare(b.slot)).map(({path,slot,text},j)=>({
      key:'心中/'+slot+'/'+j+'/'+path,source:path,items:[message('user',text)]
    }))
    let blocks:Block[]=[{key:'tool',source:'select-context',items:[book.initial]},...heart]
    const stageParent=s.mode==='wake'&&s.inheritStage&&book.access.stage_action==='initial'
    if(stageParent&&plan.steps[s.parent].call){
      warnings.push('场内母行动必须已结束。当前来源仍有工具调用，先继续到最后一次思考。')
    }else if(carry||stageParent){
      const last=plan.steps[s.parent],items=response(last,s.parent,prior.outcome.result)
      // A stage reads a completed parent request. Its own environment and roster prevail.
      const inherited=stageParent?prior.blocks.flatMap(b=>{
        if(b.key==='tool')return [blocks[0]]
        if(!isTool(b))return [b]
        const k=b.key.slice(5)
        return book.access[k]==='deferred'?[{...b,items:[book.members[k]]}]:[]
      }):prior.blocks.slice()
      if(items.length)inherited.push({key:(last.call?'call/':'answer/')+s.parent,source:'第 '+(s.parent+1)+' 步 · 模拟返回',items})
      else warnings.push('上一步未填写模拟返回，仅预览已知材料。')
      if(prior.outcome.warning)warnings.push('来源步骤 · '+prior.outcome.warning)
      for(const k of prior.outcome.added)inherited.push({key:'tool/'+k,source:k,items:[book.members[k]]})
      if(s.mode==='branch'||stageParent){
        // Match the inherited prefix, retaining the old self as history when it has changed.
        blocks=inherited.map(b=>{
          if(!inHeart(b))return b
          const same=heart.findIndex(h=>(h.key===b.key||h.source==='自我.md'&&b.source==='自我.md')&&JSON.stringify(h.items)===JSON.stringify(b.items))
          return same<0?{...b,key:'history/'+s.parent+'/'+b.key}:heart.splice(same,1)[0]
        })
        blocks.push(...heart)
      }else{
        // Thinking::weave keeps the entire prefix until the selected materials actually change.
        blocks=JSON.stringify(inherited.filter(inHeart))===JSON.stringify(heart)?inherited:
          [...inherited.filter(isTool),...heart,...inherited.filter(b=>!isTool(b)&&!inHeart(b))]
      }
    }
    s.events.forEach((e,j)=>{
      if(e.text)blocks.push({key:'input/'+i+'/'+j,source:'追加消息',items:[message(e.role,e.text)]})
    })
    const tools=blocks.filter(isTool).flatMap(b=>names(b.items[0] as ToolBook['initial']))
    const outcome=projectCall(s,book,tools)
    if(outcome.warning)warnings.push(outcome.warning)
    const thought=s.mode==='first'?'启蒙':s.mode==='branch'?'分支 '+(i+1):prior.request.thought
    const request:Request={at:0,thought,base,input:blocks.flatMap(b=>b.items),keys:blocks.map(b=>b.key),parts:blocks.map(b=>({key:b.key,source:b.source,count:b.items.length}))}
    frames.push({request,blocks,rows,self,tools,warnings,setup,book,outcome,origin:carry?prior.origin:i})
  }
  return frames
}
export function removeStep(plan:Plan,i:number){
  if(!i||!plan.steps[i]||plan.steps.some(s=>s.parent===i))return false
  plan.steps.splice(i,1)
  for(const s of plan.steps)if(s.parent>i)s.parent--
  return true
}
