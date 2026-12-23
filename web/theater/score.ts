import type {Event,Performance} from '../../server/theater/contract.ts'
import {esc,opt} from '../ui'
import {names} from './office'

export const label=(e:Event)=>({dialogue:'对话',letter:'公开信',open:'开幕',finish:'落幕',prop:'道具变化',act:'现场',silence:'主动沉默'}[e.kind]??e.kind)
export const speaker=(s:Performance,e:Event)=>s.office?names[s.cast.findIndex(c=>c.id===e.actor)]:s.cast.find(c=>c.id===e.actor)?.address

// Only the public subsequence is passed here. Horizontal distance encodes order, not elapsed time.
export function score(root:HTMLElement,show:Performance,events:Event[],seek:(i:number)=>void){
  const namesById=new Map(show.cast.map((c,i)=>[c.id,show.office?names[i]:c.address]))
  const rows=[...namesById.values(),'现场']
  const lanes=new Map([...namesById.keys()].map((id,i)=>[id,i]))
  const lane=(e:Event)=>lanes.get(e.actor??'')??lanes.size
  const offset=(i:number)=>(i+.5)*100/events.length+'%'
  root.innerHTML=`<div class="score-title"><b>公开事件</b><select aria-label="定位公开事件"></select></div>
    <div class="score-graph" role="slider" tabindex="0" aria-label="按公开事件顺序跳转" aria-valuemin="1">
    <div class="score-labels">${rows.map((t,i)=>'<span class="who-'+i+'" title="'+esc(t)+'">'+esc(t)+'</span>').join('')}</div>
    <svg aria-hidden="true"></svg></div>`
  const select=root.querySelector('select')!,graph=root.querySelector<HTMLElement>('.score-graph')!,svg=root.querySelector('svg')!
  select.onchange=()=>seek(Number(select.value))
  const at=(e:PointerEvent)=>{
    const {left,width}=svg.getBoundingClientRect()
    seek(Math.max(0,Math.min(events.length-1,Math.floor((e.clientX-left)*events.length/width))))
  }
  svg.onpointerdown=e=>{
    if(e.button!==0)return
    graph.focus({preventScroll:true})
    svg.setPointerCapture(e.pointerId);at(e)
  }
  svg.onpointermove=e=>{if(svg.hasPointerCapture(e.pointerId))at(e)}
  graph.onkeydown=e=>{
    const i=Number(select.value)
    const to={Home:0,End:events.length-1,ArrowRight:i+1,ArrowLeft:i-1,ArrowUp:i+1,ArrowDown:i-1}[e.key]
    if(to!=null){e.preventDefault();seek(to)}
  }
  let size=0
  return (index:number)=>{
    root.hidden=!events.length
    if(!events.length||index<0)return
    if(size!==events.length){
      size=events.length
      graph.setAttribute('aria-valuemax',String(size))
      select.innerHTML=events.map((e,i)=>opt(String(i),(i+1)+'　时点 '+e.tick+' · '+(speaker(show,e)??label(e))+'　'+e.text.trim().slice(0,42))).join('')
      const y=(i:number)=>(i+.5)*100/rows.length+'%'
      svg.innerHTML=rows.map((_,i)=>`<line x1="0" x2="100%" y1="${y(i)}" y2="${y(i)}"/>`).join('')+
        events.map((e,i)=>`<circle class="who-${lane(e)}" cx="${offset(i)}" cy="${y(lane(e))}" r="2.5"><title>${esc(select.options[i].text)}</title></circle>`).join('')+
        '<line class="cursor" y1="0" y2="100%"/><circle class="cursor" r="4"/>'
    }
    const x=offset(index),line=svg.querySelector('line.cursor')!,dot=svg.querySelector('circle.cursor')!
    line.setAttribute('x1',x);line.setAttribute('x2',x)
    dot.setAttribute('cx',x);dot.setAttribute('cy',(lane(events[index])+.5)*100/rows.length+'%')
    select.value=String(index)
    graph.setAttribute('aria-valuenow',String(index+1))
    graph.setAttribute('aria-valuetext',select.selectedOptions[0].text)
    Array.from(graph.querySelectorAll('span')).forEach((el,i)=>el.classList.toggle('current',lane(events[index])===i))
  }
}
