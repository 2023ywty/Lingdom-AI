import '../style.css'
import './style.css'
import {part,structure,connect,type Branch} from '../client'
import {pairing,actions} from '../session'
import {el,esc,problem,notify} from '../ui'
import {icon,type Icon} from '../marks'
import {prepare,base,title,origin,images,concept,parent,modes,type Model} from './model'
import {tool,graph,tree,flow,neighbours} from './views'
import {article} from './reader'
import {overview} from './overview'
import {choices,valueOf,finder} from './navigate'
import {createEvidence,type Trace} from './evidence'

const who=el<HTMLSelectElement>('who'),panes=el('panes'),board=el('board'),viewport=el('viewport'),pages=el('pages')
const url=new URL(location.href)
const labels={overview:'灵的全貌',...modes,evidence:'行动实录'}
type View=keyof typeof labels
const views=Object.keys(labels) as View[]
const marks:Record<View,Icon>={overview:'lotus',nodes:'nodes',tree:'tree',pulse:'pulse',evidence:'clock'}
const evidence=createEvidence(el('evidence')),find=finder(select)
const initial=url.searchParams.get('view') as View
let m:Model,view:View=views.includes(initial)?initial:'overview',root=origin,selected=origin,version=0
let branch:Branch|undefined,source='',mind='思维/启蒙',options:Awaited<ReturnType<typeof structure>>
let open=false,split=false,left='',right='',ratio=.43,zoom=1,x=0,y=0
const tabs:string[]=[],closed=new Set<string>(),raw=new Set<string>()
const offsets=new Map<string,number>(),texts=new Map<string,string>()
const expanded=new Map<string,boolean[]>()
function tabName(path:string){
  if(path.startsWith('@'))return title(path)+' · 说明'
  const folder=parent(path),run=m.records.get(folder)
  if(run)return '第 '+run.order+' 条 / '+base(path)
  if(path.startsWith('思维/')&&/\/(?:心中|脑海)\.json$/.test(path))return base(folder).slice(-8)+' / '+base(path)
  if(folder.startsWith('经历/'))return base(folder).slice(-8)+' / '+base(path)
  return m.alias(path)||base(path)
}
const scrollKey=(p:string)=>p+(raw.has(p)?'|source':'')
const zoomable=()=>view==='nodes'||view==='pulse'
const scrolls:Partial<Record<View,number>>={}
function savePosition(){if(view==='tree'||view==='overview')scrolls[view]=viewport.scrollTop}

