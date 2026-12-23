import {esc,n} from '../ui'
import type {Capture} from './trace'
import {usage} from '../../server/usage.ts'
import {num} from './paths'

export function breakdown(d:Capture,ix:number,sample:boolean){
  if(sample)return '<p class="note">这组对话用本机回环模拟返回，没有订阅用量。选择查时实测样本或一场真实行动可查看用量。</p>'
  const counts=usage(d.requests.length,d.receipts)
  const items=Array.from({length:counts.round},(_,i)=>d.receipts[i]?.usage)
  const peak=Math.max(1,...items.map(r=>r?.total_tokens??0))
  const bars=items.map((r,i)=>{
    const total=r?.total_tokens
    const split=r&&Number.isFinite(r.cached_input_tokens)&&r.input_tokens>=r.cached_input_tokens&&r.input_tokens+r.output_tokens===total
    const bar=(left:number,width:number,color:string)=>'<rect x="'+left+'" y="0" width="'+width+'" height="10" fill="'+color+'"/>'
    const mark=split?bar(0,r.cached_input_tokens,'var(--mint)')+bar(r.cached_input_tokens,r.input_tokens-r.cached_input_tokens,'var(--blue)')+bar(r.input_tokens,r.output_tokens,'var(--gold)'):
      total!=null?bar(0,total,'var(--dim)'):''
    return '<button data-budget="'+i+'" aria-pressed="'+(i===ix)+'" aria-label="请求 '+(i+1)+'，'+(total==null?'用量未知':total+' Token')+'">'+
      '<code>'+num(i)+'</code><svg aria-hidden="true" viewBox="0 0 '+peak+' 10" preserveAspectRatio="none">'+mark+'</svg><b>'+n(total)+'</b></button>'
  }).join('')
  const r=items[ix]
  const detail=r?['输入 '+n(r.input_tokens),'其中缓存 '+n(r.cached_input_tokens),'输出 '+n(r.output_tokens),'其中推理 '+n(r.reasoning_output_tokens)].join('　 ·　 '):'本次用量未知'
  return '<div class="budget"><div class="legend"><b>请求 '+num(ix)+'</b>'+esc(detail)+'</div>'+
    '<p><span>缓存输入</span><span>其余输入</span><span>输出</span><span>未拆分</span></p>'+bars+
    '<p class="note">同一行动内按总 Token 等比例显示。缓存已包含在输入中，推理已包含在输出中。'+
    (counts.unknown?counts.unknown+' 次用量未知，未计入合计。':'')+'</p></div>'
}
