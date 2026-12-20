import type {Event,Performance} from '../../server/theater/contract.ts'
import {el,esc,round} from '../ui'
import {icon} from '../marks'
import {reading} from '../reading'
import {names,officePicture,stageTime,arrival,inspectPlace} from './office'

const label=(e:Event)=>({letter:'公开信',open:'开幕',finish:'落幕',prop:'道具变化',act:'现场'}[e.kind]??e.kind)
const clock=(at:number)=>new Date(at).toLocaleTimeString('zh-CN',{hour12:false})
const speaker=(s:Performance,e:Event)=>s.office?names[s.cast.findIndex(c=>c.id===e.actor)]:s.cast.find(c=>c.id===e.actor)?.address

// A reading aid only. Nodes show the cast in entry order, never inferred positions or relationships.
function picture(s:Performance,e:Event){
  const points=s.cast.map(({id,address},i)=>{
    const a=2*Math.PI*i/s.cast.length-Math.PI/2
    return `<g transform="translate(${160+99*Math.cos(a)} ${145+99*Math.sin(a)})" class="${id===e.actor?'active':''}">
      <title>${esc(address)}</title><circle r="23" fill="url(#halo)"/><circle r="6" fill="currentColor"/>
      <circle r="12" fill="none" stroke="currentColor" opacity=".6"/></g>`
  }).join('')
  return `<div class="dial">
    <svg viewBox="0 0 320 290" aria-hidden="true"><defs><radialGradient id="halo">
      <stop stop-color="currentColor" stop-opacity=".75"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/>
    </radialGradient></defs>
    <g fill="none" stroke="currentColor" transform="translate(160 145)">
      <circle r="128" stroke-dasharray="1 6" opacity=".56"/><circle r="112" opacity=".16"/>
      <path d="M-131 0H131M0 -131V131" opacity=".11"/><circle r="99" opacity=".55"/>
      <circle r="71" opacity=".15"/><path d="M-37 0L0 -37L37 0L0 37Z" opacity=".3"/>
    </g>${points}</svg>${icon(e.kind==='letter'?'mail':e.kind==='prop'?'box':e.kind==='finish'?'tick':'stars',27)}
    </div><div class="overline">第 ${e.tick} 时点　·　${esc(label(e))}</div>
    <h3>${esc(speaker(s,e)??s.title)}</h3>
    <div class="cast">${s.cast.map(c=>`<span class="${e.actor===c.id?'speaker':''}">${esc(c.address)}</span>`).join('')}</div>`
}

export type Position={top:number,index:number,follow?:boolean}
export function reader(s:Performance,position?:Position){
  const root=el('content')
  const office=s.office
  root.innerHTML=`<div class="roll"><div id="public" aria-label="公开现场" tabindex="0"></div>
    <section class="still"><div id="scene"></div>
      <div class="pager">${round('first','回到开幕','back')}${round('prev','上一段','chevron')}
        <span id="progress"></span>${round('next','下一段','chevron')}${round('last','末段','open')}
        ${office?'<button type="button" class="quiet" id="follow" data-do="follow"></button>':''}</div>
    </section></div>`
  let current=-1,last=0,follow=position?.follow??(!!office&&s.phase!=='ended'),rendered=''
  const page=el('public'),scene=el('scene'),events:Event[]=[]
  const pager=root.querySelector<HTMLElement>('.pager')!
  const frames:(string|number)[][]=[]
  if(office){
    scene.onclick=inspectPlace
    scene.onkeydown=e=>{if(e.key==='Enter'||e.key===' ')inspectPlace(e)}
  }
  if(office&&!s.events.some(e=>e.public))page.innerHTML=arrival(s)
  function paint(){
    if(!office)return
    const history=events[current],latest=follow||!history
    const points=latest?s.office!.positions:frames[current]
    const pic=officePicture(s,latest?s.tick:history.tick,points,s.cast.findIndex(c=>c.id===history?.actor))
    if(rendered!==pic){scene.innerHTML=pic;rendered=pic}
    const live=el<HTMLButtonElement>('follow')
    live.hidden=s.phase==='ended'
    live.textContent=follow?'跟随现场':'回到现场'
    live.setAttribute('aria-pressed',String(follow))
    page.classList.toggle('following',follow)
    pager.hidden=!events.length
  }
  function focus(i:number){
    if(!events[i])return paint()
    if(i!==current){
      page.children[current]?.classList.remove('active')
      current=i
      page.children[i].classList.add('active')
      if(!office)scene.innerHTML=picture(s,events[i])
    }
    paint()
    el('progress').textContent=(i+1)+' / '+events.length
    for(const b of pager.querySelectorAll<HTMLButtonElement>('button:not(#follow)')){
      b.disabled=['first','prev'].includes(b.dataset.do!)?i===0:i===events.length-1
    }
  }
  function move(){
    const top=page.scrollTop+Math.min(85,page.clientHeight*.25)
    const i=Array.from(page.children).findLastIndex(node=>(node as HTMLElement).offsetTop<=top)
    focus(Math.max(0,i))
  }
  function jump(op:string){
    follow=op==='follow'&&!follow
    const index=op==='first'?0:op==='last'||follow?events.length-1:op==='next'?current+1:op==='prev'?current-1:current
    const row=page.children[index] as HTMLElement
    if(row){
      focus(index)
      page.scrollTop=follow?page.scrollHeight:row.offsetTop-20
      last=page.scrollTop
    }
  }
  function update(show:Performance){
    s=show
    const more=show.events.filter(e=>e.public).slice(events.length)
    if(office&&more.length&&!events.length)page.replaceChildren()
    for(const e of more){
      const when=events.at(-1)?.tick!==e.tick
      events.push(e)
      if(office)frames.push(e.positions??frames.at(-1)??office.seats)
      const article=document.createElement('article')
      const name=show.cast.findIndex(c=>c.id===e.actor)
      if(office&&name>=0)article.className='who-'+name
      article.innerHTML=`${when?'<div class="time-rule">'+(office?stageTime(e.tick)+'　':'')+'第 '+e.tick+' 时点</div>':''}
        <header>${esc(speaker(show,e)??label(e))}<small>${e.actor?esc(label(e))+'　·　':''}${office?stageTime(e.tick):clock(e.at)}</small></header>${reading(e.text)}`
      const i=events.length-1
      article.onclick=()=>{if(!getSelection()?.toString()){follow=false;focus(i)}}
      page.append(article)
    }
    if(more.length&&follow){
      focus(events.length-1)
      page.scrollTop=page.scrollHeight
      last=page.scrollTop
    }else if(more.length)focus(Math.max(current,0))
    else paint()
  }
  // The pager owns its disabled state. The shared async action handler enables
  // the clicked button on completion even when it just reached an endpoint.
  pager.onclick=e=>{
    e.stopPropagation()
    const b=(e.target as Element).closest<HTMLButtonElement>('button')
    if(b&&!b.disabled)jump(b.dataset.do!)
  }
  update(s)
  if(!follow){
    page.scrollTop=position?.top??0
    if(position)focus(position.index)
    last=page.scrollTop
  }
  page.onscroll=()=>{
    if(page.scrollTop===last)return
    last=page.scrollTop
    follow=false
    move()
  }
  return {update,position:()=>({top:page.scrollTop,index:current,follow})}
}
