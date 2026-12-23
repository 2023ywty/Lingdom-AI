import type {State} from '../../server/store.ts'
import {runType,liveLabel} from '../mind'
import {lastOutput} from '../response'
import {model,status} from '../records'
import {btn,esc,n,opt,time} from '../ui'
import {icon,type Icon} from '../marks'
import './overview.css'

type Rows=State['records']
type Row=Rows[number]
const when=(r:Row)=>r.started?time(r.started)+':'+String(new Date(r.started).getSeconds()).padStart(2,'0'):'—'
const engine=(r:Row)=>model(r.model)+' · '+(r.effort||'—')
const known=(r:Row)=>r.total??(r.counts&&r.counts.round>r.counts.unknown?r.counts.total:null)
const tokens=(r:Row)=>known(r)==null?'用量未知':(r.total==null?'已知 ':'')+n(known(r)!)+' Token'
const title=(r:Row)=>[when(r),r.name,runType(r),engine(r),status[r.status],n(r.rounds)+' 次思考',tokens(r)].join('　')
const total=(rows:Rows)=>rows.reduce((sum,r)=>sum+(known(r)??0),0)
const unknown=(rows:Rows)=>rows.filter(r=>r.total==null).length
const amount=(rows:Rows)=>rows.length&&rows.every(r=>known(r)==null)?'—':n(total(rows))
const heading=(text:string,tail='')=>`<div class="ov-head"><strong>${text}</strong>${tail}</div>`
const open=(r:Row,content:string)=>`<button type="button" data-do="detail" data-id="${esc(r.id)}" data-state="${r.status}"
  title="${esc(title(r))}" aria-label="${esc(title(r))}">${content}</button>`

let rounds=false,local=false
function activity(rows:Rows){
  const recent=rows.toReversed()
  const measure=(r:Row)=>rounds?r.rounds:known(r)
  const peak=Math.max(...recent.map(r=>measure(r)??0))
  const bars=recent.map(r=>{
    const size=measure(r),h=peak&&size!=null?size/peak*100:0
    const incomplete=size==null||(!rounds&&r.total==null)
    return open(r,`<svg width="100%" height="100%" aria-hidden="true">
      <rect y="${100-h}%" width="100%" height="${h}%"/>
      ${incomplete?`<line x1="0" x2="100%" y1="${99-h*.98}%" y2="${99-h*.98}%" stroke="var(--gold)" stroke-width="2" stroke-dasharray="4 2"/>`:''}
      </svg>`)
  }).join('')
  return `<div class="ov-chart"><div class="ov-scale"><span>${peak?n(peak):'—'}</span><span>0</span></div>
      <div class="ov-bars">${bars}</div>
      <div class="ov-dates"><span>${when(recent[0])}</span>${!rounds&&unknown(recent)?'<span>虚线 · 用量缺失或仅计已知部分</span>':''}
      <span>${recent.length>1?when(recent.at(-1)!):''}</span></div></div>
      <output class="ov-focus">${esc(title(rows[0]))}</output>`
}

function history(rows:Rows){
  const cells=(values:string[])=>values.map(value=>'<span>'+esc(value)+'</span>').join('')
  return `<div class="ov-log"><div>${cells(['开始','灵','行动','模型 · 强度','结果摘要','状态','思考','Token'])}</div>`+
    rows.map(r=>open(r,cells([when(r),r.name,runType(r),engine(r),r.error||r.final?.replaceAll('**','')||lastOutput(r),
      r.status==='paused'?'已暂停':status[r.status],n(r.rounds),known(r)==null?'未知':(r.total==null?'已知 ':'')+n(known(r)!)]))).join('')+'</div>'
}

function queue({running,records,unavailable}:State){
  const issues=Object.entries(unavailable??{}).map(([name,error])=>
    '<p class="error">未载入 '+esc(name)+' · '+esc(error)+'。修复后重启服务。</p>').join('')
  const actions=records.filter(r=>r.unread||r.questions||r.status==='paused')
  const live=running.map(l=>btn('detail',liveLabel(l),'ov-live','pulse',l.id)).join('')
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
    const info=esc(name+' · '+(sum?n(percent)+'% 已知用量 · ':'')+unknown(group)+' 次用量不全')
    return interactive?`<button type="button" title="${info}" data-filter="${field}" data-value="${esc(value)}">${inner}</button>`
      :`<div title="${info}">${inner}</div>`
  }).join('')+'</div>'
}

