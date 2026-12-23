import {esc} from '../ui'
import {icon,type Icon} from '../marks'
import {type Model,images,parent,base,accent,glyph,steps} from './model'
import './diagrams.css'
import {topic} from './domain'

export function tool(cmd:string,label:string,mark:Icon,visible=false){
  return '<button data-cmd="'+cmd+'" title="'+label+'" aria-label="'+label+'">'+icon(mark,16)+(visible?label:'')+'</button>'
}
export const attr=(path:string)=>' data-open="'+esc(path)+'" data-color="'+accent(path)+'"'
const pos=(x:number,y:number)=>'left:'+x+'px;top:'+y+'px'
const svg=(w:number,h:number,body:string)=>'<svg class="lines" aria-hidden="true" width="'+w+'" height="'+h+'">'+body+'</svg>'
export function tree(m:Model,closed:Set<string>){
  const order=[m.home,...(m.notes?[]:[images.split('/')[0]]),...m.byPath.get(m.home)!.links.map(l=>l.target.split('/')[0])]
  const children=new Map<string,Model['items']>()
  for(const item of m.items){
    if(m.notes&&item.path===m.images)continue
    const p=parent(item.path)
    if(!children.has(p))children.set(p,[])
    children.get(p)!.push(item)
  }
  function rows(root:string,depth:number):string{
    const items=children.get(root)??[]
    if(!depth)items.sort((a,b)=>(order.indexOf(a.path)+1||999)-(order.indexOf(b.path)+1||999))
    return items.map(({path:p,virtual,dir})=>{
      const contents=children.get(p)??[]
      const count=contents.filter(c=>!c.virtual).length
      const folder=dir&&contents.length>0
      const expand=folder&&!closed.has(p)
      const label=virtual?'尚未生成':dir?(count?count+' 项':'空目录'):p.endsWith('.md')?'Markdown':p.endsWith('.json')?'JSON':p.endsWith('.jsonl')?'JSONL':'文本'
      return '<div class="branch'+(virtual?' future':'')+'" style="--level:'+depth+'">'+
        (folder?'<button data-fold="'+esc(p)+'" aria-expanded="'+expand+'" title="'+(expand?'折叠':'展开')+' '+esc(p)+'">'+icon(expand?'down':'chevron',20)+'</button>':'<i></i>')+
        '<button'+attr(p)+' title="'+esc(p)+'">'+icon(dir?'folder':'paper',17)+'<span>'+esc(m.alias(p)||base(p))+'</span><small>'+esc(m.meaning(p))+'</small><em>'+label+'</em></button></div>'+
        (expand?'<div class="twigs" style="--level:'+depth+'">'+rows(p,depth+1)+'</div>':'')
    }).join('')
  }
  return '<div class="tree"><div class="branch root">'+icon('lotus',19)+esc(m.name==='默认'?'默认灵':m.name)+'</div>'+rows('',0)+'</div>'
}

