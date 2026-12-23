import type {Entry, Receipt} from '../server/store.ts'

// These are observations of the response, not claims about execution or attention.
export function lastOutput(r:{calls?:string[],rounds:number}){
  if(r.calls?.length)return '最近回执请求调用 '+r.calls.join('、')
  return r.rounds?'最近回执无文字消息':'暂无模型回执'
}

const reasons:Record<string,string>={
  model_mismatch:'模型不匹配',prefix_mismatch:'前缀不匹配',turn_boundary:'回合边界',
  end_user_mismatch:'最终用户不匹配',organization_mismatch:'组织不匹配',other:'其他'
}
export function reasoningReport(input:Entry[]|undefined,reply:Pick<Receipt,'items'|'reasoning_removals'>|undefined){
  const incoming=input?.filter(i=>i.type==='reasoning').length
  const outgoing=reply?.items.filter(i=>i.type==='reasoning').length
  const removed=reply?.reasoning_removals
  if(!incoming&&!outgoing&&removed==null)return ''
  const counts=Object.entries(removed??{}).map(([k,v])=>(Object.hasOwn(reasons,k)?reasons[k]:k)+' '+v)
  return ['推理项',incoming==null?'编码输入未知':'末次编码输入 '+incoming,
    outgoing==null?'无回执':'本次返回 '+outgoing,
    removed==null?'无服务端移除统计':counts.length?'服务端报告移除 · '+counts.join('、'):'统计中未报告移除'].join(' · ')
}
