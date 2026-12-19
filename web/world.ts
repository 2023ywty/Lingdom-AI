import './style.css'
import './world.css'
import {enter,spirit,sync} from './client'
import {actions,pairing,people,selected,selection} from './session'
import {el,esc,btn,round,notify,modal} from './ui'
import {icon} from './marks'
import {images,origin} from './spirit'
import {pre,showMinds} from './mind'
import type {State,Profile} from '../server/store.ts'

const sheet=el('sheet'),popup=el<HTMLDialogElement>('popup')
let map:ReturnType<typeof import('./map').worldMap>|undefined
let p:Profile,state:State,revision=0

function show(open:boolean){
  const root=el('map')
  root.classList.toggle('show-sheet',open)
  root.dataset.view=open?'origin':'home'
  sheet.hidden=!open
  map?.panel(open)
  const name=esc(p.name)
  const link='/debug?spirit='+encodeURIComponent(p.name)
  el('account').innerHTML=`<a href="${link}" target="_blank" rel="noopener">${icon('terminal',16)}调试终端</a>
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
    case 'theater':window.open('/theater','_blank','noopener');break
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
  if(p&&!popup.open)void select(p.name,!sheet.hidden).catch(()=>notify('未能更新原点'))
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
  await select(selected(state))
}
void start().catch(pairing)