// One hop from the focused document. Re-centering exposes deeper references.
export function neighbours(m:Model,root:string){
  const out=new Set(m.byPath.get(root)?.links.map(l=>l.target))
  const incoming=new Set(m.items.filter(i=>i.links.some(l=>l.target===root)).map(i=>i.path))
  return [...new Set([...out,...incoming])].filter(p=>p!==root&&m.byPath.has(p)).map(path=>({path,out:out.has(path),in:incoming.has(path)}))
}
export function graph(m:Model,root:string,width:number,height:number,direction:'all'|'in'|'out'='all'){
  const links=neighbours(m,root).filter(l=>direction==='all'||l[direction])
  const half=Math.ceil(links.length/2)
  const compact=width<780
  const w=Math.max(354,Math.min(width,1480)),h=Math.max(430,Math.min(height,870),half*(compact?54:62)+34)
  const cx=w/2,cy=h/2
  const ry=Math.max((half-1)*27,Math.min(h*.421,w*.56+80)),rx=Math.min(w*.305,cx-(compact?108:162),ry*1.48)
  let lines='',nodes=''
  for(const f of [.41,.74,1]){
    lines+='<ellipse class="orbit" cx="'+cx+'" cy="'+cy+'" rx="'+rx*f+'" ry="'+ry*f+'"/>'
  }
  links.forEach(({path,out,in:incoming},i)=>{
    const side=i<half?1:-1
    const count=side>0?half:links.length-half
    const t=count===1?0:(i%half/(count-1)-.5)*1.96
    const dy=t*ry,dx=side*rx*Math.sqrt(1-t*t*.69)
    const x=cx+dx,y=cy+dy
    const a=side*t*.95
    const line='M'+cx+' '+cy+' Q'+(cx+dx*.54-dy*.14*a)+' '+(cy+dy*.51+dx*.14*a)+' '+x+' '+y
    const angle=Math.atan2(dy,dx)*180/Math.PI
    const arrow=(p:number,reverse=false)=>{
      const t=2*p*(1-p),x=cx+dx*(p*p+.54*t)-dy*.14*a*t,y=cy+dy*(p*p+.51*t)+dx*.14*a*t
      return '<path class="direction" transform="translate('+x+' '+y+') rotate('+(angle+(reverse?180:0))+')" d="M-3 -3L1 0L-3 3"/>'
    }
    lines+='<g data-color="'+accent(path)+'" data-edge="'+esc(path)+'"><path d="'+line+'"'+(!out?' stroke-dasharray="5 6"':'')+'/>'+
      (out?arrow(.68):'')+(incoming?arrow(out ? .52 : .68,true):'')+'</g>'
    const label=m.label(path),info=m.notes?topic(path):undefined
    nodes+='<button class="sat '+(side<0?'west':'east')+(compact&&w>=580?' annotated':'')+'"'+attr(path)+' style="'+pos(x,y)+';--label:'+Math.min(196,cx-Math.abs(dx)-(compact?41:55))+'px" title="'+esc((incoming?out?'双向引用 · ':'引用当前文档 · ':'指向 · ')+path+' · '+m.meaning(path))+'">'+
      '<i>'+icon(info?.mark??glyph(path),compact?16:20)+'</i><span>'+esc(label)+'<small>'+esc(m.meaning(path)||path)+'</small></span></button>'
  })
  const center='<button class="core"'+attr(root)+' style="'+pos(cx,cy)+'" title="打开 '+esc(root)+'"><i>'+icon(glyph(root),compact?26:36)+'</i><b>'+esc(m.label(root))+'</b></button>'
  const empty='<p class="no-links">'+(direction==='all'?'未发现相邻索引':direction==='in'?'没有其他文件指向这里':'没有指向其他文件的索引')+'</p>'
  return {w,h,html:svg(w,h,lines)+nodes+center+(links.length?'':empty)}
}

