import type {State,Detail} from '../../server/store.ts'
import {icon,type Icon} from '../marks'
import {btn,el,esc,n,round} from '../ui'
import {model} from '../records'
import {traceRoute} from '../trace'

const pages={
  sandbox:['沙箱','box'],
  overview:['总览','aperture'],origin:['原点','lotus'],launch:['启蒙','stars'],records:['运行记录','clock'],
  detail:['行动','pulse'],experiment:['实验对比','cycle'],mail:['信件','mail'],resources:['资源用量','pulse'],system:['系统','settings']
} as const
export type Page=keyof typeof pages
type Tab={page:Page,name:string,id:string,hash?:string,restore?:()=>void}
const tabs=new Map<string,Tab>([['overview:',{page:'overview',name:'',id:''}]])
let active=''
const desk=el('desk'),sheet=el('sheet')
const keyOf=(t:Tab)=>t.page+':'+(t.id||t.name)
// Keep references in this browser tab only. Drafts, original texts and tool input stay in memory.
const sessionKey='lingyu.debug.tabs'
window.addEventListener('pagehide',()=>{
  if(active)sessionStorage.setItem(sessionKey,JSON.stringify({active,tabs:[...tabs.values()]}))
})
export function restoreTabs(state:State){
  try{
    const saved=JSON.parse(sessionStorage.getItem(sessionKey)??'null')
    if(!saved)return
    for(const {page,name,id,hash} of saved.tabs){
      if(!Object.hasOwn(pages,page)||typeof name!=='string'||typeof id!=='string')continue
      if(name&&name!=='默认'&&!state.people.some(p=>p.name===name))continue
      if(state.manual.includes(name)&&['experiment','launch','records'].includes(page))continue
      if(page==='detail'?!state.records.some(r=>r.id===id&&r.name===name):id)continue
      const tab:Tab={page,name,id}
      if(id&&typeof hash==='string'&&hash.startsWith('#trace/'+id+'/')&&/^#trace\/[a-z0-9-]+\/\d+\/(input|output|time)$/i.test(hash))tab.hash=hash
      tabs.set(keyOf(tab),tab)
    }
    return tabs.get(saved.active)
  }catch{return}
}
export function getTab(key:string){return tabs.get(key)}
export function closeTab(key:string){
  const keys=[...tabs.keys()],index=keys.indexOf(key)
  if(!tabs.delete(key))return
  if(active!==key){el('tabs').children[index]?.remove();return}
  active=''
  return tabs.get(keys[index+1]??keys[index-1])??{page:'overview' as const,name:'',id:''}
}

// Save only view positions and open headings. Never retain removed DOM or credentials.
export function keepView(focus=true){
  const panels=()=>Array.from(sheet.querySelectorAll<HTMLElement>('#body,.column,[data-scroll]'))
  const scroll=panels().map(e=>e.scrollTop)
  const key=(node:HTMLDetailsElement)=>{
    const path:string[]=[]
    for(let parent:HTMLDetailsElement|null=node;parent;parent=parent.parentElement?.closest('details')??null)
      path.push(parent.dataset.round??parent.firstElementChild?.textContent?.split(' · ')[0]??'')
    return path.join('/')
  }
  const details=new Map(Array.from(sheet.querySelectorAll('details'),d=>[key(d),d.open]))
  const field=document.activeElement
  const input=focus&&sheet.contains(field)&&(field instanceof HTMLTextAreaElement||field instanceof HTMLInputElement)?field:null
  const id=input?.id,start=input?.selectionStart,end=input?.selectionEnd
  const wait=el<HTMLTextAreaElement>('toolInput')
  const token=wait?.parentElement?.querySelector<HTMLElement>('[data-do=answer]')?.dataset.id,value=wait?.value
  return ()=>{
    for(const node of sheet.querySelectorAll('details'))node.open=details.get(key(node))??node.open
    if(token&&el('toolInput')&&sheet.querySelector<HTMLElement>('[data-do=answer]')?.dataset.id===token)
      el<HTMLTextAreaElement>('toolInput').value=value??''
    if(id){
      const next=el<HTMLInputElement|HTMLTextAreaElement>(id)
      next?.focus({preventScroll:true})
      if(next&&start!=null)next.setSelectionRange(start,end??start)
    }
    panels().forEach((e,i)=>e.scrollTop=scroll[i]??0)
  }
}

export function workspace(page:Page,name:string,state:State,id=''){
  const next:Tab={page,name:['overview','system','resources','sandbox'].includes(page)?'':name,id}
  const key=keyOf(next),prev=tabs.get(active)
  if(prev&&active!==key)prev.restore=keepView(false)
  const t=tabs.get(key)??next
  const restore=key===active?undefined:t.restore
  t.restore=undefined
  active=key
  tabs.set(key,t)
  if(page==='sandbox')history.replaceState(null,'',location.pathname+location.search+'#sandbox')
  else if(location.hash==='#sandbox')history.replaceState(null,'',location.pathname)
  if(location.hash.startsWith('#trace/')&&traceRoute()?.id!==id)history.replaceState(null,'',location.pathname)
  if(id&&traceRoute()?.id!==id&&t.hash)history.replaceState(null,'',t.hash)
  desk.dataset.view=page
  const strip=el('tabs')
  strip.innerHTML=Array.from(tabs,([k,v])=>{
    const [label,glyph]=pages[v.page]
    const rows=v.id?state.records.filter(r=>r.name===v.name):[]
    const title=(v.name?v.name+' · ':'')+label+(v.id?' '+(rows.length-rows.findIndex(r=>r.id===v.id)):'')
    return '<div class="page-tab">'+btn('tab',title,'',glyph,k,'title="'+esc(title)+'" aria-current="'+(k===active?'page':'false')+'"')+
      (v.page==='overview'?'':round('closeTab','关闭 '+esc(title),'close',k))+'</div>'
  }).join('')
  strip.querySelector('[aria-current=page]')?.scrollIntoView({block:'nearest',inline:'nearest'})
  return restore
}
export function rememberRound(){
  const tab=tabs.get(active)
  if(tab?.id)tab.hash=traceRoute()?.id===tab.id?location.hash:''
}

const last=new Map<string,string>()
export function header(page:Page,name:string,state:State,online:boolean,d?:Detail){
  const manual=state.manual.includes(name)
  const nav=(op:string,title:string,glyph:Icon,count=0)=>
    '<button data-do="'+op+'" title="'+title+'" aria-label="'+title+'"'+((page==='detail'?'records':page)===op?' aria-current="page"':'')+'>'+
    icon(glyph,16)+'<span>'+title+'</span>'+(count?'<b>'+count+'</b>':'')+'</button>'
  const section=(title:string)=>'<h3>'+title+'</h3>'
  const link=(key:Page,count=0)=>nav(key,pages[key][0],pages[key][1],count)
  const records=state.records.filter(r=>r.name===name)
  const pending=state.records.reduce((n,r)=>n+r.unread+r.questions,0)
  const live=state.active
  const text=!online?'重连中':state.running.length>1?state.running.length+' 段思维运行中':live?.waitingTick?'等待刻度 '+live.waitingTick:live?.communicating?'通信中':live?.searching?'搜索中':live?.watch?'监听中':live?.pending?.wait?'计时中':live?.pending?.question?'等待答复':live?.pending?'等待确认':live?(live.mode==='letter'?'收信运行中':'推理中'):'本机在线'
  const update=(id:string,html:string)=>{
    if(last.get(id)===html)return
    last.set(id,html)
    el(id).innerHTML=html
  }
  update('navigation',section('工作台')+link('overview')+nav('design','设计工作台','nodes')+nav('agent','Agent 实录','pulse')+nav('domain','域的结构','aperture')+link('resources')+nav('inbox','交互', 'chat',pending)+
    section('当前灵')+link('origin')+nav('structure','灵的结构','network')+(manual?'':link('launch')+link('records',records.length)+link('experiment'))+link('mail')+
    section('工具')+link('sandbox')+nav('terminal','本机终端','terminal',state.terminalCount)+nav('web_search','网络搜索','search',state.searchCount)+
    nav('http_request','网络通信','network',state.httpCount)+nav('environment','执行环境','box')+
    (manual?'':nav('filesHome','项目文件','link'))+section('本机')+link('system'))
  update('account','<button class="status" data-do="'+(live?'live':'status')+'"><i class="dot '+(!online?'alert':live?'busy':'live')+'"></i>'+text+'</button>'+
    '<button class="profile" data-do="people" title="切换灵"><span class="name">'+esc(name)+'</span>'+icon('down',14)+'</button>')
  const r=d?.summary
  update('statusbar',btn('sidebar','侧栏','', 'box','','title="切换侧栏 (Ctrl+B)"')+
    btn('status','Codex Core','', 'pulse')+'<span>'+esc(name)+'</span>'+
    '<span class="path">'+esc(r?.project?.directory??'')+'</span>'+
    (r?'<span>'+esc(model(r.model))+' · '+esc(r.effort)+'</span><span>'+r.rounds+' 次思考</span><span>'+n(r.total??undefined)+' Token</span>':'')+
    (live?btn('live',state.running.length>1?text:live.name+' · '+text,'','pulse'):'')+btn('panel','面板','','terminal','','title="切换面板 (Ctrl+J)"'))
}

export function collapseSide(){
  desk.classList.toggle('compact')
  localStorage.setItem('lingyu.debug.compact',String(desk.classList.contains('compact')))
}
export function setup(){
  desk.classList.toggle('compact',localStorage.getItem('lingyu.debug.compact')==='true')
  el('omnibox').innerHTML=icon('search',15)+'<span>查找页面、灵和记录</span><kbd>/　Ctrl K</kbd>'
  el('corner').innerHTML=btn('people','切换灵','', 'person')+round('create','新建灵','add')
  const strip=el('tabs')
  strip.onwheel=e=>{if(!e.deltaX)strip.scrollLeft+=e.deltaY}
  splitter(el('sidebarGrip'),'侧栏宽度','side',()=>el('side').offsetWidth,158,300)
  splitter(el('dockGrip'),'辅助面板高度','dock',()=>el('dock').offsetHeight,185,450)
}

const folded=new Set<Page>()
function splitter(node:HTMLElement,label:string,key:string,read:()=>number,min:number,max:number){
  const vertical=key!=='dock',relative=key==='launch'||key==='detail'
  const storage='lingyu.debug.'+key,property='--'+key+'-size'
  const apply=(value:number)=>{
    const v=Math.max(min,Math.min(max,Math.round(value)))
    node.setAttribute('aria-valuenow',String(v))
    desk.style.setProperty(property,v+(relative?'%':'px'))
  }
  const saved=Number(localStorage.getItem(storage))
  if(saved)apply(saved)
  node.tabIndex=0
  node.setAttribute('role','separator')
  node.setAttribute('aria-label',label)
  node.setAttribute('aria-valuemin',String(min))
  node.setAttribute('aria-valuemax',String(max))
  node.setAttribute('aria-orientation',vertical?'vertical':'horizontal')
  node.setAttribute('aria-valuenow',String(Math.max(min,Math.round(read()))))
  const save=()=>localStorage.setItem(storage,node.getAttribute('aria-valuenow')!)
  node.onpointerdown=e=>{
    if(e.button!==0)return
    e.preventDefault()
    const from=read(),ratio=relative?100/sheet.clientWidth:1
    node.setPointerCapture(e.pointerId)
    node.onpointermove=p=>apply(from+(vertical?p.clientX-e.clientX:e.clientY-p.clientY)*ratio)
    node.onlostpointercapture=()=>{node.onpointermove=null;save()}
  }
  node.onkeydown=e=>{
    const delta=(vertical?['ArrowLeft','ArrowRight']:['ArrowDown','ArrowUp']).indexOf(e.key)
    if(delta===-1)return
    e.preventDefault()
    apply(read()+(delta===0?-1:1)*(relative?2:12));save()
  }
  node.ondblclick=()=>{desk.style.removeProperty(property);localStorage.removeItem(storage);node.setAttribute('aria-valuenow',String(Math.round(read())))}
}
export function inspector(view:Page){
  if(view!=='launch'&&view!=='detail')return
  const section=sheet.querySelector<HTMLElement>('.workbench')!
  const column=section.querySelector<HTMLElement>('.column')!
  const grip=document.createElement('div')
  grip.className='split'
  column.after(grip)
  splitter(grip,'检查器宽度',view,()=>100*column.offsetWidth/section.clientWidth,35,65)
  const button=el('toggleInspector')
  const update=()=>{
    const closed=section.classList.contains('collapsed')
    button.setAttribute('aria-expanded',String(!closed))
    button.innerHTML=icon('settings',15)+(closed?'展开':'收起')+'检查器'
  }
  section.classList.toggle('collapsed',folded.has(view))
  button.onclick=()=>{
    if(section.classList.toggle('collapsed'))folded.add(view)
    else folded.delete(view)
    update()
  }
  update()
}
