import type {OpeningPreview,OpeningRequest,OpeningSeat,Performance} from '../../server/theater/contract.ts'
import {parts,textOf,type Material} from '../agent/trace'
import {describe,inspectItem} from '../agent/inspect'
import {request} from '../client'
import {esc,n,notify,opt,problem} from '../ui'
import {icon,type Icon} from '../marks'
import {boxLink} from './sandbox'
import './opening.css'

const views={parts:'拼装顺序',tools:'工具与参数',json:'完整 JSON'}
type Mode=keyof typeof views
const number=(i:number)=>String(i+1).padStart(2,'0')
const label=(s:OpeningSeat)=>s.address===s.name||s.address.startsWith(s.name+'·')?s.address:s.name+' · '+s.address
const source=(r:OpeningRequest)=>JSON.stringify(r,null,2)
const button=(id:string,title:string,symbol?:Icon)=>`<button type="button" data-op="${id}" class="quiet">${symbol?icon(symbol,15):''}${title}</button>`
const hint=(text:string)=>'<p class="op-hint">'+esc(text)+'</p>'

function material(item:OpeningRequest['input'][number],scene:boolean){
  if(item.type==='message'&&item.content?.every(c=>c.text==='')&&!textOf([item]))
    return hint((item.role??'message')+' · 空文本')
  const raw=inspectItem(item)
  const text=scene&&item.type==='message'&&item.content?.length===1&&item.content[0].text
  if(!text)return raw
  try{
    const data=JSON.parse(text)
    if(!data||typeof data!=='object'||Array.isArray(data))return raw
    const fields=Object.entries(data).map(([key,value])=>
      '<dt data-field="'+esc(key)+'">'+esc(key)+'</dt><dd>'+esc(typeof value==='string'&&value?value:JSON.stringify(value,null,2))+'</dd>').join('')
    return hint((item.role??item.type)+' · 按字段阅读')+'<dl>'+fields+'</dl><details class="raw"><summary>原文</summary>'+raw+'</details>'
  }catch{return raw}
}

function ordered(page:HTMLElement,r:OpeningRequest){
  const labels:string[]=[]
  const body=parts(r,true).map((p,i)=>{
    const [title]=describe(p)
    labels.push(opt(String(i),number(i)+'　'+title))
    const at=p.position==='base'?'base':p.position==='input'?'input':p.items.length?'input['+p.position+']':'0 项'
    const body=p.base!==undefined?(p.base?hint('编码前的系统原文。Core 可将它编码为开头的 developer 消息，实际格式见行动记录。')+'<pre><span>'+esc(p.base)+'</span></pre>':hint('系统原文为空')):
      hint(p.key+' · '+p.source)+p.items.map(item=>material(item,p.key.startsWith('stage/'))).join('')
    return `<details class="op-part ${p.kind}"${p.kind==='tool'?'':' open'}>
      <summary><span>${number(i)}</span><b>${esc(title)}</b><code>${esc(at)}</code>${icon('down',14)}</summary>
      <div class="op-text">${body}</div></details>`
  }).join('')
  const stats=[n(r.input.length)+' 项输入',r.tools?n(r.tools.visible.length)+' 项工具已加载':'',
    r.context_window!=null?'上下文窗口 '+n(r.context_window):'',r.timeout_seconds!=null?'超时 '+n(r.timeout_seconds)+' 秒':'']
  page.innerHTML='<div class="op-stats"><select aria-label="定位材料"><option value="">定位材料</option>'+labels.join('')+
    '</select><span>'+stats.filter(Boolean).join('　·　')+'</span></div>'+body
  const select=page.querySelector('select')!,items=page.querySelectorAll<HTMLDetailsElement>('.op-part')
  select.onchange=()=>{
    if(!select.value)return
    const part=items[Number(select.value)]
    part.open=true
    reveal(part)
    select.value=''
  }
}

function reveal(part:HTMLDetailsElement){
  const page=part.parentElement!,stats=page.querySelector<HTMLElement>('.op-stats')!
  part.open=true
  page.style.paddingBottom='3.2em'
  const target=page.scrollTop+part.getBoundingClientRect().top-stats.getBoundingClientRect().bottom
  if(target+page.clientHeight>page.scrollHeight){
    const padding=parseFloat(getComputedStyle(page).paddingBottom)
    page.style.paddingBottom=(padding+Math.ceil(target+page.clientHeight-page.scrollHeight))+'px'
  }
  page.scrollTop=target
}

