import {esc} from '../../ui'
import {icon,type Icon} from '../../marks'
import {kinds,type Block,type Graph} from './types'
import {resolve,references} from './resolve'

export const symbols:Record<string,Icon>={start:'play',think:'pulse',check:'split',act:'settings',process:'cycle',store:'folder',parallel:'tree',merge:'nodes',wait:'clock',sub:'box',end:'stop'}
export const title=(k:string)=>kinds[k as keyof typeof kinds]
const height=(n:Block)=>n.kind==='think'?144:48
const width=(n:Block)=>n.kind==='think'?326:['start','end'].includes(n.kind)?113:206
const at=(x:number,y:number)=>'left:'+x+'px;top:'+y+'px;'
export function paint(g:Graph,active:string,pending:string,visited:Set<string>){
  let edges='',cards='',tags='',count=0
  const byId=new Map(g.nodes.map(n=>[n.id,n]))
  const draw=(d:string,flow:boolean,i=-1)=>{
    const key=flow?'flow':'ref'
    edges+='<path class="'+key+'" d="'+d+'" marker-end="url(#tip-'+key+')"/>'+
      (flow?'<path class="hit" d="'+d+'" data-edge="'+i+'"><title>点击断开这条执行连线</title></path>':'')
  }
  for(const [i,[from,to]] of g.edges.entries()){
    const a=byId.get(from),b=byId.get(to)
    if(!a||!b)continue
    const x=a.x,y=a.y+height(a)/2+4,X=b.x,Y=b.y-height(b)/2-7,mid=(y+Y)/2
    const l=Math.min(x-width(a)/2,X-width(b)/2)-38
    draw(Y>y+12?'M'+x+' '+y+'C'+x+' '+mid+' '+X+' '+mid+' '+X+' '+Y:
      'M'+x+' '+y+' C'+x+' '+(y+36)+' '+l+' '+(y+36)+' '+l+' '+y+' V'+(Y-4)+' C'+l+' '+(Y-41)+' '+X+' '+(Y-41)+' '+X+' '+Y,true,i)
  }
  for(const n of g.nodes){
    const {x,y,id,kind}=n,t=kind==='think',r=resolve(g,n)
    const state=active===id?' selected':''
    const bad=t&&r.issues.length>0
    const heading=t?'<div class="ctop">'+icon('pulse',19)+'思考 <em>'+String(++count).padStart(2,'0')+'</em><i></i>'+
      (n.link?icon('link',15):'')+(bad?'<span>检查引用</span>':visited.has(id)?'已推演':n.spec.parts.length+' 段上下文')+'</div>':''
    const footer=t?'<div class="cfoot">'+esc(r.model||'未选模型')+'<small> / </small>'+esc(r.effort||'未设强度')+'</div>':''
    cards+='<div data-block="'+id+'" style="'+at(x,y)+'width:'+width(n)+'px;height:'+height(n)+'px" class="block '+kind+state+(bad?' warn':'')+(pending===id?' drawing':'')+'">'+
      '<button class="body" data-pick="'+id+'" aria-pressed="'+(active===id)+'">'+heading+'<b>'+(t?'':icon(symbols[kind],16))+esc(n.name||title(kind))+'</b>'+footer+'</button>'+
      (kind==='end'?'':'<button data-port="'+id+'" class="port" title="从这里连接到另一节点" aria-label="从'+esc(n.name)+'连接执行顺序"></button>')+'</div>'
    const counts=new Map<string,number>()
    for(const v of references(n))counts.set(v.from,(counts.get(v.from)??0)+1)
    let j=0
    for(const [source,num] of counts){
      const a=byId.get(source)
      if(!a)continue
      const x1=a.x+width(a)/2,y1=a.y+19,x2=x+width(n)/2+3,y2=y-16
      const bend=Math.max(x1,x2)+96+30*j++
      draw('M'+x1+' '+y1+'C'+bend+' '+y1+' '+bend+' '+y2+' '+x2+' '+y2,false)
      tags+='<button class="rtag" data-refs="'+id+'" title="查看来自'+esc(a.name)+'的信息" style="'+at((x1+x2)*.125+bend*.75,(y1+y2)/2)+'">'+icon('link',13)+num+' 处引用</button>'
    }
  }
  return '<svg class="routes" width="1" height="1"><defs>'+['flow','ref'].map(k=>'<marker markerUnits="userSpaceOnUse" id="tip-'+k+'" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="9" markerHeight="9" orient="auto"><path class="'+k+'" d="M1 1L8 5L1 9"/></marker>').join('')+'</defs>'+edges+'</svg>'+cards+tags
}

export function camera(windowBox:HTMLElement,plane:HTMLElement,scale:HTMLElement){
  let z=1,x=0,y=0
  function draw(){
    plane.style.transform='translate('+x+'px,'+y+'px) scale('+z+')'
    scale.textContent=Math.round(z*100)+'%'
    windowBox.style.backgroundPosition=x+'px '+y+'px'
  }
  function zoom(factor:number,cx=windowBox.clientWidth/2,cy=windowBox.clientHeight/2){
    const next=Math.max(.25,Math.min(2,z*factor))
    x=cx+(x-cx)*next/z;y=cy+(y-cy)*next/z;z=next;draw()
  }
  function fit(g:Graph){
    const x0=Math.min(...g.nodes.map(n=>n.x-width(n)/2)),x1=Math.max(...g.nodes.map(n=>n.x+width(n)/2+(references(n).length?120:0)))
    const y0=Math.min(...g.nodes.map(n=>n.y-height(n)/2)),y1=Math.max(...g.nodes.map(n=>n.y+height(n)/2))
    const w=windowBox.clientWidth,h=windowBox.clientHeight
    z=g.nodes.length?Math.min(1.42,Math.max(.25,Math.min((w-72)/(x1-x0),(h-68)/(y1-y0)))):1
    x=w/2-(g.nodes.length?(x0+x1)*z/2:0);y=h/2-(g.nodes.length?(y0+y1)*z/2:0)
    draw()
  }
  windowBox.onwheel=e=>{
    e.preventDefault()
    const rect=windowBox.getBoundingClientRect()
    zoom(e.deltaY>0?.9:1.11,e.clientX-rect.left,e.clientY-rect.top)
  }
  return {fit,zoom,move:(dx:number,dy:number)=>{x+=dx;y+=dy;draw()},unit:()=>z}
}
