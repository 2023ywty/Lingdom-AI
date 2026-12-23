import type {Graph,RecordItem} from './types.ts'
import {resolve,validate} from './resolve.ts'

export type Walk={current:string,history:RecordItem[],trail:string[],done:boolean}

export function start(g:Graph):Walk{
  const starts=g.nodes.filter(n=>n.kind==='start')
  const roots=starts.length?starts:g.nodes.filter(n=>!g.edges.some(([,to])=>to===n.id))
  if(roots.length!==1)throw Error(g.nodes.length?'请指定唯一的起点。':'请先添加节点。')
  return {current:roots[0].id,history:[],trail:[],done:false}
}

export function readRaw(text:string,i:number){
  try{
    const v=JSON.parse(text)
    if(v&&typeof v==='object'&&!Array.isArray(v))return v
  }catch{/* Report the material position even for invalid JSON. */}
  throw Error('第 '+(i+1)+' 段需填写一个有效的 JSON 对象')
}

export function advance(g:Graph,w:Walk,to?:string):Walk{
  if(w.done)return w
  const node=g.nodes.find(n=>n.id===w.current)
  if(!node)throw Error('当前节点已移除，请重新推演。')
  const routes=node.kind==='end'?[]:g.edges.filter(([src])=>src===node.id).map(([,dst])=>dst)
  if(!to&&routes.length>1)throw Error('请选择下一步要前往的节点。')
  const next=to??routes[0]
  if(next!==undefined&&(!routes.includes(next)||!g.nodes.some(n=>n.id===next)))throw Error('下一步无效，请检查执行连线。')
  const history=w.history.slice()
  if(node.kind==='think'){
    const {model,effort,parts,issues}=resolve(g,node,history)
    if(issues.length)throw Error(issues[0])
    if(!model.trim()||!effort.trim())throw Error('请先设置模型和思考强度。')
    parts.forEach(({role,text},i)=>{if(role==='raw')readRaw(text,i)})
    if(!node.sample.trim())throw Error('请先填写这次思考的模拟返回。')
    const [error]=validate(node)
    if(error)throw Error(error)
    history.push({id:node.id,model,effort,sample:node.sample})
  }
  return {current:next??node.id,history,trail:[...w.trail,node.id],done:next===undefined}
}

export function back(w:Walk):Walk{
  const current=w.trail.at(-1)
  if(!current)return w
  const history=w.history.at(-1)?.id===current?w.history.slice(0,-1):w.history
  return {current,history,trail:w.trail.slice(0,-1),done:false}
}