// Stage material keys contain generated IDs. Match by source and occurrence, compare actual content.
function align(bar:HTMLElement,panes:HTMLElement[],requests:OpeningRequest[]){
  const [left,right]=requests.map(r=>parts(r,true))
  const [a,b]=panes.map(node=>[...node.querySelectorAll<HTMLDetailsElement>('.op-part')])
  const other=right.map((p,i)=>({p,i}))
  const pairs:({l?:number,r?:number,title:string,state:string})[]=[]
  const same=(p:Material,q:Material)=>p.kind===q.kind&&p.source===q.source
  function mark(i:number|undefined,j:number|undefined,state:string){
    const p=i===undefined?right[j!]:left[i]
    pairs.push({l:i,r:j,title:describe(p)[0],state})
    for(const part of [i===undefined?null:a[i],j===undefined?null:b[j]])if(part){
      part.dataset.compare=state
      const tag=document.createElement('em')
      tag.textContent=state
      part.querySelector('code')!.before(tag)
    }
  }
  left.forEach((p,i)=>{
    const k=other.findIndex(({p:q})=>same(p,q))
    if(k<0)return mark(i,undefined,'仅左侧')
    const [{p:q,i:j}]=other.splice(k,1)
    const changed=p.base!==q.base||JSON.stringify(p.items)!==JSON.stringify(q.items)
    mark(i,j,changed?'内容不同':i!==j||p.position!==q.position?'顺序不同':'相同')
    if(changed&&p.key.startsWith('stage/')){
      const fields=(node:HTMLElement)=>new Map([...node.querySelectorAll<HTMLElement>('dt[data-field]')].map(dt=>[dt.dataset.field,dt]))
      const x=fields(a[i]),y=fields(b[j])
      for(const key of new Set([...x.keys(),...y.keys()])){
        const lhs=x.get(key),rhs=y.get(key)
        if(lhs?.nextElementSibling?.textContent!==rhs?.nextElementSibling?.textContent){
          lhs?.classList.add('distinct');rhs?.classList.add('distinct')
        }
      }
    }
  })
  for(const {i} of other)mark(undefined,i,'仅右侧')
  const count=pairs.filter(t=>t.state!=='相同').length
  bar.innerHTML='<select aria-label="两侧同时定位">'+opt('','对齐两侧 · '+count+' 组差异')+
    pairs.map((t,i)=>opt(String(i),t.title+' · '+t.state)).join('')+'</select>'+
    (count?button('difference','下一处差异','chevron'):'')
  const jump=bar.querySelector('select')!
  function focus(i:number){
    const {l,r}=pairs[i]
    jump.value=String(i)
    if(l!==undefined)reveal(a[l])
    if(r!==undefined)reveal(b[r])
    if(l===undefined||r===undefined)notify(l===undefined?'仅右侧含这组材料':'仅左侧含这组材料')
  }
  jump.onchange=()=>{if(jump.value)focus(Number(jump.value))}
  const next=bar.querySelector('button')
  if(next)next.onclick=()=>{
    const i=pairs.findIndex((t,j)=>t.state!=='相同'&&j>=jump.selectedIndex)
    focus(i===-1?pairs.findIndex(t=>t.state!=='相同'):i)
  }
}

function declarations(r:OpeningRequest){
  const items=r.input.flatMap((item,i)=>item.type==='additional_tools'?
    [`<section class="op-decl">${hint('input['+i+'] · '+(item.role??item.type))}${inspectItem(item)}</section>`]:[])
  const {visible=[],registered=[],access={}}=r.tools??{}
  const group=(name:string,names:string[])=>names.length?`<div class="op-list"><b>${name} · ${names.length}</b>
    <div>${names.map(key=>'<code>'+esc(key)+'</code>').join('')}</div></div>`:''
  return group('已加载',visible)+group('按需加载',registered.filter(k=>access[k]==='deferred'&&!visible.includes(k)))+
    group('已关闭',registered.filter(k=>access[k]==='off'&&!visible.includes(k)))+
    (items.length?hint('以下为输入中的实际工具声明，展开查看说明与参数。')+items.join(''):hint('这份输入中没有工具声明。'))
}

function pane(seats:OpeningSeat[],index:number){
  const seat=seats[index],r=seat.request
  const node=document.createElement('section')
  node.className='op-pane'
  node.dataset.seat=seat.actor
  const origin=seat.parent?'延续 · 第 '+seat.parent.round+' 次思考之后':'无历史前缀'
  node.innerHTML=`<header><div class="row">
    <select aria-label="切换入场分支"${seats.length===1?' disabled':''}>${seats.map((s,i)=>opt(String(i),number(i)+'　'+label(s),i===index)).join('')}</select>
    ${r?button('copy','复制 JSON','paper'):''}</div>
    ${r?`<div class="op-meta"><strong>${esc(r.model)}</strong><span>思考强度 ${esc(r.effort)}</span>
      <span>${esc(r.thought)}</span><span title="${esc(seat.parent?.id)}">${esc(origin)}</span></div>`:''}</header>`
  if(!r)node.insertAdjacentHTML('beforeend','<p class="error">'+esc(seat.error)+'</p>')
  return node
}

