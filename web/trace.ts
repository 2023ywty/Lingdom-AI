import type {Detail} from '../server/store.ts'
import {btn,el,esc,n} from './ui'

const metrics={input:'输入',time:'耗时',output:'输出'}
type Metric=keyof typeof metrics
export const traceCount=(d:Detail)=>Math.max(d.requests.length,d.receipts.length)
export function traceRoute(){
  const match=location.hash.match(/^#trace\/([a-z0-9-]+)\/(\d+)\/(input|time|output)$/i)
  return match?{id:match[1],index:Number(match[2])-1,metric:match[3].toLowerCase() as Metric}:undefined
}
export function traceURL(id:string,index:number,metric:Metric){
  return '#trace/'+encodeURIComponent(id)+'/'+(index+1)+'/'+metric
}
const pad=(i:number)=>String(i+1).padStart(2,'0')
export function chart(d:Detail,labels:string[],index:number,metric:Metric){
  const values=labels.map((_,i)=>{
    const r=d.receipts[i]
    return metric==='time'?r?.duration_ms:r?.usage?.[metric==='input'?'input_tokens':'output_tokens']
  })
  const max=values.reduce<number>((v,x)=>Number.isFinite(x)?Math.max(v,x!):v,0)
  const unit=metric==='time'?'ms':'Token'
  const legend=metric==='input'?'<span class="cached">■</span> 缓存　<span class="fresh">■</span> 未缓存　■ 拆分未知':metric==='time'?'本次推理用时':'含推理 Token'
  const buttons=Object.entries(metrics).map(([key,label])=>btn('metric',label,'under',undefined,key,'aria-pressed="'+(key===metric)+'"')).join('')
  const bars=labels.map((label,i)=>{
    const value=values[i],cached=d.receipts[i]?.usage?.cached_input_tokens
    const valid=value!=null&&Number.isFinite(value)&&value>=0
    const split=valid&&metric==='input'&&cached!=null&&cached>=0&&cached<=value
    const rect=(x:number,w:number,c:string)=>max&&w>0?`<rect x="${100*x/max}%" width="${100*w/max}%" height="8" y="3" class="${c}"/>`:''
    const bar=!valid?'':split?rect(0,cached,'cached')+rect(cached,value-cached,'fresh'):rect(0,value,metric)
    const title='思考 '+pad(i)+' · '+label+' · '+metrics[metric]+' '+(valid?n(value)+' '+unit:'未知')+(split?'，缓存 '+n(cached)+'，未缓存 '+n(value-cached):'')
    return `<button type="button" class="round-item" data-round="${i+1}" aria-pressed="${i===index}" title="${esc(title)}" aria-label="${esc(title)}">
      <small>${pad(i)}</small><span>${esc(label)}</span><svg height="14" aria-hidden="true">${bar}</svg><b>${valid?n(value):'—'}</b></button>`
  }).join('')
  return `<div class="line"><strong>逐轮记录</strong><div class="viz-toolbar" role="group" aria-label="图表指标">${buttons}</div></div>
    <div class="line hint"><span>${legend}</span><span>${unit}</span></div>${bars}`
}

export function bindTrace(d:Detail,labels:string[],render:(index:number)=>string){
  const plot=el('plot'),focus=el('traceFocus'),count=labels.length
  if(!count)return
  function draw(){
    const target=traceRoute()
    const route=target?.id===d.summary.id?target:undefined
    const metric=route?.metric??'input'
    const index=route&&route.index>=0&&route.index<count?route.index:count-1
    plot.innerHTML=chart(d,labels,index,metric)
    const go=(i:number,m=metric)=>{
      if(i<0||i>=count)return
      const hash=traceURL(d.summary.id,i,m)
      if(location.hash!==hash)history.pushState(null,'',hash)
      if(m!==metric||i!==index)draw()
      const selector=m!==metric?'[data-id="'+m+'"]':'[data-round="'+(i+1)+'"]'
      const button=plot.querySelector<HTMLButtonElement>(selector)!
      button.focus({preventScroll:true})
      button.scrollIntoView({block:'nearest'})
    }
    plot.onclick=e=>{
      const button=(e.target as Element).closest('button')
      if(button?.dataset.round)go(Number(button.dataset.round)-1)
      if(button?.dataset.do==='metric')go(index,button.dataset.id as Metric)
    }
    plot.onkeydown=e=>{
      if(['ArrowUp','ArrowDown','Home','End'].includes(e.key)){
        e.preventDefault()
        go(e.key==='Home'?0:e.key==='End'?count-1:index+(e.key==='ArrowUp'?-1:1))
      }
    }
    if(focus.dataset.round!==String(index+1)){
      focus.dataset.round=String(index+1)
      focus.innerHTML=`<div class="line"><strong>思考 ${pad(index)}</strong><div>
        <button class="under" data-step="-1" ${index?'':'disabled'}>‹　上一轮</button>
        <button class="under" data-step="1" ${index+1<count?'':'disabled'}>下一轮　›</button></div></div>${render(index)}`
      focus.scrollTop=0
    }
    plot.dispatchEvent(new Event('tracechange',{bubbles:true}))
    focus.onclick=e=>{
      const step=(e.target as Element).closest<HTMLButtonElement>('button[data-step]')
      if(step){go(index+Number(step.dataset.step));focus.querySelector<HTMLButtonElement>('button[data-step="'+step.dataset.step+'"]:not(:disabled)')?.focus({preventScroll:true})}
    }
  }
  draw()
  plot.addEventListener('route',draw)
}
