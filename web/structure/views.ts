import {esc} from '../ui'
import {icon,type Icon} from '../marks'
import {type Model,origin,images,base,accent,glyph,route,steps} from './model'

export function tool(cmd:string,label:string,mark:Icon,visible=false){
  return '<button data-cmd="'+cmd+'" title="'+label+'" aria-label="'+label+'">'+icon(mark,16)+(visible?label:'')+'</button>'
}
export const attr=(path:string)=>' data-open="'+esc(path)+'" data-color="'+accent(path)+'"'
const pos=(x:number,y:number)=>'left:'+x+'px;top:'+y+'px'
const svg=(w:number,h:number,body:string)=>'<svg class="lines" aria-hidden="true" width="'+w+'" height="'+h+'">'+body+'</svg>'
export function tree(m:Model,closed:Set<string>){
  const order=[origin,images.split('/')[0],...m.byPath.get(origin)!.links.map(l=>l.target)]
  function rows(root:string,depth:number):string{
    const children=m.children(root)
    if(!depth)children.sort((a,b)=>(order.indexOf(a.path)+1||999)-(order.indexOf(b.path)+1||999))
    return children.map(({path:p,virtual,dir})=>{
      const count=dir?m.children(p).filter(c=>!c.virtual).length:0
      const folder=dir&&m.children(p).length>0
      const expand=folder&&!closed.has(p)
      const label=virtual?'尚未生成':dir?(count?count+' 项':'空目录'):p.endsWith('.json')?'JSON':'Markdown'
      return '<div class="branch'+(virtual?' future':'')+'" style="--level:'+depth+'">'+
        (folder?'<button data-fold="'+esc(p)+'" aria-expanded="'+expand+'" title="展开或折叠">'+icon(expand?'down':'chevron',19)+'</button>':'<i></i>')+
        '<button'+attr(p)+' title="'+esc(p)+'">'+icon(dir?'folder':'paper',17)+'<span>'+esc(base(p))+'</span><small>'+esc(m.meaning(p))+'</small><em>'+label+'</em></button></div>'+
        (expand?rows(p,depth+1):'')
    }).join('')
  }
  return '<div class="tree"><div class="branch root">'+icon('lotus',19)+esc(m.name==='默认'?'默认灵':m.name)+'</div>'+rows('',0)+'</div>'
}

// One hop from the focused document. Re-centering exposes deeper references.
export function neighbours(m:Model,root:string){
  const out=new Set(m.byPath.get(root)?.links.map(l=>l.target))
  const incoming=m.items.filter(i=>i.links.some(l=>l.target===root)).map(i=>i.path)
  return [...new Set([...out,...incoming])].filter(p=>p!==root&&m.byPath.has(p)).map(path=>({path,incoming:!out.has(path)}))
}
export function graph(m:Model,root:string,width:number,height:number){
  const links=neighbours(m,root)
  const half=Math.ceil(links.length/2)
  const compact=width<860
  const w=Math.max(430,Math.min(width,1480)),h=Math.max(460,Math.min(height,1000),half*58+20)
  const cx=w/2,cy=h/2
  const ry=Math.min(h*.421,w*.56+80),rx=Math.min(w*(compact ? .292 : .305),ry*1.48)
  let lines='',nodes=''
  for(const f of [.41,.74,1]){
    lines+='<ellipse class="orbit" cx="'+cx+'" cy="'+cy+'" rx="'+rx*f+'" ry="'+ry*f+'"/>'
  }
  links.forEach(({path,incoming},i)=>{
    const side=i<half?1:-1
    const count=side>0?half:links.length-half
    const t=count===1?0:(i%half/(count-1)-.5)*1.96
    const dy=t*ry,dx=side*rx*Math.sqrt(1-t*t*.69)
    const x=cx+dx,y=cy+dy
    const a=side*t*.95
    const line='M'+cx+' '+cy+' Q'+(cx+dx*.54-dy*.14*a)+' '+(cy+dy*.51+dx*.14*a)+' '+x+' '+y
    lines+='<g data-color="'+accent(path)+'" data-edge="'+esc(path)+'"><path d="'+line+'"'+(incoming?' stroke-dasharray="5 6"':'')+'/>'+
      '<circle r="2.3" cx="'+(cx+dx*.52-dy*.07*a)+'" cy="'+(cy+dy*.505+dx*.07*a)+'"/></g>'
    const label=m.label(path)
    nodes+='<button class="sat '+(side<0?'west':'east')+'"'+attr(path)+' style="'+pos(x,y)+';--label:'+Math.min(178,cx-Math.abs(dx)-55)+'px" title="'+esc((incoming?'引用当前文档 · ':'')+path+' · '+m.meaning(path))+'">'+
      '<i>'+icon(glyph(path),compact?16:20)+'</i><span>'+esc(label)+'<small>'+esc(m.meaning(path)||path)+'</small></span></button>'
  })
  const center='<button class="core"'+attr(root)+' style="'+pos(cx,cy)+'" title="打开 '+esc(root)+'"><i>'+icon(glyph(root),compact?26:36)+'</i><b>'+esc(m.label(root))+'</b></button>'
  return {w,h,html:svg(w,h,lines)+nodes+center}
}

export function flow(m:Model,width:number,height:number){
  const w=Math.max(470,Math.min(width,1220)),h=Math.max(530,Math.min(height,870))
  const dx=w*.305,dy=h*.236,cx=w/2,cy=h/2
  const coords=[[0,0],[1,0],[2,0],[2,1],[1,1],[0,1],[0,2],[1,2],[2,2],[1,3],[0,3]]
  const card=Math.min(dx*.79,228),tall=Math.min(dy*.66,88)
  const points=coords.map(([x,y])=>[cx+(x-1)*dx,cy+(y-1.5)*dy])
  const arrow='<defs><marker id="tip" orient="auto" markerWidth="8" markerHeight="8" refX="6" refY="4"><path d="M0 1L6 4L0 7" fill="none" stroke="#74b8b1"/></marker></defs>'
  const edge=(i:number,j:number)=>{
    const [a,b]=points[i],[x,y]=points[j],sx=Math.sign(x-a),sy=Math.sign(y-b)
    return '<path class="edge" marker-end="url(#tip)" d="M'+(a+sx*card/2)+' '+(b+sy*tall/2)+' L'+(x-sx*(card/2+4))+' '+(y-sy*(tall/2+4))+'"/>'
  }
  const lines=arrow+Array.from({length:8},(_,i)=>edge(i,i+1)).join('')+edge(7,9)+edge(9,10)+
    '<path class="edge return" marker-end="url(#tip)" d="M'+points[8][0]+' '+(points[8][1]-tall/2)+' V'+(points[3][1]+tall/2+4)+'"/>'
  const nodes=route.map((key,i)=>{
    const virtual=['心中','脑海'].includes(key)&&!m.related(key).some(item=>!item.virtual)
    return '<button class="step'+(virtual?' future':'')+'"'+attr('@'+key)+' style="'+pos(points[i][0],points[i][1])+';width:'+card+'px;height:'+tall+'px">'+
      '<span>'+icon(glyph(key),17)+key+'</span><small>'+steps[key][0]+'</small></button>'
  }).join('')
  const note='<div class="flow-note" style="'+pos(...points[8] as [number,number])+';margin-top:'+dy+'px">工具结果可进入下一轮<br>交接仅在行动结束时判断</div>'
  return {w,h,html:svg(w,h,lines)+nodes+note}
}
