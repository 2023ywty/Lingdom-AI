import '../../style.css'
import './style.css'
import {el,esc,opt,notify,problem,modal} from '../../ui'
import {icon} from '../../marks'
import {connect} from '../../client'
import {actions} from '../../session'
import {example} from './example'
import {block,type Block,type Field,type Graph,type Part} from './types'
import {drafts} from './drafts'
import {publish,placeTemplate,saveTemplate,detach,switchFormat} from './library'
import {paint,camera,title} from './canvas'
import {start,advance,back,type Walk} from './walk'
import {button,panel,preview,compose,pretty,outputEdit,warnings,type Tab} from './panel'
import {validate} from './resolve'
import {refDialog,library,nameDialog,addDialog,sourceDialog,addField} from './dialogs'

const desk=el('agent')
desk.id='flowdesk'
document.title='行动工作台 · 灵域'
desk.innerHTML=`
<header class="h">
<a href="/" class="brand">${'<img alt="" src="'+new URL('../../sigil.svg',import.meta.url).href+'">'}灵域</a>
<b>行动工作台</b><small class="badge">样板</small>
<select id="graphs" aria-label="切换流程图"></select>${button('rename','改名')}${button('new','新建空白','add')}
<i></i>${button('undo','撤销')}${button('redo','重做')}<a class="old" href="/agent?mode=design">原工作台</a>
<button class="go" id="play" data-f="run"></button></header>
<div class="workspace">
<div class="canvas">
<div class="h top">${button('add','添加节点','add','outline')}${button('lib','复用库','box')}<i></i>
<span class="legend"><s></s>执行顺序</span><span class="legend ref"><s></s>信息引用</span></div>
<div id="viewport"><div id="plane"></div></div>
<div id="banner"></div>
<div class="h bottom">${button('less','','minus')}<button data-f="fit" id="scale" title="适应画布"></button>${button('more','','add')}${button('fit','适应画布','full')}<i></i>
<span id="hint"></span></div></div>
<aside id="inspector"></aside></div>
<footer class="h"><select id="drafts" hidden aria-label="切换草稿和冲突副本"></select><span id="status" role="status"></span><i></i><span>离线推演 · 不调用模型或工具</span></footer>
<datalist id="list-model"><option>gpt-6-luna</option><option>gpt-6.2-sol</option></datalist>
<datalist id="list-effort"><option>low</option><option>medium</option><option>high</option><option>xhigh</option></datalist>`
actions(async()=>{})
void connect().catch(()=>notify('配对未完成，仍可使用离线样板。'))
const popup=el<HTMLDialogElement>('popup'),plane=el('plane'),viewport=el('viewport'),viewer=el('inspector')
const cam=camera(viewport,plane,el('scale'))
const store=drafts({graphs:[example()],library:[],current:0},el('drafts'),el('status'))
let data=store.data,selected='',pending='',tab:Tab='edit',walk:Walk|undefined
let last:EventTarget|null=null,raw=false
const undo:string[]=[],redo:string[]=[]
const graph=():Graph=>data.graphs[data.current]
const find=(id:string)=>graph().nodes.find(n=>n.id===id)
const current=()=>find(selected)
const remember=(target:EventTarget|null=null)=>{
  if(!target||last!==target){
    undo.push(JSON.stringify({data,selected,tab}))
    if(undo.length>55)undo.shift()
  }
  last=target;redo.length=0
}
const persist=()=>store.save(data)
function redraw(){
  const g=graph()
  el('graphs').innerHTML=gTitle()
  el('play').innerHTML=icon(walk?'back':'play',17)+(walk?'返回设计':'逐步推演')
  for(const [name,disabled] of Object.entries({undo:!undo.length||!!walk,redo:!redo.length||!!walk,add:!!walk,lib:!!walk})){
    desk.querySelector<HTMLButtonElement>('[data-f="'+name+'"]')!.disabled=disabled
  }
  plane.innerHTML=paint(g,selected,pending,new Set(walk?.trail))
  el('banner').innerHTML=pending?'<div>点击目标节点连接执行顺序　'+button('cancel','取消')+'</div>':''
  el('hint').textContent=walk?'手动逐步推演':pending?'Esc 取消连线':'拖动空白处平移 · 点节点下方圆点连线'
  if(!g.nodes.length)plane.innerHTML='<div class="blank-flow">'+icon('nodes',38)+'<b>空白流程图</b>'+button('add','添加第一个节点','add','go')+'</div>'
}
function gTitle(){return data.graphs.map((item,i)=>opt(String(i),item.title||'未命名',data.current===i)).join('')}
function render(fit=false,keep=false){
  const node=current(),y=keep?viewer.scrollTop:0
  redraw()
  viewer.innerHTML=node?(walk?walkView(node,walk):panel(graph(),node,tab,raw)):
    '<div class="idle">'+icon('pulse',25)+'<h2>从空白思考开始</h2><p>选择画布上的节点，就能在这里编辑它。</p>'+button('place:think','添加思考','add','outline')+'</div>'
  viewer.scrollTop=y
  if(fit)cam.fit(graph())
}
function choose(id:string,t:Tab='edit'){
  pending='';selected=id;tab=t;last=null;raw=false;render()
}
function switchGraph(i:number){
  walk=undefined;data.current=i;pending='';tab='edit'
  const choices=graph().nodes.filter(n=>n.kind==='think')
  selected=(choices[1]??choices[0]??graph().nodes[0])?.id??''
  render(true)
}
function mutate(change:()=>void,fit=false,keep=false){
  remember();change();persist();render(fit,keep)
}
function update(n:Block,change:()=>void,keep=true){
  const before=n.spec.parts.slice()
  mutate(()=>{change();publish(data,n,before)},false,keep)
}
function place(n:Block){
  const g=graph(),prev=find(pending)||current()
  n.x=prev?.x??0;n.y=prev?prev.y+(n.kind==='think'||prev.kind==='think'?218:108):0
  while(g.nodes.some(b=>Math.abs(n.x-b.x)<350&&Math.abs(n.y-b.y)<165))n.x+=395
  mutate(()=>{
    g.nodes.push(n)
    if(pending&&n.kind!=='start')g.edges.push([pending,n.id])
    pending='';selected=n.id;tab='edit'
  },true)
}
function edge(id:string){
  const g=graph()
  if(find(id)?.kind==='start')return notify('起点没有入线。')
  if(g.edges.some(([a,b])=>a===pending&&b===id))return notify('这条执行线已经存在。')
  mutate(()=>{g.edges.push([pending,id]);pending='';selected=id;tab='edit'})
}
function input(e:Event){
  const t=e.target as HTMLInputElement,n=current(),k=t.dataset.bind
  if(!n||!k)return
  remember(t)
  const [type,i]=k.split(':')
  if(type==='name'||type==='sample')n[type]=t.value
  if(type==='body'||type==='meta'){
    const value=JSON.parse(n.sample)
    if(type==='body')value.正文=t.value
    else value.附加信息[Object.keys(value.附加信息)[+i]]=t.value
    n.sample=pretty(value)
  }
  if(type==='schema'||type==='model'||type==='effort')n.spec[type]=t.value
  if(type==='part')n.spec.parts[+i].value=t.value
  if(type==='role')n.spec.parts[+i].role=t.value as Part['role']
  if(!['name','sample','body','meta'].includes(type))publish(data,n)
  persist();redraw()
  if(el('valid'))el('valid').innerHTML=warnings(validate(n))
  if(el('issues')){
    const r=compose(graph(),n)
    el('issues').innerHTML=warnings(r.issues)+warnings(r.fallback,'sync')
  }
}
function editRef(n:Block,key:string,clear=false){
  const prop=key==='model'||key==='effort'?key:null
  const p=n.spec.parts[Number(key.split(':')[1])]
  const apply=(value:Field)=>update(n,()=>{
    if(prop)n.spec[prop]=value
    else if(key==='new')n.spec.parts.push({role:'user',value})
    else p.value=value
  })
  if(clear)return apply('')
  refDialog(graph(),n,prop?n.spec[prop]:p?.value??'',apply)
}
function walkView(n:Block,w:Walk){
  const g=graph(),choices=g.edges.filter(([a])=>a===n.id).map(([,b])=>find(b)!)
  if(n.kind==='start'&&!choices.length)return '<div class="h cap">'+icon('play',17)+'逐步推演</div><h2>'+esc(n.name)+'</h2>'+
    '<p class="sync">起点还没有连线。返回设计后，点起点下方的圆点，再点要执行的节点。</p>'+button('run','返回设计','back','outline')
  return '<div class="h cap">'+icon('play',17)+'逐步推演 · '+(w.done?'已完成':'第 '+(w.trail.length+1)+' 步')+'<i></i>'+button('back','退回上一步','back','',!w.trail.length)+'</div>'+
    '<h2>'+esc(n.name)+'</h2><section>'+(w.done?'<p>本条路径已走完，共经过 '+w.trail.length+' 个节点、'+w.history.length+' 次模拟思考。</p>'+button('replay','重新推演','cycle','outline'):
    (n.kind==='think'?preview(compose(g,n,w.history))+outputEdit(n,raw):'<p>'+esc(n.sample||title(n.kind))+'</p>')+
    '<div class="h tail">'+(choices.length?choices.map(t=>button('advance:'+t.id,'前往 '+t.name,'open','go')).join(''):button('advance','完成推演','tick','go'))+'</div>')+
    (w.history.length?'<h3>已完成的模拟返回</h3>'+w.history.map((h,i)=>'<details><summary>'+esc((i+1)+' · '+find(h.id)?.name)+'　'+esc(h.model+' / '+h.effort)+'</summary><pre>'+esc(h.sample)+'</pre></details>').join(''):'')+'</section>'
}
function run(next?:Walk){
  if(!next){walk=undefined;return choose(selected)}
  walk=next;choose(next.current)
}
function restore(stack:string[],other:string[]){
  if(!stack.length)return
  other.push(JSON.stringify({data,selected,tab}))
  const state=JSON.parse(stack.pop()!)
  data=state.data;selected=state.selected;tab=state.tab;last=null;pending='';persist();render(true)
}
function act(action:string){
  const [op,...pieces]=action.split(':'),v=pieces.join(':'),i=Number(v),g=graph(),n=current()
  if(popup.open&&['place','link','copyNode'].includes(op))popup.close()
  switch(op){
    case 'fit':return cam.fit(g)
    case 'more':return cam.zoom(1.12)
    case 'less':return cam.zoom(1/1.12)
    case 'run':return run(walk?undefined:start(g))
    case 'replay':return run(start(g))
    case 'advance':return run(advance(g,walk!,v||undefined))
    case 'back':return run(back(walk!))
    case 'sampleMode':raw=!raw;return render(false,true)
    case 'copy':return void navigator.clipboard.writeText(pretty(compose(g,n!,walk?.history).payload)).then(()=>notify('请求草稿已复制'),()=>notify('复制失败'))
    case 'new':return nameDialog('新建空白流程图','行动 '+(data.graphs.length+1),name=>{
      remember();data.graphs.push({title:name,nodes:[],edges:[]});switchGraph(data.graphs.length-1);persist()
    })
    case 'rename':return nameDialog('流程图名称',g.title??'',name=>mutate(()=>g.title=name))
  }
  if(walk)return
  switch(op){
    case 'undo':return restore(undo,redo)
    case 'redo':return restore(redo,undo)
    case 'cancel':pending='';return redraw()
    case 'add':return addDialog()
    case 'place':return place(block(v,title(v),0,0))
    case 'lib':return library(data)
    case 'link':case 'copyNode':return place(placeTemplate(data.library.find(t=>t.id===v)!,op==='link'?'link':'copy'))
    case 'drop':return mutate(()=>g.edges.splice(i,1),false,true)
    case 'tab':return choose(selected,v as Tab)
    case 'source':return choose(v,'output')
  }
  if(!n)return
  const s=n.spec
  switch(op){
    case 'nextview':return choose(v,'preview')
    case 'connect':pending=n.id;return redraw()
    case 'clone':return place({...structuredClone(n),id:crypto.randomUUID(),name:n.name+' 副本',link:undefined})
    case 'delete':return mutate(()=>{
      g.nodes=g.nodes.filter(b=>b!==n)
      g.edges=g.edges.filter(pair=>!pair.includes(n.id));pending='';selected=(g.nodes.find(t=>t.kind==='think')??g.nodes[0])?.id??''
      tab='edit'
    },true)
    case 'save':return nameDialog('存为复用项',n.name,name=>mutate(()=>saveTemplate(data,n,name)))
    case 'detach':return mutate(()=>detach(n))
    case 'json':return sourceDialog(n,parts=>update(n,()=>s.parts=parts))
    case 'bind':case 'unbind':return editRef(n,v,op==='unbind')
    case 'addpart':
      update(n,()=>s.parts.push({role:'user',value:''}))
      return viewer.querySelectorAll('textarea').item(viewer.querySelectorAll('textarea').length-1)?.focus()
    case 'up':case 'down':return update(n,()=>s.parts.splice(i+(op==='up'?-1:1),0,...s.parts.splice(i,1)))
    case 'erase':return update(n,()=>s.parts.splice(i,1))
    case 'schema':raw=false;return mutate(()=>switchFormat(data,n))
    case 'addfield':return addField(s.schema,value=>update(n,()=>s.schema=value))
  }
}
document.addEventListener('click',e=>{
  const action=(e.target as HTMLElement).closest<HTMLElement>('[data-f]')?.dataset.f
  if(action)try{act(action)}catch(error){notify(problem(error))}
})
el('graphs').onchange=e=>{switchGraph(Number((e.target as HTMLSelectElement).value));store.save(data,true)}
viewer.oninput=input
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&pending){pending='';redraw()}
  if(popup.open||(e.target as Element).closest('input,textarea,select'))return
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();act(e.shiftKey?'redo':'undo')}
  if(e.key==='Delete'&&!walk&&current())act('delete')
})
viewport.onpointerdown=e=>{
  const el=e.target as Element
  if(e.button!==0||el.closest('[data-f]'))return
  const to=el.closest<HTMLElement>('[data-pick]')?.dataset.pick
  const port=el.closest<HTMLElement>('[data-port]')?.dataset.port
  const tag=el.closest<HTMLElement>('[data-refs]')?.dataset.refs
  const idx=el.closest<HTMLElement>('[data-edge]')?.dataset.edge
  if(!walk){
    if(port){pending=port===pending?'':port!;return redraw()}
    if(to&&pending)return edge(to)
    if(tag)return choose(tag)
    if(idx!==undefined)return modal('断开执行顺序','<p>'+esc(gName(graph().edges[+idx]))+'</p>','断开',async()=>{act('drop:'+idx)})
  }
  viewport.setPointerCapture(e.pointerId)
  let x=e.clientX,y=e.clientY,moved=false
  const node=!walk&&to?find(to):undefined
  viewport.onpointermove=p=>{
    const dx=p.clientX-x,dy=p.clientY-y
    if(!moved&&Math.abs(dx)+Math.abs(dy)<4)return
    if(node){
      if(!moved)remember()
      node.x+=dx/cam.unit();node.y+=dy/cam.unit();redraw()
    }else cam.move(dx,dy)
    moved=true;x=p.clientX;y=p.clientY
  }
  viewport.onpointerup=viewport.onpointercancel=()=>{
    viewport.onpointermove=viewport.onpointerup=viewport.onpointercancel=null
    if(moved&&node)persist()
    if(node&&!moved)choose(node.id)
  }
}
function gName(pair:[string,string]){return pair.map(id=>find(id)?.name).join(' → ')}
viewport.onclick=e=>{
  if(walk||e.detail!==0)return
  const b=(e.target as Element).closest<HTMLElement>('button')?.dataset
  if(b?.pick)pending?edge(b.pick):choose(b.pick)
  if(b?.port){pending=b.port;redraw()}
}
switchGraph(data.current)
new ResizeObserver(()=>cam.fit(graph())).observe(viewport)