// The center is one request. The tool loop and the handoff are conditional.
// The theater has a separate clock and its own temporary mail branches.
export function flow(m:Model,width:number,height:number){
  const w=Math.max(354,Math.min(width,1150)),h=Math.max(486,Math.min(height-6,804))
  const gap=w*.078,card=(w*.95-gap*2)/3,unit=m.stage?(h-32)/7:h/6,tall=Math.min(76,unit*.72)
  const cx=w/2,left=cx-card-gap,right=cx+card+gap,half=card/2,slim=card<172
  const y=(row:number)=>(row+.5)*unit+(row===6?32:0)
  const arrows=['main','optional'].map((type,i)=>
    '<marker id="tip-'+type+'" orient="auto" markerUnits="userSpaceOnUse" markerWidth="8" markerHeight="8" refX="6" refY="4"><path d="M1 1L6 4L1 7" fill="none" stroke="'+(i?'#9cb5e3':'#79b7b9')+'" stroke-width="1.4"/></marker>').join('')
  let lines='<defs>'+arrows+'</defs>'
  const edge=(route:string,d:string,optional=false)=>{
    lines+='<path data-route="@'+route.replaceAll('|','|@')+'" class="edge'+(optional?' return':'')+'" marker-end="url(#tip-'+(optional?'optional':'main')+')" d="'+d+'"/>'
  }
  const across=(route:string,a:number,b:number,row:number,optional=false)=>{
    const dx=Math.sign(b-a)
    edge(route,'M'+(a+dx*half)+' '+y(row)+'H'+(b-dx*(half+3)),optional)
  }
  across('触发|行动',left,cx,0)
  across(m.stage?'临时收信|行动':'收信|行动',right,cx,0)
  across('原点|自我|心中|思绪|拼装',left,cx,1)
  const main=['行动','拼装','脑海','推理','思考']
  for(let i=0;i<4;i++)edge(main[i]+'|'+main[i+1],'M'+cx+' '+(y(i)+tall/2)+'V'+(y(i+1)-tall/2-3))
  const top=y(2)-tall*.64,bottom=y(3)+tall*.64,r=10
  edge('思考|能力|构思','M'+(cx+half)+' '+y(4)+'H'+(right-r)+'q10 0 10 -10V'+(bottom+3),true)
  edge('能力|构思|拼装','M'+right+' '+top+'V'+(y(1)+r)+'q0 -10 -10 -10H'+(cx+half+3),true)
  // Both consumers read the completed action independently.
  const fork=unit*5
  edge('思考|经历','M'+cx+' '+(y(4)+tall/2)+'V'+fork+'H'+(left+5)+'q-5 0 -5 5V'+(y(5)-tall/2-2))
  if(!m.stage){
    edge('思考|交接','M'+cx+' '+fork+'V'+(y(5)-tall/2-2),true)
    across('交接|印象',cx,right,5,true)
  }else{
    across('往来|临时收信',left,cx,6)
    across('临时收信|思维',cx,right,6)
  }

  function step(key:string,hint:string,short:string,x?:number,row=0){
    const future=['心中','脑海'].includes(key)&&!m.related(key).some(item=>!item.virtual)
    const place=x===undefined?'':' style="'+pos(x,y(row))+'"'
    return '<button class="step'+(future?' future':'')+'"'+attr('@'+key)+place+' title="'+esc(steps[key]?.[0]??key)+' · '+esc(hint)+'">'+
      '<span>'+icon(glyph(key),slim?14:17)+key+'</span><small>'+esc(slim?short:hint)+'</small></button>'
  }
  const group=(x:number,start:number,end:number,heading:string,body:string)=>
    '<div class="lane" style="'+pos(x,start)+';height:'+(end-start)+'px"><b>'+heading+'</b>'+body+'</div>'
  const note=(row:number,text:string)=>'<div class="flow-note" style="'+pos(right,y(row))+'">'+text+'</div>'
  const nodes=
    step('触发',m.stage?'开幕或场内时点':'启蒙、试跑或到期事件',m.stage?'开幕或场内时点':'手动或刻度',left)+
    step('行动','一次行动可含多轮请求','可含多轮请求',cx)+
    (m.stage?step('临时收信','按时点与目标合并','合并来信',right):step('收信','主库 · 逐封开启思维','主库逐封收信',right))+
    group(left,y(1)-tall/2,y(4)+tall/2,'请求材料',
      (m.office?step('原点','办公室入场不自动带入','入场不自动带入'):step('原点','a00 · 启蒙首次请求','a00 启蒙首次'))+
      step('自我','a01 · 每次固定带入','a01 每次必带')+
      step('心中','按选择重读原件','自选原件')+
      (m.stage?step('思绪','场内事件另行组装','场内事件另组'):step('思绪','新事件默认排在 z99','事件默认 z99'))) +
    step('拼装','系统文字、工具与材料','系统与工具',cx,1)+
    step('脑海','请求前更新唯一快照','请求前更新',cx,2)+
    step('推理','Codex Core 流式请求','Codex Core',cx,3)+
    step('思考',m.terms['思考']||'按轮查看请求与回执','调用及返回',cx,4)+
    note(4,'调用工具时')+
    group(right,top,bottom,'工具与构思',
      step('能力','执行工具并记录结果','执行工具')+
      step('构思','可按需调整后续材料','自主调整材料'))+
    note(1,slim?'工具结果回填':'工具结果回填下一次请求')+
    step('经历','本体行动结束时保存','行动结束保存',left,5)+
    (m.stage?step('交接','本场不触发自动梳理','场内不自动梳理',cx,5)+step('印象','分支内可自行整理','可自行整理',right,5):
      step('交接','已启用梳理且有回执','启用且有回执',cx,5)+step('印象','梳理时可自主写入','可自行写入',right,5))+
    (m.stage?'<div class="stage-divider" style="top:'+(unit*6+16)+'px">小剧场 · 临时收信不参与印象梳理</div>'+
    step('往来','同一时点按目标合并','按目标合并',left,6)+
    step('临时收信','从母思维分出临时思维','从母思维分出',cx,6)+
    step('思维','目标思维接收判断与脉络','收到判断与脉络',right,6):'')
  const style='--card:'+card+'px;--tall:'+tall+'px'
  return {w,h,html:'<div class="pulse-chart'+(slim?' slim':'')+'" style="'+style+'">'+svg(w,h,lines)+nodes+'</div>'}
}
