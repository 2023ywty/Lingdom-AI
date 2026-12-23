import {esc} from '../ui'
import {modes,type Plan} from './plan'

export const num=(i:number)=>String(i+1).padStart(2,'0')

// Give edges that skip intervening steps a free lane beside the step labels.
export function paths({steps}:Plan,selected:number){
  const lanes:number[]=[],active=new Set<number>()
  for(let at=selected;at>=0;at=steps[at].parent)active.add(at)
  const edges:string[]=[],points:string[]=[]
  const rows=steps.map((s,i)=>{
    const p=s.parent,y=i*90+45,top=p*90+45
    if(p>=0){
      let route='M24 '+top+'V'+y
      if(i!==p+1){
        let lane=lanes.findIndex(end=>end<=p)
        if(lane<0)lane=lanes.length
        lanes[lane]=i
        const x=24+lane*13+20
        route='M24 '+top+' Q'+x+' '+top+' '+x+' '+(top+28)+' V'+(y-28)+' Q'+x+' '+y+' 24 '+y
      }
      edges.push('<path class="'+(active.has(i)?'traced':'')+'" d="'+route+'" '+(s.mode==='wake'?'stroke-dasharray="4 4"':'')+'/>')
    }
    if(i===selected)points.push('<circle cx="24" cy="'+y+'" r="12" stroke="#82daca70"/>')
    points.push('<circle cx="24" cy="'+y+'" r="6" fill="'+(i===selected?'#97edd8':'#0f252e')+'" stroke="'+(active.has(i)?'#97edd8':'#648996')+'"/>')
    const label=(p<0?'原点 · 自我':'来自 '+num(p)+'　'+(s.name?modes[s.mode]:s.mode==='branch'?'继承现场':s.mode==='wake'?'重读心中':'同一行动'))
    return '<button class="node" data-act="pick:'+i+'" aria-pressed="'+(i===selected)+'" title="'+esc([s.name||modes[s.mode],label,s.when].filter(Boolean).join(' · '))+'"><strong><code>'+num(i)+'</code>'+esc(s.name||modes[s.mode])+'</strong><small>'+esc(label)+'</small>'+(s.when?'<small>'+esc(s.when)+'</small>':'')+'</button>'
  })
  const span=Math.max(48,lanes.length*13+46)
  return '<div class="branches" style="--indent:'+span+'px"><svg aria-hidden="true" viewBox="0 0 '+span+' '+steps.length*90+'" preserveAspectRatio="none" fill="none" stroke="#426471" stroke-width="1.5">'+edges.join('')+points.join('')+'</svg>'+rows.join('')+'</div>'
}