function present(root:HTMLElement,data:OpeningPreview,show:Performance){
  const {seats}=data
  if(!seats.length)throw Error('这场还没有入场分支。')
  const nodes=seats.map((_,i)=>pane(seats,i))
  const slots=[0,1]
  let pair=seats.length>1,mode:Mode='parts'
  root.innerHTML=`<div class="op-bar">
    <div class="op-views">${Object.entries(views).map(([id,title])=>button(id,title)).join('')}</div>
    <span class="grow"></span><div class="op-align" hidden></div>${pair?button('pair','并排对照','split'):''}
    ${button('refresh','重新拼装','cycle')}${button('focus','聚焦','full')}
    </div><div class="op-grid"></div>
    <footer>${show.sandbox?boxLink(show.sandbox)+' · /workspace':'本机 · Windows'}<span class="grow"></span>
    ${show.script.dialogue?'第二位为预览，尚不含第一位的实际发言。　':''}${new Date(data.at).toLocaleTimeString('zh-CN',{hour12:false})}　仅预览 Core 发送前的拼装，未调用模型。实际请求以开幕后记录为准。</footer>`
  const grid=root.querySelector<HTMLElement>('.op-grid')!
  function draw(){
    for(const b of root.querySelectorAll<HTMLButtonElement>('.op-views button,[data-op=pair]'))
      b.setAttribute('aria-pressed',String(b.dataset.op==='pair'?pair:b.dataset.op===mode))
    const shown=slots.slice(0,pair?2:1)
    grid.classList.toggle('paired',pair)
    for(const node of Array.from(grid.children))if(!shown.some(i=>node===nodes[i]))node.remove()
    shown.forEach((i,column)=>{
      const node=nodes[i],r=seats[i].request
      if(grid.children[column]!==node)grid.insertBefore(node,grid.children[column]??null)
      if(!r)return
      for(const page of node.querySelectorAll<HTMLElement>('[data-page]'))page.hidden=page.dataset.page!==mode
      if(node.querySelector('[data-page="'+mode+'"]'))return
      const page=document.createElement('article')
      page.dataset.page=mode
      page.tabIndex=0
      if(mode==='json'){
        page.innerHTML=hint('首请求拼装结果。当前场内事件使用临时编号，正式请求时间和新线程编号在开幕后生成。')
        const pre=document.createElement('pre');pre.textContent=source(r);page.append(pre)
      }
      else if(mode==='tools')page.innerHTML=declarations(r)
      else ordered(page,r)
      node.append(page)
    })
    const compare=root.querySelector<HTMLElement>('.op-align')!
    const requests=shown.map(i=>seats[i].request).filter((r):r is OpeningRequest=>!!r)
    compare.hidden=mode!=='parts'||requests.length!==2
    for(const node of nodes){
      node.querySelectorAll('.op-part>summary em').forEach(el=>el.remove())
      node.querySelectorAll('.op-part[data-compare]').forEach(el=>el.removeAttribute('data-compare'))
      node.querySelectorAll('dt.distinct').forEach(el=>el.classList.remove('distinct'))
    }
    if(!compare.hidden)align(compare,shown.map(i=>nodes[i]),requests)
  }
  nodes.forEach((node,i)=>{
    const select=node.querySelector('select')!
    select.onchange=()=>{
      const to=Number(select.value),column=slots.indexOf(i)
      select.value=String(i)
      if(slots[1-column]===to)slots[1-column]=i
      slots[column]=to
      draw()
    }
    const copy=node.querySelector<HTMLButtonElement>('[data-op=copy]')
    if(copy)copy.onclick=async()=>{
      try{await navigator.clipboard.writeText(source(seats[i].request!));notify('已复制 '+label(seats[i])+' 的完整请求 JSON')}
      catch{notify('剪贴板不可用，可在完整 JSON 中手动复制')}
    }
  })
  const bar=root.querySelector<HTMLElement>('.op-bar')!
  bar.onclick=e=>{
    const op=(e.target as Element).closest<HTMLButtonElement>('button')?.dataset.op
    if(op==='pair')pair=!pair
    else if(op&&Object.hasOwn(views,op))mode=op as Mode
    else if(op==='focus'){
      const action=document.fullscreenElement?document.exitFullscreen():root.requestFullscreen()
      void action.catch(e=>notify(problem(e)))
      return
    }else return
    draw()
  }
  const focusLabel=()=>{
    const full=document.fullscreenElement===root
    const focus=bar.querySelector('[data-op=focus]')
    if(!focus)return
    focus.innerHTML=icon(full?'shrink':'full',15)+(full?'退出聚焦':'聚焦')
  }
  root.onfullscreenchange=focusLabel
  focusLabel()
  draw()
}

// One mount per show and event count. Replies to discarded mounts cannot update the next preview.
export function opening(panel:HTMLElement,show:Performance){
  const root=document.createElement('div')
  root.id='opening'
  root.dataset.events=String(show.events.length)
  panel.replaceChildren(root)
  async function load(){
    root.innerHTML='<div class="empty" role="status">正在拼装各席的开幕请求…</div>'
    try{
      const data=await request<OpeningPreview>('theater?id='+encodeURIComponent(show.id)+'&preview=opening')
      if(!root.isConnected)return
      if(data.id!==show.id)throw Error('预览对应的场次已变化，请重新读取。')
      present(root,data,show)
    }catch(e){
      if(!root.isConnected)return
      root.innerHTML='<div class="empty"><p class="error">'+esc(problem(e))+'</p>'+button('refresh','重新拼装','cycle')+'</div>'
    }
    root.querySelector<HTMLButtonElement>('[data-op=refresh]')!.onclick=()=>void load()
  }
  void load()
}
