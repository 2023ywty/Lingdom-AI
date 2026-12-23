import type {domainStructure} from '../../server/structure'
import {icon,type Icon} from '../marks'
import {esc} from '../ui'
import type {Model} from './model'
import './domain.css'

export type Domain=ReturnType<typeof domainStructure>
export const entry='域.md'
export const lifecycle='一片域怎样延续',example='用两个灵的实验读一次结构'
type Topic=[path:string,name:string,mark:Icon,hint:string,chapter:string]
const groups:[string,string,Topic[]][]=[
  ['gold','孕育与意象',[
    ['种子.md','种子','lotus','最初的构想、孕育者与开辟条件',lifecycle],
    ['世界意象.md','世界意象','stars','共同世界的基本概念','意象与脉络'],
    ['意象/意象.md','意象','book','这片域自己的意象','意象与脉络']]],
  ['mint','时空与历史',[
    ['地图.md','地图','nodes','空间、事物与相互联系','空间与时序'],
    ['空间','空间','box','可交互的范围与共同现场','空间与时序'],
    ['时序.md','时序','clock','同时、先后、生效与可见','空间与时序'],
    ['事项','事项','paper','将来有条件发生的事','事项、事件与历史'],
    ['历史/事件','事件','pulse','已经发生的事与实际影响','事项、事件与历史'],
    ['历史/阶段','历史阶段','cycle','一段历史的开始、变化与结束',lifecycle]]],
  ['lilac','天道与法则',[
    ['天道.md','天道','aperture','任职者、职责与历次交接','天道、天意与法则'],
    ['天意.md','天意','stars','目标或方向','天道、天意与法则'],
    ['法则','法则','settings','在何种情形下会发生什么','天道、天意与法则'],
    ['约束','约束','stop','事前阻止与事后承担的代价','天道、天意与法则'],
    ['权限','权限','eye','谁能以何种身份做什么','天道、天意与法则']]],
  ['blue','算力与关系',[
    ['算力.md','算力','pulse','本域账户与专项支持','算力与关系'],
    ['关系/灵.md','灵','person','在此诞生、身处或访问','算力与关系'],
    ['关系/域.md','域与域','network','衍化、包含与管辖','算力与关系'],
    ['关系/造物.md','造物','box','关联的作品、工程与版本','算力与关系'],
    ['关系/外界.md','外界','link','现实设备、软件与服务','算力与关系']]]
]
const topics=new Map(groups.flatMap(([tone,,rows])=>rows.map(([path,name,mark,hint,chapter])=>
  [path,{name,mark,hint,chapter,tone}] as const)))
topics.set(entry,{name:'域',mark:'aperture',hint:'名字、当前状态、所在阶段与脉络',chapter:'世界里有什么',tone:'gold'})
export const topic=(path:string)=>topics.get(path)
export function chapters(guide:string){
  const notes:Record<string,string>=Object.create(null)
  for(const section of guide.replaceAll('\r','').split(/^#{2,3} /m).slice(1)){
    const [heading,...lines]=section.split('\n')
    if(heading==='一片域的内部')continue
    notes[heading]=lines.join('\n').replace(/\x60{3}mermaid[\s\S]*?\x60{3}/g,'')
      .replace(/\[([^\]]+)\]\([^)]+\)/g,'$1').trim()
  }
  return notes
}

