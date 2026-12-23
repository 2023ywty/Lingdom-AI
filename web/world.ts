import './style.css'
import './world.css'
import {enter,spirit,sync,request} from './client'
import type {TheaterView} from '../server/theater/contract.ts'
import {sumUsage} from '../server/usage.ts'
import {actions,pairing,people,selected,selection} from './session'
import {el,esc,btn,round,notify,modal} from './ui'
import {icon} from './marks'
import {images,origin} from './spirit'
import {pre,showMinds} from './mind'
import type {State,Profile} from '../server/store.ts'

const sheet=el('sheet'),popup=el<HTMLDialogElement>('popup')
let map:ReturnType<typeof import('./map').worldMap>|undefined
let p:Profile,state:State,revision=0
const portals=[
  ['structure','灵的结构','原点、思维与世界意象'],['design','设计工作台','编排思维与上下文'],['agent','Agent 实录','从模型请求追到工具回填'],
  ['domain','域的结构','共同世界与开辟草案'],['theater','小剧场','场次与公开回放'],['dialogue','双灵对话','进入对话准备']
]
el('landmarks').innerHTML=portals.map(([key,label,detail],i)=>{
  const h=[60,-26,-86][i%3]
  return '<button data-portal="'+key+'" class="'+(i<3?'west':'east')+'" style="--row:'+i%3+';--dx:'+([3,0,6][i%3])+'vw">'+
    '<code>0'+(i+1)+'</code><b>'+label+'</b><small>'+detail+'</small>'+
    '<svg aria-hidden="true" viewBox="0 -100 110 200" preserveAspectRatio="none"><path d="M0 0H43L101 '+h+'"/><circle cx="101" cy="'+h+'" r="3"/></svg></button>'
}).join('')
el('landmarks').onclick=e=>{
  const key=(e.target as Element).closest('button')?.dataset.portal
  if(key)el('navigation').querySelector<HTMLButtonElement>('[data-do="'+key+'"]')?.click()
}
async function latest(){
  const box=el('recent')
  const {show}=await request<TheaterView>('theater')
  if(!show){box.replaceChildren();return}
  const total=sumUsage(show.runs)
  box.innerHTML='<a href="/theater?id='+encodeURIComponent(show.id)+'" target="_blank" rel="noopener">最近场次<b>'+esc(show.title)+'</b><span>'+show.runs.length+' 次行动　'+total.received+' 份回执</span>'+icon('open')+'</a>'
}

function show(open:boolean){
  const root=el('map')
  root.classList.toggle('show-sheet',open)
  root.dataset.view=open?'origin':'home'
  const address=new URL(location.href)
  if(open)address.searchParams.set('view','origin');else address.searchParams.delete('view')
  history.replaceState(null,'',address)
  for(const b of el('navigation').querySelectorAll('button'))b.classList.toggle('active',b.dataset.do===root.dataset.view)
  sheet.hidden=!open
  map?.panel(open)
  const name=esc(p.name)
  const link='/debug?spirit='+encodeURIComponent(p.name)
  el('account').innerHTML=`<button data-jump aria-label="快速前往" title="快速前往 /">${icon('search',17)}<kbd>/</kbd></button><a href="${link}" target="_blank" rel="noopener">${icon('terminal',16)}调试终端</a>
    <button class="profile" data-do="people" title="切换灵"><span class="name">${name}</span>${icon('down',14)}</button>`
  el('welcome').innerHTML=`<button class="pick" data-do="people"><h1>${name}</h1>${icon('down',19)}</button>
    <p>${esc(p.birth.domain||(p.name==='默认'?'默认模板':'域未填写'))}</p>${open?'':btn('origin','查看原点','primary','lotus')}`
  el('corner').innerHTML=btn('people',state.people.length+' 个灵','pale','lotus')
  el('lens').innerHTML=round('near','放大','add')+round('far','缩小','minus')+round('reset','适应全景','aperture')
  sheet.innerHTML=open?`<div class="head"><h2>原点</h2>${round('home','收起','close')}</div><div id="body">${origin(p)}</div>`:''
}
async function select(name:string,open=true){
  const rev=++revision
  const [profile,current]=await Promise.all([spirit(name),sync()])
  if(rev!==revision)return
  const scroll=name===p?.name?el('body')?.scrollTop:0
  p=profile;state=current
  show(open)
  if(open&&scroll)el('body').scrollTop=scroll
}
actions(async(op,id)=>{
  if(!p)return
  switch(op){
    case 'people':state=await sync();people(state,p.name);break
    case 'select':popup.close();await select(id);localStorage.setItem(selection,p.name);break
    case 'home':show(false);map?.all();break
    case 'structure':window.open('/structure?spirit='+encodeURIComponent(p.name),'_blank','noopener');break
    case 'domain':window.open('/domain','_blank','noopener');break
    case 'dialogue':window.open('/theater?mode=dialogue','_blank','noopener');break
    case 'theater':window.open('/theater','_blank','noopener');break
    case 'agent':window.open('/agent','_blank','noopener');break
    case 'design':window.open('/agent?mode=design','_blank','noopener');break
    case 'origin':show(true);break
    case 'near':map?.zoom(1/1.4);break
    case 'far':map?.zoom(1.4);break
    case 'reset':map?.all();break
    case 'images':images(p);break
    case 'minds':showMinds((await spirit(p.name)).minds);break
    case 'raw':modal('原点 · '+p.name,'<div class="editor">'+pre(p.origin)+'</div>');break
  }
})
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&p&&!popup.open)show(false)})
window.addEventListener('focus',()=>{
  if(!p||popup.open)return
  void select(p.name,!sheet.hidden).catch(()=>notify('未能更新原点'))
  void latest().catch(()=>el('recent').replaceChildren())
})
function legacyLink(){
  if(!new URLSearchParams(location.search).has('record')&&!location.hash.startsWith('#trace/'))return false
  location.replace('/debug'+location.search+location.hash)
  return true
}
window.addEventListener('hashchange',legacyLink)
async function start(){
  if(legacyLink())return
  void import('./map').then(({worldMap})=>{
    map=worldMap(el('field'));map.panel(!sheet.hidden)
  }).catch(()=>notify('场景加载失败，仍可查看原点'))
  state=await enter()
  await select(selected(state),new URLSearchParams(location.search).get('view')==='origin')
  void latest().catch(()=>el('recent').replaceChildren())
}
void start().catch(pairing)
