import type {Declaration,ToolBook} from '../../server/design-tools.ts'
import type {Step} from './plan.ts'

export const names=(schema:Declaration)=>schema.tools.flatMap(g=>g.tools.map(t=>g.name+'.'+t.name))
export type Outcome={added:string[],book:ToolBook,result:string,auto:boolean,warning?:string}
const fileOrder=['files','view_image','write_file','apply_patch']

// Project declaration changes only. No tool executes, including the simulated environment change.
export function projectCall(s:Step,book:ToolBook,visible:string[]):Outcome{
  const unchanged:Outcome={added:[],book,result:s.result,auto:false}
  if(!s.call)return unchanged
  const fail=(warning:string,error:string)=>({...unchanged,auto:true,warning,result:JSON.stringify({error})})
  if(!visible.includes(s.call)){
    const name=s.call.split('.')[1]
    const error=!Object.hasOwn(book.access,name)?'unknown tool':book.access[name]==='off'?'tool disabled for this action':'tool not loaded in this request'
    return fail(s.call+' 当前不可调用，请先加载或检查行动设置。',error)
  }
  let args
  try{args=JSON.parse(s.args)}catch{return fail('模拟参数不是有效 JSON。','invalid arguments')}
  if(!args||typeof args!=='object'||Array.isArray(args))return fail('工具参数需要一个对象。','expected object arguments')
  if(s.call==='workspace.environment'&&s.attach&&book.attach){
    if(args.op!=='change'||typeof args.directory!=='string'||!args.directory.trim())
      return {...unchanged,warning:'模拟接入需要 op 为 change 并填写 directory。'}
    const {access,members}=book.attach
    return {...unchanged,added:fileOrder.filter(k=>access[k]==='initial'),
      book:{...book,workspace:true,access,members:{...book.members,...members},attach:undefined}}
  }
  const direct=s.call==='ability.load'
  if(!direct&&!(s.call==='mind.select_context'&&args.op==='tools'&&args.keys!==undefined))return unchanged
  const keys=direct?args.能力:args.keys
  if(!Array.isArray(keys)||direct&&(!keys.length||Object.keys(args).length!==1)||keys.some(k=>typeof k!=='string'||!k))
    return fail('加载需要函数名数组。示例　{"能力":["clock_now"]}','invalid load arguments')
  const added:string[]=[]
  for(const key of keys){
    if(!Object.hasOwn(book.access,key)||book.access[key]==='off'||!direct&&!Object.hasOwn(book.members,key))
      return fail('无法加载 '+key+'，整批未生效。请使用本场可用的函数名，省略命名空间。','tool unavailable')
    if(book.access[key]==='deferred'&&!visible.some(t=>t.endsWith('.'+key))&&!added.includes(key))added.push(key)
  }
  return {added,book,result:JSON.stringify({loaded:added}),auto:true}
}