// A graticule and two tilted orbits distinguish a domain from the spirit's lotus.
const globe=`<svg class="seal" viewBox="-152 -152 304 304" fill="none" stroke="currentColor" aria-hidden="true">
  <defs><radialGradient id="sea" cx=".35" cy=".28" r=".74"><stop stop-color="#256265"/><stop offset=".72" stop-color="#0a2d3b"/><stop offset="1" stop-color="#0b1929"/></radialGradient></defs>
  <circle r="132" stroke-dasharray="1 6" opacity=".5"/><circle r="115" opacity=".28"/>
  <g transform="rotate(-25)"><ellipse rx="147" ry="43" stroke="#edc78d"/>
    <circle r="86" fill="url(#sea)"/>
    <g opacity=".46" stroke-width=".9">
      <ellipse rx="32" ry="86"/><ellipse rx="65" ry="86"/><path d="M0 -86V86M-86 0H86"/>
      ${[30,58,77].map(y=>'<ellipse rx="'+Math.sqrt(86*86-y*y)+'" ry="'+y*.16+'" cy="'+y+'"/><ellipse rx="'+Math.sqrt(86*86-y*y)+'" ry="'+y*.16+'" cy="-'+y+'"/>').join('')}
    </g>
    <path d="M-147 0a147 43 0 0 0 294 0" stroke="#f7d79b" stroke-width="1.7"/>
    <circle cx="-102" cy="31" r="4" fill="#f7d79b" stroke="none"/>
  </g>
  <path d="M-51-27L-14 8 34-45 56 16-14 8-26 54" stroke="#d3fff5" opacity=".8"/>
  ${[[-51,-27],[-14,8],[34,-45],[56,16],[-26,54],[97,-63],[-97,63]].map(([x,y])=>'<circle cx="'+x+'" cy="'+y+'" r="3" fill="#e6fff6"/>').join('')}
  <path d="M0 -147l3 14-3 9-3-9zM0 147l3-14-3-9-3 9z" fill="#ffe1a4" stroke="none"/>
</svg>`
export function domainOverview(m:Model){
  const wing=([tone,title,rows]:typeof groups[number])=>'<section data-color="'+tone+'"><h2>'+title+'</h2>'+
    rows.map(([path,name,mark,hint])=>'<div class="idea"><button data-open="'+path+'">'+icon(mark,18)+'<b>'+name+'</b><span>'+hint+'</span>'+
      icon(m.byPath.get(path)?.dir?'folder':'paper',15)+'</button></div>').join('')+'</section>'
  return `<div class="overview domain-map">
    <div class="portrait">
      <button class="emblem" data-open="域.md" title="打开域的脉络">${globe}</button>
      <h2>默认域</h2><div class="totals">一片域延续共同发生的事</div>
      <div class="originals"><button data-open="域.md">${icon('book',16)}域的脉络</button><button data-view="world">${icon('nodes',16)}共同世界</button></div>
      <div class="per-mind"><div><button data-open="@${example}">双灵示例</button>·<button data-open="@仍留给羽的设计">待定设计</button></div></div>
    </div>
    <div class="wing">${wing(groups[0])}${wing(groups[1])}</div>
    <div class="wing">${wing(groups[2])}${wing(groups[3])}</div>
  </div>`
}

export function domainFlow(width:number,height:number){
  const w=Math.min(1080,Math.max(590,width)),h=Math.min(680,Math.max(480,height-12))
  const a=w*.32,b=w*.78,y=h/10,tall=Math.min(76,1.26*y),half=w*.16
  const head=tall/2
  const node=(x:number,row:number,word:string,sub:string,path:string,tone='mint')=>
    '<button class="step" data-open="'+esc(path)+'" data-color="'+tone+'" style="left:'+x+'px;top:'+row*y+'px;width:'+2*half+'px;height:'+tall+'px"><span>'+word+'</span><small>'+sub+'</small></button>'
  const edge=(route:string,d:string,conditional=false)=>'<path data-route="'+esc(route)+'" class="edge'+(conditional?' return':'')+'" d="'+d+'" marker-end="url(#'+(conditional?'phase':'arrow')+')"/>'
  const vertical=(row:number,route:string)=>edge(route,'M'+a+' '+(row*y+head)+'V'+((row+2)*y-head-3))
  const across=(row:number)=>'M'+(a+half)+' '+row*y+'H'+(b-half-3)
  const note=(x:number,row:number,text:string)=>'<span class="flow-note" style="left:'+x+'px;top:'+row*y+'px">'+text+'</span>'
  return {w,h,html:`<svg class="lines" width="${w}" height="${h}" aria-hidden="true">
    <defs>${['arrow','phase'].map((id,i)=>'<marker id="'+id+'" orient="auto" markerUnits="userSpaceOnUse" markerWidth="8" markerHeight="8" refX="6" refY="4"><path d="M1 1L6 4 1 7" fill="none" stroke="'+(i?'#9bbcea':'#97dfd0')+'"/></marker>').join('')}</defs>
    ${vertical(1,'种子.md|天道.md')+vertical(3,'天道.md|域.md')+vertical(5,'域.md|历史/事件')}
    ${edge('历史/事件|@'+lifecycle,across(7),true)+edge('历史/事件|@'+lifecycle,'M'+b+' '+(7*y-head)+'V'+6*y+'H'+(a+half*.7)+'V'+(7*y-head-3),true)}
    ${edge('历史/事件|历史/阶段','M'+a+' '+(7*y+head)+'V'+(9*y-head-3),true)}
    ${edge('历史/事件|@'+lifecycle,'M'+(a-half)+' '+7*y+'H'+w*.06+'V'+6*y+'H'+(a-half*.7)+'V'+(7*y-head-3),true)}
  </svg>`+
    node(a,1,'构想与孕育','羽或已有的域发起','种子.md','gold')+
    node(a,3,'种子','天道诞生，参与探索','天道.md','gold')+
    node(a,5,'开辟','相对完备并获得授权','域.md')+
    node(a,7,'持续运行','当地时序与共同事件','历史/事件')+
    node(b,7,'封存','保留身份和历史','@'+lifecycle,'blue')+
    node(a,9,'终结','羽逐次亲自确认','历史/阶段','lilac')+
    note(b,6,'重开 · 同一片域')+
    '<button class="flow-note" data-open="@'+lifecycle+'" style="left:'+w*.105+'px;top:'+y*6+'px">阶段更替</button>'+
    '<div class="continuity" style="left:'+(b-half)+'px;top:'+y+'px;width:'+2*half+'px"><b>什么会延续</b>'+
    '<button data-open="天道.md">天道交接<span>域的历史与法则</span></button>'+
    '<button data-open="历史/阶段">封存后重开<span>同一片域</span></button>'+
    '<button data-open="关系/域.md">终结后重新开辟<span>一片新域</span></button></div>'}
}

