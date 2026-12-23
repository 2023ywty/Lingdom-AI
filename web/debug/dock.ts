import {messages} from '../interactions'
import {btn,el,esc,help,json,time} from '../ui'
import {icon} from '../marks'
import {traceCount} from '../trace'
import type {Detail,State} from '../../server/store.ts'
import './dock.css'

const tabs={terminal:'本机终端',events:'事件',request:'请求',receipt:'回执',interaction:'交互'}
type Tab=keyof typeof tabs
type EventRow={at:number,event:unknown[]}
let active:Tab='events',expanded=false
let state:State,record:Detail|undefined,index=0
let terminal:ReturnType<typeof import('../terminal').dockTerminal>|undefined
let connecting=false

function setup(root:HTMLElement){
  root.insertAdjacentHTML('beforeend',`<div class="dock-bar">
    ${Object.entries(tabs).map(([key,label])=>`<button type="button" data-tab="${key}" aria-expanded="false">${label}</button>`).join('')}
    <span id="dock-context"></span><button type="button" id="dock-toggle">${icon('down',15)}</button>
    </div><div class="dock-content" hidden><div id="dock-term" hidden></div><div id="dock-info" hidden></div></div>`)
  root.querySelector<HTMLElement>('.dock-bar')!.onclick=e=>{
    const button=(e.target as Element).closest('button')
    if(!button)return
    const selected=el('plot')?.querySelector('.round-item[aria-pressed=true]')
    const box=selected?.getBoundingClientRect()
    const bounds=selected?.closest('.column')?.getBoundingClientRect()
    const visible=box&&bounds&&box.top>=bounds.top&&box.bottom<=bounds.bottom+1
    const key=button.dataset.tab??active
    if(expanded&&key===active){expanded=false;render()}
    else openDock(key)
    if(visible)selected?.scrollIntoView({block:'nearest'})
  }
}

function openDock(tab:string){
  if(!Object.hasOwn(tabs,tab))return
  active=tab as Tab
  expanded=true
  if(state)render()
}

export function updateDock(s:State,d?:Detail,i?:number){
  const root=el('dock')
  if(!root)return
  if(!root.querySelector('.dock-bar'))setup(root)
  state=s;record=d;index=i??(d?Math.max(0,traceCount(d)-1):0)
  render()
}

async function connect(){
  if(connecting||terminal)return
  connecting=true
  const pane=el('dock-term')
  pane.textContent='正在加载终端…'
  try{
    const {dockTerminal}=await import('../terminal')
    if(expanded&&active==='terminal')terminal=dockTerminal(pane)
  }catch{pane.textContent='终端加载失败，重新打开可重试。'}
  finally{connecting=false}
}

function render(){
  const root=el('dock')
  root.classList.toggle('expanded',expanded)
  root.querySelector<HTMLElement>('.dock-content')!.hidden=!expanded
  for(const button of root.querySelectorAll<HTMLButtonElement>('.dock-bar [data-tab]'))
    button.setAttribute('aria-expanded',String(expanded&&button.dataset.tab===active))
  const toggle=el('dock-toggle')
  toggle.title=expanded?'收起面板':'展开面板'
  toggle.setAttribute('aria-label',toggle.title)
  el('dock-context').textContent=expanded&&active==='terminal'?'Windows 本机 · PowerShell':
    record?record.summary.name+' · '+time(record.summary.started)+(active==='interaction'?' · 整段行动':' · 思考 '+(index+1)):
    state.running.length>1?state.running.length+' 段思维运行中':state.active?state.active.name+' · 运行中':''
  const showTerminal=expanded&&active==='terminal'
  el('dock-term').hidden=!showTerminal
  terminal?.enable(showTerminal)
  if(showTerminal)void connect()
  const pane=el('dock-info')
  pane.hidden=active==='terminal'
  if(!expanded||showTerminal)return
  const key=active+'/'+(record?.summary.id??'')+'/'+(active==='interaction'?'':index)
  const html=content(record)
  if(lastKey===key&&lastHtml===html)return
  if(lastKey){
    positions.delete(lastKey)
    positions.set(lastKey,{top:pane.scrollTop,opened:[...pane.querySelectorAll('details')].map(x=>x.open)})
    if(positions.size>32)positions.delete(positions.keys().next().value!)
  }
  const previous=positions.get(key)
  pane.innerHTML=html
  pane.querySelectorAll('details').forEach((x,i)=>x.open=previous?.opened[i]??x.open)
  pane.scrollTop=previous?.top??0
  lastKey=key;lastHtml=html
}

let lastKey='',lastHtml=''
const positions=new Map<string,{top:number,opened:boolean[]}>()
const clock=new Intl.DateTimeFormat('zh-CN',{hour12:false,hour:'2-digit',minute:'2-digit',second:'2-digit',fractionalSecondDigits:3})
function eventRows(rows:EventRow[]){
  return rows.map(({at,event},i)=>{
    const delta=at-rows[0].at
    const stamp=Number.isFinite(at)?clock.format(at):'—'
    const offset=Number.isFinite(delta)?(delta>=0?'+':'')+delta+' ms':'—'
    const tool=['tool_begin','tool_end','approval'].includes(String(event?.[0]))?' · '+esc(event[2]):''
    return `<details><summary><span>${String(i+1).padStart(2,'0')}</span><time>${stamp}</time><span>${offset}</span>${esc(event?.[0])}${tool}</summary>${json(event)}</details>`
  }).join('')||help('本轮还没有事件。')
}
function content(d?:Detail){
  if(active==='interaction'){
    if(!d)return btn('inbox','查看全部交互','plain','chat')+(state.active?btn('live','进入当前行动','under','pulse'):'')
    const live=state.running.find(l=>l.id===d.summary.id)
    return messages(d,!!d.pause||!!live&&!live.stopping&&!live.closed)||help('这次行动没有交互记录。')
  }
  if(!d)return (state.active?btn('live','进入当前行动','plain','pulse'):'')+btn('overview','打开总览','under','clock')+help('选中具体记录后，面板会跟随所选轮次。')
  const rows=(d.events[index]??[]) as EventRow[]
  if(active==='events')return eventRows(rows)
  if(active==='receipt')return d.receipts[index]?json(d.receipts[index]):help('本轮尚无完整回执。')
  const encoded=rows.filter(r=>r.event?.[0]==='wire'&&r.event[3])
  const req=d.requests[index]
  return (encoded.length?encoded.map((r,i)=>`<details ${i===encoded.length-1?'open':''}><summary>Core 编码后 · 第 ${i+1} 份</summary>${json(r.event[3])}</details>`).join(''):help('本轮没有捕获到编码后的请求。'))+
    (req?`<details ${encoded.length?'':'open'}><summary>调用 Core 前</summary>${json(req)}</details>`:'')
}
