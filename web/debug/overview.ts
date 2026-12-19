import type {State} from '../../server/store.ts'
import {model,status} from '../records'
import {btn,esc,n,opt,time} from '../ui'
import './overview.css'

type Rows=State['records']
type Row=Rows[number]
const when=(r:Row)=>r.started?time(r.started):'—'
const source=(r:Row)=>r.mode==='wake'?(r.thought==='梳理印象'?'梳理印象':'刻度唤醒'):r.mode==='first'?'启蒙':r.mode==='letter'?'收信':'试跑'
const engine=(r:Row)=>model(r.model)+' · '+(r.effort||'—')
const tokens=(r:Row)=>r.total==null?'用量未知':n(r.total)+' Token'
const title=(r:Row)=>[when(r),r.name,source(r),engine(r),status[r.status],tokens(r)].join('　')
const total=(rows:Rows)=>rows.reduce((sum,r)=>sum+(r.total??0),0)
const unknown=(rows:Rows)=>rows.filter(r=>r.total==null).length
const amount=(rows:Rows)=>rows.length&&unknown(rows)===rows.length?'—':n(total(rows))
const heading=(text:string,tail='')=>`<div class="ov-head"><strong>${text}</strong>${tail}</div>`
const open=(r:Row,content:string)=>`<button type="button" data-do="detail" data-id="${esc(r.id)}" data-state="${r.status}"
  title="${esc(title(r))}" aria-label="${esc(title(r))}">${content}</button>`

function activity(rows:Rows){
  const recent=rows.slice(0,24).reverse()
  if(!recent.length)return '<p>发起行动后，这里会显示每次行动的 Token 用量。</p>'
  const peak=Math.max(...recent.map(r=>r.total??0))
  const bars=recent.map(r=>{
    const h=peak&&r.total!=null?r.total/peak*100:0
    return open(r,`<svg width="100%" height="100%" aria-hidden="true">
      ${r.total==null?'<line x1="0" x2="100%" y1="98%" y2="98%" stroke="currentColor" stroke-width="2" stroke-dasharray="4 2"/>':
        `<rect x="0" y="${100-h}%" width="100%" height="${h}%"/>`}</svg>
      <span>${esc(title(r))}</span>`)
  }).join('')
  return heading('最近 '+recent.length+' 次行动', '<small>按开始时间排列 · Token</small>')+
    `<div class="ov-chart"><div class="ov-scale"><span>${peak?n(peak):'—'}</span><span>0</span></div>
      <div class="ov-bars">${bars}</div>
      <div class="ov-dates"><span>${when(recent[0])}</span>${unknown(recent)?'<span>虚线表示用量未知</span>':''}
      <span>${recent.length>1?when(recent.at(-1)!):''}</span></div></div>`
}

function history(rows:Rows){
  const cells=(values:string[])=>values.map(value=>'<span>'+esc(value)+'</span>').join('')
  return `<div class="ov-log"><div>${cells(['开始','灵','行动','模型 · 强度','结果摘要','状态','思考','Token'])}</div>`+
    rows.map(r=>open(r,cells([when(r),r.name,source(r),engine(r),r.error||r.final?.replaceAll('**','')||'—',
      r.status==='paused'?'已暂停':status[r.status],n(r.rounds),n(r.total??undefined)]))).join('')+'</div>'
}

function queue({active,records,unavailable}:State){
  const issues=Object.entries(unavailable??{}).map(([name,error])=>
    '<p class="error">未载入 '+esc(name)+' · '+esc(error)+'。修复后重启服务。</p>').join('')
  const pending=active?.pending
  const actions=records.filter(r=>r.id!==active?.id&&(r.unread||r.questions||r.status==='paused'))
  const live=active?btn('live',active.name+' · '+(pending?.wait?'计时中':pending?.question?'等待答复':
    pending?'等待确认 · '+pending.tool:active.round?'思考 '+active.round+' 进行中':'正在启动'),'ov-live','pulse'):''
  const rows=actions.map(r=>open(r,`<span>${esc(r.name)} · ${when(r)}</span><span>`+
    [r.questions&&r.questions+' 待答',r.unread&&r.unread+' 未读',r.status==='paused'&&'已暂停'].filter(Boolean).join(' · ')+'</span>')).join('')
  return heading('现场与待处理',btn('inbox','交互','under','chat'))+issues+live+
    (rows?`<div class="ov-queue">${rows}</div>`:live?'':'<p>当前没有待处理的行动。</p>')
}