// Same relationships as the opening diagram in 设计记录/域的结构.md.
export function worldGraph(){
  const w=1060,h=622
  const point=(x:number,y:number,label:string,path:string,tone:string,mark:Icon)=>
    '<button class="world-point" data-open="'+path+'" data-color="'+tone+'" style="left:'+x+'px;top:'+y+'px">'+icon(mark,20)+label+'</button>'
  const edge=(route:string,d:string,both=false)=>'<path data-route="'+esc(route)+'" class="edge" d="'+d+'" marker-end="url(#end)"'+(both?' marker-start="url(#end)"':'')+'/>'
  const caption=(x:number,y:number,s:string)=>'<span class="flow-note" style="left:'+x+'px;top:'+y+'px">'+s+'</span>'
  return {w,h,html:`<svg class="lines" width="1060" height="622" aria-hidden="true">
    <defs><marker id="end" orient="auto-start-reverse" markerWidth="9" markerHeight="9" refX="7" refY="4"><path d="M1 1L7 4 1 7" fill="none" stroke="#93daca"/></marker></defs>
    ${edge('@世界里有什么|@天道、天意与法则','M120 75V147')+edge('@天道、天意与法则|域.md','M120 210V280Q120 304 144 304H434')}
    ${edge('@'+lifecycle+'|种子.md','M530 75V147')+edge('种子.md|域.md','M530 209V271')}
    ${edge('域.md|天道.md','M626 292Q720 235 844 292')+edge('域.md|天道.md','M844 316Q720 373 626 316')}
    ${edge('域.md|关系/域.md','M597 271Q703 100 844 100')}
    ${edge('域.md|关系/灵.md','M478 337L218 427',true)+edge('关系/灵.md|@算力与关系','M180 493L462 546',true)}
    ${edge('域.md|关系/造物.md','M582 337L842 427',true)+edge('关系/造物.md|@算力与关系','M880 493L598 546',true)}
    </svg>`+
    point(120,45,'羽','@世界里有什么','gold','stars')+point(120,179,'全局法则','@天道、天意与法则','gold','settings')+
    point(530,45,'羽或已有的域','@'+lifecycle,'gold','nodes')+point(530,179,'种子','种子.md','mint','lotus')+
    point(530,304,'一片域','域.md','mint','aperture')+point(940,304,'天道','天道.md','lilac','eye')+
    point(940,100,'所含的域','关系/域.md','blue','network')+
    point(180,460,'灵','关系/灵.md','blue','person')+point(880,460,'造物','关系/造物.md','blue','box')+
    point(530,578,'另一片域','@算力与关系','mint','aperture')+
    caption(120,111,'制定与修改')+caption(270,304,'在适用范围内生效')+
    caption(530,111,'孕育')+caption(530,240,'相对完备并获授权')+
    caption(737,264,'当地法则也约束')+caption(737,345,'任期内治理')+
    caption(703,153,'可以包含')+caption(350,382,'身处、访问或离开')+
    caption(710,382,'关联')+caption(315,518,'可同时身处')+caption(752,518,'可采用同一造物的另一版本')}
}