function entry(op:string,glyph:Icon,label:string,detail:string){
  return `<button class="ov-entry" data-do="${op}">${icon(glyph,21)}<span><b>${esc(label)}</b><small>${esc(detail)}</small></span>${icon('open',17)}</button>`
}
function start(state:State,name:string){
  const manual=state.manual.includes(name)
  return `<div class="ov-start"><small>${esc(name)} · ${name==='默认'?'初始模板':manual?'亲自通信':'本体'}</small>
    <h3>${state.records.length?'当前灵还没有行动':'还没有本体或试跑记录'}</h3>
    ${entry('design','nodes','设计运转流程','编排思维和上下文，离线预览脑海')}
    ${manual?entry('mail','mail','查看往来','亲自阅读或寄出信件'):entry('launch','stars','配置启蒙与试跑','查看系统上下文、模型和工具权限，确认后再发起请求')}
    ${entry('agent','pulse','查看 Agent 实录','查时样本、双灵对话演示与小剧场行动')}
    ${entry('sandbox','box','管理沙箱','查看工作区、文件和运行状态')}
    </div>`
}
function track(state:State,name:string){
  const rows=state.records.filter(r=>!local||r.name===name).slice(0,24)
  const option=(k:string,label:string,on:boolean)=>`<button type="button" data-track="${k}" aria-pressed="${on}">${label}</button>`
  const toolbar=`<div class="ov-head">
    <strong>${rows.length?'最近 '+rows.length+' 次行动':'行动'}</strong>
    <div>${option('all','全部灵',!local)+option('local','当前灵',local)}</div>
    ${rows.length?'<div>'+option('tokens','Token',!rounds)+option('rounds','思考次数',rounds)+'</div>':''}</div>`
  return (state.records.length?toolbar:'')+(rows.length?activity(rows)+
    heading('行动记录',btn('resources','资源明细','under','open'))+history(rows):start(state,name))
}

export function bindOverview(state:State,name:string){
  const node=document.getElementById('ov-track')!
  const point=(button:HTMLButtonElement)=>{
    const id=button.dataset.id
    if(!id)return
    node.querySelectorAll<HTMLButtonElement>('[data-id]').forEach(b=>b.classList.toggle('linked',b.dataset.id===id))
    node.querySelector('output')!.textContent=button.title
  }
  const pick=(e:Event)=>{
    const button=(e.target as Element).closest<HTMLButtonElement>('[data-do=detail]')
    if(button)point(button)
  }
  node.onpointerover=pick
  node.addEventListener('focusin',pick)
  node.onkeydown=e=>{
    const bar=(e.target as Element).closest('.ov-bars button')
    if(!bar||!['ArrowLeft','ArrowRight'].includes(e.key))return
    e.preventDefault()
    const next=e.key==='ArrowLeft'?bar.previousElementSibling:bar.nextElementSibling
    if(next instanceof HTMLButtonElement)next.focus()
  }
  node.onclick=e=>{
    const k=(e.target as HTMLElement).dataset.track
    if(!k)return
    if(k==='rounds'||k==='tokens')rounds=k==='rounds'
    else local=k==='local'
    node.innerHTML=track(state,name)
    node.querySelector<HTMLButtonElement>('[data-track="'+k+'"]')?.focus({preventScroll:true})
  }
}

export function overview(state:State,name:string){
  const rows=state.records
  return `<div class="ov"><div class="ov-layout"><div id="ov-track">
    ${track(state,name)}
    </div><div>
    ${queue(state)}
    ${rows.length?heading('本体与试跑用量')+
    `
    <div class="ov-sum"><b>${amount(rows)}</b> 已知 Token</div>
    <p>${n(rows.length)} 次行动　·　${n(unknown(rows))} 次用量不全</p>
    ${ranking(rows,'name',false)}`:heading('本机')+
      entry('people','person',state.people.length+' 个灵','切换或新建')+
      entry('system','settings','系统与收信','每 '+state.batchMinutes+' 分钟 · '+model(state.receiveModel.model)+' · '+state.receiveModel.effort)}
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
  if(largest)rows.sort((a,b)=>(known(b)??-1)-(known(a)??-1))
  const choose=fields.map(k=>{
    const values=new Set(state.records.map(r=>r[k]||''))
    return `<select aria-label="${dimension[k]}" data-field="${k}">${opt('','全部'+dimension[k],filter[k]==null)}`+
      Array.from(values,v=>opt('='+v,label(k,v),filter[k]===v)).join('')+'</select>'
  }).join('')
  const stats=`<div class="ov-sum"><b>${amount(rows)}</b> 已知 Token　·　${n(rows.length)} 次行动　·　${n(unknown(rows))} 次用量不全</div>`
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