type Field='name'|'model'|'effort'
const dimension={name:'灵',model:'模型',effort:'思考强度'}
const label=(key:Field,value:string)=>key==='model'?model(value):value||'未知'
function ranking(rows:Rows,field:Field,interactive:boolean){
  const groups=Map.groupBy(rows,r=>r[field]||'')
  const sum=total(rows)
  const ranked=Array.from(groups,([value,group])=>({value,group,size:total(group)})).sort((a,b)=>b.size-a.size)
  return '<div class="ov-rank">'+ranked.map(({value,group,size})=>{
    const percent=sum?100*size/sum:0
    const name=label(field,value)
    const inner=`<span>${esc(name)}</span><span>${n(group.length)} 次</span><b>${amount(group)}</b>
      <svg width="100%" height="3" aria-hidden="true"><rect width="${percent}%" height="3"/></svg>`
    const info=esc(name+' · '+(sum?n(percent)+'% 已知用量 · ':'')+unknown(group)+' 次用量未知')
    return interactive?`<button type="button" title="${info}" data-filter="${field}" data-value="${esc(value)}">${inner}</button>`
      :`<div title="${info}">${inner}</div>`
  }).join('')+'</div>'
}

export function overview(state:State,_name:string){
  const rows=state.records
  return `<div class="ov"><div class="ov-layout"><div>
    ${activity(rows)}
    ${rows.length?heading('近期记录',btn('resources','资源明细','under','open'))+history(rows.slice(0,12)):''}
    </div><div>
    ${queue(state)}
    ${heading('全局用量')}
    <div class="ov-sum"><b>${amount(rows)}</b> 已知 Token</div>
    <p>${n(rows.length)} 次行动　·　${n(unknown(rows))} 次用量未知</p>
    ${ranking(rows,'name',false)}
    ${heading('运行中的工具')}
    <div class="ov-tools">${btn('terminal','终端 '+state.terminalCount,'under','terminal')+
      btn('web_search','搜索 '+state.searchCount,'under','search')+btn('http_request','通信 '+state.httpCount,'under','network')}</div>
    </div></div></div>`
}

const filter:Partial<Record<Field,string>>={}
let largest=false
function usage(state:State){
  const fields=Object.keys(dimension) as Field[]
  const rows=state.records.filter(r=>fields.every(k=>filter[k]==null||filter[k]===(r[k]||'')))
  if(largest)rows.sort((a,b)=>(b.total??-1)-(a.total??-1))
  const choose=fields.map(k=>{
    const values=new Set(state.records.map(r=>r[k]||''))
    return `<select aria-label="${dimension[k]}" data-field="${k}">${opt('','全部'+dimension[k],filter[k]==null)}`+
      Array.from(values,v=>opt('='+v,label(k,v),filter[k]===v)).join('')+'</select>'
  }).join('')
  const stats=`<div class="ov-sum"><b>${amount(rows)}</b> 已知 Token　·　${n(rows.length)} 次行动　·　${n(unknown(rows))} 次用量未知</div>`
  return `<div class="ov-filters">${choose}<button type="button" class="under" data-reset>清除筛选</button></div>`+stats+
    (rows.length?`<div class="ov-groups">${fields.map(k=>'<div>'+heading(dimension[k])+
      ranking(rows,k,true)+'</div>').join('')}</div>`+
      heading('行动明细',`<select aria-label="排序" data-sort>${opt('time','最近开始',!largest)+opt('size','用量从高到低',largest)}</select>`)+history(rows)
      :'<p>没有符合条件的行动。</p>')
}
export function resources(state:State,_name:string){
  return '<div class="ov" id="ov-usage">'+usage(state)+'</div>'
}
export function bindResources(state:State,_name:string){
  const host=document.getElementById('ov-usage')!
  host.onchange=e=>{
    const select=e.target as HTMLSelectElement
    if(select.hasAttribute('data-sort'))largest=select.value==='size'
    else filter[select.dataset.field as Field]=select.value?select.value.slice(1):undefined
    host.innerHTML=usage(state)
    host.querySelector<HTMLSelectElement>(select.dataset.field?'[data-field="'+select.dataset.field+'"]':'[data-sort]')?.focus({preventScroll:true})
  }
  host.onclick=e=>{
    const button=(e.target as Element).closest<HTMLButtonElement>('[data-filter],[data-reset]')
    if(!button)return
    const field=button.dataset.filter as Field
    if(field)filter[field]=filter[field]===button.dataset.value?undefined:button.dataset.value
    else for(const key of Object.keys(filter))delete filter[key as Field]
    host.innerHTML=usage(state)
  }
}