function layout(){
  const min=Math.min(380,innerWidth*.39)
  const px=Math.max(min,Math.min(innerWidth-(split?656:384),innerWidth*ratio))
  panes.style.setProperty('--left',px+'px')
  el('grip').setAttribute('aria-valuenow',String(Math.round(px/innerWidth*100)))
}
function position(){
  board.style.transform=zoomable()?'translate('+x+'px,'+y+'px) scale('+zoom+')':''
  if(el('scale'))el('scale').textContent=Math.round(zoom*100)+'%'
}
function fit(){x=0;y=0;zoom=1;position()}
function draw(refresh=false,trace?:Trace){
  if(!m)return
  el('visual').dataset.view=view
  const w=viewport.clientWidth,h=viewport.clientHeight
  el('views').innerHTML=views.map(v=>'<button data-view="'+v+'" aria-pressed="'+(v===view)+'">'+icon(marks[v],17)+labels[v]+'</button>').join('')
  el('evidence').hidden=view!=='evidence'
  if(view==='evidence'){
    evidence.show(m.name,refresh,branch,trace)
    mark()
    return
  }
  const reset=view==='nodes'&&root!==origin?'<button data-center="'+origin+'">'+icon('back',15)+'返回原点</button>':
    view==='pulse'?'<button data-view="evidence">行动实录'+icon('open',16)+'</button>':
    view==='overview'?'<button data-open="'+images+'">'+icon('book',15)+'初始意象</button>':''
  const counts=m.items.filter(i=>i.dir).length+' 个目录 · '+m.items.filter(i=>!i.virtual&&!i.dir).length+' 份文件'
  const sub=view==='nodes'?m.label(root)+' · '+neighbours(m,root).length+' 个相邻索引':view==='tree'?counts:view==='overview'?Object.keys(m.terms).length+' 个意象':'一次行动中的请求与交接'
  el('info').innerHTML='<div title="'+esc(source)+'"><b>'+esc(view==='overview'&&!branch?source:m.name==='默认'?'默认灵':m.name)+'</b><span>'+esc((branch?source+'　·　':'')+sub)+'</span></div>'+reset
  el('controls').innerHTML=view==='overview'?'':zoomable()?tool('out','缩小','minus')+'<button id="scale" data-cmd="fit" title="还原比例"></button>'+tool('in','放大','add')+tool('fit','适应画布','aperture'):
    tool('expand','全部展开','add',true)+tool('fold','全部折叠','minus',true)
  board.className=w<780?'narrow':''
  if(view==='tree'||view==='overview'){
    board.style.cssText=''
    board.innerHTML=view==='tree'?tree(m,closed):overview(m,mind)
    viewport.scrollTop=scrolls[view]??0
  }else{
    const plot=view==='nodes'?graph(m,root,w,h):flow(m,w,h)
    board.style.cssText='width:'+plot.w+'px;height:'+plot.h+'px;left:'+((w-plot.w)/2)+'px;top:'+((h-plot.h)/2)+'px'
    board.innerHTML=plot.html
    viewport.scrollTop=0
    if(zoom===1&&x===0&&y===0)zoom=Math.min(1,w/plot.w,h/plot.h)
  }
  position()
  mark()
}
function mark(){
  const id=view==='pulse'||view==='overview'?'@'+concept(selected):selected.startsWith('@')?m.related(title(selected))[0]?.path:selected
  board.querySelectorAll<HTMLElement>('[data-open],[data-edge]').forEach(b=>b.classList.toggle('chosen',(view!=='overview'||open)&&((b.dataset.open??b.dataset.edge)===id||view==='overview'&&b.dataset.open===selected)))
  const guide={overview:'点意象看技术说明　点文件或目录图标看原件',tree:'展开目录　点击文件阅读　虚线 · 待生成',nodes:'实线 · 向外引用　虚线 · 引用此处　拖动或滚轮缩放',pulse:'实线 · 常规路径　虚线 · 条件满足时　点击节点阅读',evidence:'实录按来源独立选择　右栏说明对应当前版本'}
  const crumb=open?(selected.startsWith('@')?'技术说明 / '+title(selected):selected.replaceAll('/',' / ')):labels[view]
  el('bar').innerHTML='<span>'+icon('eye',15)+'只读</span><span class="crumb">'+esc((view!=='evidence'||open?source+'　/　':'')+crumb)+'</span><span>'+guide[view]+'</span>'
  el('commands').innerHTML=tool('find','查找意象与文件 (Ctrl K)','search')+tool('refresh','重新读取','cycle')+
    tool('reader',open?'收起正文':'打开正文','book',true)+tool('full',document.fullscreenElement?'退出全屏':'全屏',document.fullscreenElement?'shrink':'full')
}
function switchView(v:View,trace?:Trace){
  savePosition()
  view=v
  url.searchParams.set('view',view);history.replaceState(null,'',url)
  if(v==='tree')for(let p=parent(selected);p;p=parent(p))closed.delete(p)
  fit();draw(false,trace)
  if(v==='tree')board.querySelector('.chosen')?.scrollIntoView({block:'nearest'})
}
function remember(){
  for(const node of pages.querySelectorAll<HTMLElement>('article')){
    offsets.set(node.dataset.key!,node.scrollTop)
    expanded.set(node.dataset.key!,Array.from(node.querySelectorAll('details'),d=>d.open))
  }
}
async function page(p:string,slot:string){
  const row=m.byPath.get(p),body=document.createElement('article')
  body.dataset.key=scrollKey(p)
  body.tabIndex=0
  const panel=el(slot)
  const file=row&&!row.virtual&&!row.dir
  const trace=fromArchive(p),label=(m.name==='默认'?'默认灵':m.name)+' / '+(p.startsWith('@')?'技术说明 / '+title(p):p)
  panel.innerHTML='<div class="path"><span title="'+esc(source+' / '+label)+'">'+esc(label)+'</span>'+
    (trace?'<button data-record="'+esc(p)+'" title="在实录里定位这一轮">对应实录</button>':'')+
    (file?'<button data-source="'+esc(p)+'">'+(raw.has(p)?'阅读':'原文')+'</button>':'')+'</div>'
  panel.append(body)
  const render=()=>{
    const text=texts.get(p)
    body.innerHTML=raw.has(p)&&text!==undefined?'<pre>'+esc(text)+'</pre>':article(m,p,text,mind)
    const state=expanded.get(scrollKey(p))
    if(state)body.querySelectorAll('details').forEach((d,i)=>d.open=!!state[i])
    body.scrollTop=offsets.get(scrollKey(p))??0
  }
  render()
  if(file&&!texts.has(p)){
    try{
      const text=await part(m.name,p,branch)
      if(!body.isConnected)return
      texts.set(p,text)
      render()
    }catch(e){body.textContent=problem(e)}
  }
}
function show(){
  if(!left)open=false
  if(!right||left===right)split=false
  panes.classList.toggle('reading-open',open)
  panes.classList.toggle('two',split)
  layout()
  if(open){
    el('shelf').innerHTML='<nav>'+tabs.map(p=>'<div class="tab '+(p===selected?'active':split&&p===left?'pinned':'')+'"><button data-open="'+esc(p)+'" title="'+esc(p)+'">'+esc(tabName(p))+'</button><button data-close="'+esc(p)+'" aria-label="关闭 '+esc(tabName(p))+'">'+icon('close',13)+'</button></div>').join('')+'</nav>'+
      '<button data-cmd="split" title="'+(split?'合为一栏':'并排阅读')+'" aria-pressed="'+split+'" '+(tabs.length<2?'disabled':'')+'>'+icon('split',16)+(split?'单栏':'并排')+'</button>'
    sortable(el('shelf').querySelector('nav')!)
    el('shelf').querySelector('.active')?.scrollIntoView({inline:'nearest',block:'nearest'})
    pages.innerHTML='<section id="firstPage"></section>'+(split?'<section id="secondPage"></section>':'')
    void page(left,'firstPage')
    if(split)void page(right,'secondPage')
  }
  else {pages.replaceChildren();el('shelf').replaceChildren()}
  mark()
}
function sortable(nav:HTMLElement){
  const nodes=Array.from(nav.querySelectorAll<HTMLElement>('.tab'))
  let moving:HTMLElement|undefined
  const clear=()=>nodes.forEach(n=>n.classList.remove('before','after'))
  for(const node of nodes){
    const handle=node.querySelector<HTMLButtonElement>('[data-open]')!
    handle.draggable=true
    handle.ondragstart=e=>{
      moving=node
      e.dataTransfer!.effectAllowed='move'
      node.classList.add('moving')
    }
    handle.ondragend=()=>{clear();node.classList.remove('moving');moving=undefined}
  }
  nav.ondragover=e=>{
    if(!moving)return
    e.preventDefault()
    e.dataTransfer!.dropEffect='move'
    const box=nav.getBoundingClientRect()
    if(e.clientX<box.left+24)nav.scrollLeft-=14
    else if(e.clientX>box.right-24)nav.scrollLeft+=14
    clear()
    const target=(e.target as Element).closest<HTMLElement>('.tab')
    if(!target||target===moving)return
    const rect=target.getBoundingClientRect()
    target.classList.add(e.clientX<rect.left+rect.width/2?'before':'after')
  }
  nav.ondragleave=e=>{if(!nav.contains(e.relatedTarget as Node|null))clear()}
  nav.ondrop=e=>{
    if(!moving)return
    e.preventDefault()
    const target=nav.querySelector('.before,.after')
    if(!target)return
    nav.insertBefore(moving,target.classList.contains('before')?target:target.nextSibling)
    tabs.splice(0,tabs.length,...Array.from(nav.querySelectorAll<HTMLElement>('[data-open]'),b=>b.dataset.open!))
    clear()
  }
}
function select(p:string){
  if(!p.startsWith('@')&&!m.byPath.has(p))return
  remember()
  const current=p.split('/').slice(0,2).join('/')
  if(current!==mind&&m.thoughts.some(t=>t.path===current)){
    mind=current
    if(view==='overview'){savePosition();draw()}
  }
  if(!tabs.includes(p))tabs.push(p)
  if(split){if(p!==left)right=p}else left=p
  selected=p;open=true
  show()
}
function close(p:string){
  remember()
  tabs.splice(tabs.indexOf(p),1)
  if(split&&(p===left||p===right)){
    left=p===left?right:left;right='';selected=left;split=false
  }else if(left===p)left=selected=tabs.at(-1)??''
  if(!left)selected=origin
  show()
}
function changeZoom(f:number,dx=0,dy=0){
  const next=Math.min(2.6,Math.max(.32,zoom*f))
  x=dx+(x-dx)*next/zoom;y=dy+(y-dy)*next/zoom;zoom=next;position()
}
async function command(cmd:string){
  switch(cmd){
    case 'full':if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen();break
    case 'find':find(m);break
    case 'refresh':await load(m.name,branch,true);break
    case 'reader':if(open){remember();open=false;show()}else select(selected);break
    case 'split':{
      remember()
      split=!split
      if(split){right=left;left=tabs.findLast(t=>t!==right)!}
      else {left=selected;right=''}
      show();break
    }
    case 'fold':case 'expand':
      closed.clear();if(cmd==='fold')for(const i of m.items)if(i.dir)closed.add(i.path)
      scrolls.tree=0;draw();break
    case 'fit':fit();draw();break
    case 'in':changeZoom(1.17);break
    case 'out':changeZoom(1/1.17);break
  }
}
function fromArchive(path:string){
  const found=/^经历\/([a-f0-9-]{36})\/(请求|回执|事件)-(\d+)\.(?:json|jsonl)$/.exec(path)
  return found?{id:found[1],round:Number(found[3])-1}:undefined
}
el('atlas').onclick=e=>{
  if(!m)return
  const node=(e.target as Element).closest('button')
  if(!node)return
  const d=node.dataset
  if(d.spirit&&d.thought)void observe(d.spirit,d.stage&&d.actor?{show:d.stage,actor:d.actor}:undefined,d.thought,d.archive)
  if(d.record)switchView('evidence',fromArchive(d.record))
  if(d.trace)switchView('evidence',{id:d.trace,round:0})
  if(d.view)switchView(d.view as View)
  if(d.cmd)void command(d.cmd).catch(e=>notify(problem(e)))
  if(d.open)select(d.open)
  if(d.term)select('@'+d.term)
  if(d.close)close(d.close)
  if(d.source){remember();if(raw.has(d.source))raw.delete(d.source);else raw.add(d.source);show()}
  if(d.fold){savePosition();if(closed.has(d.fold))closed.delete(d.fold);else closed.add(d.fold);draw()}
  if(d.center){root=d.center;switchView('nodes')}
}
viewport.onwheel=e=>{
  if(!zoomable())return
  e.preventDefault()
  const r=viewport.getBoundingClientRect()
  changeZoom(e.deltaY<0?1.1:1/1.1,e.clientX-r.left-r.width/2,e.clientY-r.top-r.height/2)
}
viewport.onpointerdown=e=>{
  if(!zoomable()||e.button!==0||(e.target as Element).closest('button'))return
  const a=e.clientX-x,b=e.clientY-y
  viewport.setPointerCapture(e.pointerId)
  viewport.onpointermove=p=>{x=p.clientX-a;y=p.clientY-b;position()}
}
viewport.onlostpointercapture=()=>{viewport.onpointermove=null}
const grip=el('grip')
grip.onpointerdown=e=>{
  grip.setPointerCapture(e.pointerId)
  grip.onpointermove=p=>{ratio=p.clientX/innerWidth;layout()}
}
grip.onlostpointercapture=()=>{grip.onpointermove=null}
grip.onkeydown=e=>{
  if(['ArrowLeft','ArrowRight'].includes(e.key)){ratio=(grip.offsetLeft+(e.key==='ArrowLeft'?-24:24))/innerWidth;layout()}
}
document.addEventListener('fullscreenchange',()=>{if(m)mark()})
new ResizeObserver(()=>{if(m){savePosition();fit();draw()}}).observe(viewport)
window.onresize=layout
async function load(id:string,b?:Branch,refresh=false,trace?:Trace){
  const request=++version
  const result=await Promise.all([structure(id,b),part(id,images,b)]).catch(e=>{
    if(request===version)throw e
  })
  if(request!==version||!result)return
  const [data,table]=result
  remember()
  options=data;branch=b
  m=prepare(data,table,!!b,!!b&&data.branches.find(s=>s.id===b.show)?.office)
  texts.clear();texts.set(images,table)
  if(!refresh||!m.byPath.has(mind))mind=m.byPath.has('思维/启蒙')?'思维/启蒙':m.thoughts[0]?.path??''
  if(!refresh){
    root=origin;tabs.length=0;open=split=false;left=right='';selected=origin
    closed.clear();raw.clear();expanded.clear();offsets.clear();scrolls.tree=scrolls.overview=0;fit()
    for(const i of m.items)if(i.dir&&(/^经历\//.test(i.path)||/^思维\/[a-f0-9-]{36}$/.test(i.path)||i.path.endsWith('/思考')&&m.children(i.path).length>5))closed.add(i.path)
  }else{
    for(const p of [...tabs])if(!p.startsWith('@')&&!m.byPath.has(p))close(p)
    if(!m.byPath.has(root))root=origin
  }
  const menu=choices(data,b)
  who.innerHTML=menu.html;source=menu.label;who.title=source
  url.searchParams.set('spirit',id)
  if(b){url.searchParams.set('show',b.show);url.searchParams.set('actor',b.actor)}
  else{url.searchParams.delete('show');url.searchParams.delete('actor')}
  history.replaceState(null,'',url)
  document.title=who.selectedOptions[0].text+' · 灵的结构'
  draw(refresh,trace);show()
  return true
}
async function observe(name:string,b?:Branch,thought?:string,archive?:string){
  try{
    const changed=valueOf(name,b)!==valueOf(m.name,branch)
    // Choosing the current subject again also cancels a pending switch.
    if(!changed)version++
    if(thought&&!archive)switchView('overview')
    if(changed&&!(await load(name,b,false,archive?fromArchive(archive):undefined)))return
    if(thought&&m.byPath.has('思维/'+thought)){
      mind='思维/'+thought
      if(view==='overview'){remember();draw();show()}
    }
    if(archive){
      if(m.byPath.has(archive))select(archive)
      else notify('这位灵的经历目录中未找到对应原件。')
    }
  }catch(e){who.value=valueOf(m.name,branch);notify(problem(e))}
}
who.onchange=()=>{
  const [show,actor]=who.value.split('/')
  const c=actor&&options.branches.find(s=>s.id===show)?.cast.find(c=>c.id===actor)
  void (c?observe(c.name,{show,actor}):observe(who.value))
}
board.onchange=e=>{
  const field=e.target as HTMLSelectElement
  if(field.id==='thought'){remember();mind=field.value;savePosition();draw();show();el('thought').focus({preventScroll:true})}
}
document.addEventListener('keydown',e=>{
  if(m&&(e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();find(m)}
})
actions(async()=>{})
async function start(){
  await connect()
  const id=url.searchParams.get('spirit')||'默认'
  const b=url.searchParams.has('show')||url.searchParams.has('actor')?{show:url.searchParams.get('show')??'',actor:url.searchParams.get('actor')??''}:undefined
  try{await load(id,b)}catch(e){
    if(id==='默认'&&!b)throw e
    await load('默认')
    notify('无法载入这个灵，已打开默认灵。'+problem(e))
  }
}
start().catch(pairing)
