import '../style.css'
import './style.css'
import {part,structure,connect} from '../client'
import {pairing,actions} from '../session'
import {el,esc,opt,problem,notify} from '../ui'
import {icon} from '../marks'
import {prepare,base,title,origin,images,concept,parent,modes,type Model,type View} from './model'
import {tool,graph,tree,flow,neighbours} from './views'
import {article} from './reader'

const who=el<HTMLSelectElement>('who'),panes=el('panes'),board=el('board'),viewport=el('viewport'),pages=el('pages')
const url=new URL(location.href)
const views=Object.keys(modes) as View[]
let m:Model,view:View='nodes',root=origin,selected=origin,version=0
let open=false,split=false,left='',right='',ratio=.43,zoom=1,x=0,y=0
const tabs:string[]=[],closed=new Set<string>(),raw=new Set<string>()
const offsets=new Map<string,number>(),texts=new Map<string,string>()
const expanded=new Map<string,boolean[]>()
const tabName=(path:string)=>path.startsWith('@')?title(path)+' · 运行':path.startsWith('思维/')&&/\/(?:心中|脑海)\.json$/.test(path)?base(parent(path))+' / '+base(path):base(path)
const scrollKey=(p:string)=>p+(raw.has(p)?'|source':'')
const zoomable=()=>view!=='tree'
let treeScroll=0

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
function draw(){
  if(!m)return
  const w=viewport.clientWidth,h=viewport.clientHeight
  el('visual').dataset.view=view
  el('views').innerHTML=views.map(v=>'<button data-view="'+v+'" aria-pressed="'+(v===view)+'">'+icon(v,17)+modes[v]+'</button>').join('')
  const reset=view==='nodes'&&root!==origin?'<button data-center="'+origin+'">'+icon('back',15)+'返回原点</button>':''
  const counts=m.items.filter(i=>i.dir).length+' 个目录 · '+m.items.filter(i=>!i.virtual&&!i.dir).length+' 份文件'
  const sub=view==='nodes'?m.label(root)+' · '+neighbours(m,root).length+' 个相邻索引':view==='tree'?counts:'从行动入口到印象交接'
  el('info').innerHTML='<div><b>'+esc(m.name==='默认'?'默认灵':m.name)+'</b><span>'+esc(sub)+'</span></div>'+reset
  el('controls').innerHTML=zoomable()?tool('out','缩小','minus')+'<button id="scale" data-cmd="fit" title="还原比例"></button>'+tool('in','放大','add')+tool('fit','适应画布','aperture'):
    tool('expand','全部展开','add',true)+tool('fold','全部折叠','minus',true)
  board.className=w<780?'narrow':''
  if(view==='tree'){
    board.style.cssText=''
    board.innerHTML=tree(m,closed)
    viewport.scrollTop=treeScroll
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
  const id=view==='pulse'?'@'+concept(selected):selected.startsWith('@')?m.related(title(selected))[0]?.path:selected
  board.querySelectorAll<HTMLElement>('[data-open],[data-edge]').forEach(b=>b.classList.toggle('chosen',(b.dataset.open??b.dataset.edge)===id))
  el('bar').innerHTML='<span>'+icon('eye',15)+'只读</span><span class="crumb">'+esc(selected.startsWith('@')?'运行结构 / '+title(selected):selected.replaceAll('/',' / '))+'</span><span>'+
    (view==='tree'?'虚线 · 运行时产生':view==='pulse'?'虚线框 · 尚未生成　虚线箭头 · 下一轮':'拖动画布　滚轮缩放　点击节点阅读')+'</span>'
  el('commands').innerHTML=tool('refresh','重新读取','cycle')+
    tool('reader',open?'收起正文':'打开正文','book',true)+tool('full',document.fullscreenElement?'退出全屏':'全屏',document.fullscreenElement?'shrink':'full')
}
function switchView(v:View){
  if(view==='tree')treeScroll=viewport.scrollTop
  view=v
  if(v==='tree')for(let p=parent(selected);p;p=parent(p))closed.delete(p)
  fit();draw()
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
  panel.innerHTML='<div class="path"><span title="'+esc(p)+'">'+esc(p.startsWith('@')?'技术说明 / '+title(p):p)+'</span>'+
    (file?'<button data-source="'+esc(p)+'">'+(raw.has(p)?'阅读':'原文')+'</button>':'')+'</div>'
  panel.append(body)
  const render=()=>{
    const text=texts.get(p)
    body.innerHTML=raw.has(p)&&text!==undefined?'<pre>'+esc(text)+'</pre>':article(m,p,text)
    const state=expanded.get(scrollKey(p))
    if(state)body.querySelectorAll('details').forEach((d,i)=>d.open=!!state[i])
    body.scrollTop=offsets.get(scrollKey(p))??0
  }
  render()
  if(file&&!texts.has(p)){
    try{
      const text=await part(m.name,p)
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
    case 'refresh':await load(m.name,true);break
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
      treeScroll=0;draw();break
    case 'fit':fit();draw();break
    case 'in':changeZoom(1.17);break
    case 'out':changeZoom(1/1.17);break
  }
}
el('atlas').onclick=e=>{
  if(!m)return
  const node=(e.target as Element).closest('button')
  if(!node)return
  const d=node.dataset
  if(d.view)switchView(d.view as View)
  if(d.cmd)void command(d.cmd).catch(e=>notify(problem(e)))
  if(d.open)select(d.open)
  if(d.term)select('@'+d.term)
  if(d.close)close(d.close)
  if(d.source){remember();if(raw.has(d.source))raw.delete(d.source);else raw.add(d.source);show()}
  if(d.fold){treeScroll=viewport.scrollTop;if(closed.has(d.fold))closed.delete(d.fold);else closed.add(d.fold);draw()}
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
new ResizeObserver(()=>{if(m){if(view==='tree')treeScroll=viewport.scrollTop;fit();draw()}}).observe(viewport)
window.onresize=layout
async function load(id:string,refresh=false){
  const request=++version
  const [data,table]=await Promise.all([structure(id),part(id,images)])
  if(request!==version)return
  remember()
  m=prepare(data,table)
  texts.clear();texts.set(images,table)
  if(!refresh){
    root=origin;tabs.length=0;open=split=false;left=right='';selected=origin
    closed.clear();raw.clear();expanded.clear();offsets.clear();treeScroll=0;fit()
  }else{
    for(const p of [...tabs])if(!p.startsWith('@')&&!m.byPath.has(p))close(p)
    if(!m.byPath.has(root))root=origin
  }
  who.innerHTML=data.people.map(n=>opt(n,n==='默认'?'默认灵':n,n===id)).join('')
  url.searchParams.set('spirit',id)
  history.replaceState(null,'',url)
  document.title=who.selectedOptions[0].text+' · 灵的结构'
  draw();show()
}
who.onchange=()=>load(who.value).catch(e=>{who.value=m.name;notify(problem(e))})
actions(async()=>{})
async function start(){
  await connect()
  const id=url.searchParams.get('spirit')||'默认'
  try{await load(id)}catch(e){
    if(id==='默认')throw e
    await load('默认')
    notify('无法载入这个灵，已打开默认灵。'+problem(e))
  }
}
start().catch(pairing)
