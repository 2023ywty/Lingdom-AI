import type {Event,Performance} from '../../server/theater/contract.ts'
import {el,esc,round} from '../ui'
import {label,score,speaker} from './score'
import {reading} from '../reading'
import {officePicture,stageTime,arrival,inspectPlace} from './office'

const clock=(at:number)=>new Date(at).toLocaleTimeString('zh-CN',{hour12:false})

function picture(s:Performance,e:Event){
  const link=e.run?'<a target="_blank" rel="noopener" href="/agent?'+new URLSearchParams({show:s.id,run:e.run})+'">核对行动实录 ↗</a>':''
  return `<div class="overline">第 ${e.tick} 时点　·　${clock(e.at)}</div>
    <h3>${esc(speaker(s,e)??label(e))}</h3><div class="scene-note">${e.actor?esc(label(e)):''} ${link}</div>`
}

export type Position={top?:number,index:number,follow?:boolean}
export function reader(s:Performance,position?:Position,onRead?:(n:number,live:boolean)=>void){
  const root=el('content')
  const office=s.office
  root.innerHTML=`<div class="roll"><div id="public" aria-label="公开现场" tabindex="0"></div>
    <section class="still"><div id="scene"></div><div id="score" hidden></div>
      <div class="pager">${round('first','回到开幕','back')}${round('prev','上一段','chevron')}
        <span id="progress"></span>${round('next','下一段','chevron')}${round('last','末段','open')}
        <button type="button" class="quiet" id="follow" data-do="follow"></button></div>
    </section></div>`
  let current=-1,last=0,follow=position?.follow??(s.phase!=='ended'),rendered=''
  const page=el('public'),scene=el('scene'),events:Event[]=[]
  const pager=root.querySelector<HTMLElement>('.pager')!
  const highlight=score(el('score'),s,events,i=>jump('seek',i))
  const frames:(string|number)[][]=[]
  if(office){
    scene.onclick=inspectPlace
    scene.onkeydown=e=>{if(e.key==='Enter'||e.key===' ')inspectPlace(e)}
  }
  if(office&&!s.events.some(e=>e.public))page.innerHTML=arrival(s)
  function paint(){
    if(office){
      const history=events[current],latest=follow||!history
      const points=latest?s.office!.positions:frames[current]
      const pic=officePicture(s,latest?s.tick:history.tick,points,s.cast.findIndex(c=>c.id===history?.actor))
      if(rendered!==pic){scene.innerHTML=pic;rendered=pic}
    }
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
    highlight(i);onRead?.(i,follow)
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
  function jump(op:string,to=current){
    follow=op==='follow'&&!follow
    const index=op==='first'?0:op==='last'||follow?events.length-1:op==='next'?current+1:op==='prev'?current-1:to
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
      if(name>=0)article.className='who-'+name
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
  if(!follow&&position&&events[position.index]){
    if(position.top==null)jump('seek',position.index)
    else {page.scrollTop=position.top;focus(position.index);last=page.scrollTop}
  }
  page.onkeydown=e=>{
    if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
      e.preventDefault();jump(e.key==='ArrowLeft'?'prev':'next')
    }
  }
  page.onscroll=()=>{
    if(page.scrollTop===last)return
    last=page.scrollTop
    follow=false
    move()
  }
  // Keep the selected public record visible when toggling the library or resizing the window.
  let width=page.clientWidth
  const observer=new ResizeObserver(()=>{
    if(!page.isConnected||width===page.clientWidth)return
    width=page.clientWidth
    const row=page.children[current] as HTMLElement|undefined
    if(row){
      page.scrollTop=follow?page.scrollHeight:row.offsetTop-20
      last=page.scrollTop
    }
  })
  observer.observe(page)
  return {update,position:()=>({top:page.scrollTop,index:current,follow})}
}
