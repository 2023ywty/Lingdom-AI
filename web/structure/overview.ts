import {icon,type Icon} from '../marks'
import {esc,opt} from '../ui'
import {base,origin,parent,type Model} from './model'
import './overview.css'

// Labels here describe the implementation. The original definitions always come from the observed spirit.
const groups:[string,string,[string,Icon,string,string?][]][]=[
  ['gold','诞生与自我',[
    ['原点','lotus','诞生时封存，启蒙首轮带入',origin],
    ['自我','person','每次请求都带入正文','自我.md'],
    ['意象','stars','共用世界意象，各自补充','意象'],
    ['脉络','nodes','由所有索引构成'],
    ['启蒙','play','诞生时的第一段思维','思维/启蒙']]],
  ['lilac','经历与认识',[
    ['经历','clock','行动结束时保存的详细记录','经历'],
    ['印象','book','对事件的摘要，可选入心中','印象'],
    ['见闻','eye','从外界感知到的信息','见闻'],
    ['认识','nodes','对事物的理解与判断','认识'],
    ['念头','stars','任意形式的想法'],
    ['记忆','person','灵能够认识到的自己']]],
  ['mint','思维与行动',[
    ['思维','pulse','一段会话，可与其他思维并存','思维'],
    ['心中','book','自主选取的上下文','/心中.json'],
    ['思绪','tree','从 a00 到 z99 排列'],
    ['构思','settings','自主取舍、组织上下文'],
    ['脑海','aperture','每段思维保留最新一份','/脑海.json'],
    ['行动','play','一次行动可包含多次思考'],
    ['思考','pulse','按轮查看请求与回执','/思考']]],
  ['blue','联系与创造',[
    ['关系','link','与其他存在的关联','关系'],
    ['往来','mail','信件与消息历史','往来'],
    ['能力','settings','掌握的工具与技能','能力'],
    ['造物','box','工程、作品与程序','造物'],
    ['算力','pulse','可支配的计算资源','算力.md']]]
]

// Fine radial strokes echo the three leaves in the site's sigil.
function seal(){
  const repeat=(count:number,step:number,path:string)=>Array.from({length:count},(_,i)=>
    '<path transform="rotate('+((i-(count-1)/2)*step)+')" d="'+path+'"/>').join('')
  return `<svg class="seal" viewBox="-145 -145 290 290" aria-hidden="true" fill="none" stroke="currentColor">
    <defs>
      <radialGradient id="aura"><stop stop-color="#70f9d5" stop-opacity=".18"/><stop offset=".77" stop-color="#389b9a" stop-opacity=".08"/><stop offset="1" stop-color="#389b9a" stop-opacity="0"/></radialGradient>
      <linearGradient id="petal" x1="0" y1="0" x2="0.3" y2="1"><stop stop-color="#b6ffe7" stop-opacity=".28"/><stop offset="1" stop-color="#42c0b6" stop-opacity="0"/></linearGradient>
    </defs>
    <circle r="140" fill="url(#aura)" stroke="none"/>
    <g opacity=".35" stroke-width=".65">
      <circle r="121" stroke-dasharray="1 5"/><circle r="109"/><circle r="88" stroke-dasharray="15 5 1 5"/>
      ${repeat(96,3.75,'M0 112v4')}${repeat(12,30,'M0 109v11')}
    </g>
    <g stroke="#ebcd92" stroke-width=".95">${repeat(4,90,'M79 79l8 3 4 9-9-4Z')}
      <path d="M0-132l3 11-3 9-3-9ZM0 132l3-11-3-9-3 9Z" fill="#ffdfac"/>
      <circle r="101" stroke-dasharray="40 240 60 140" opacity=".8"/>
    </g>
    <g transform="translate(0 53)" stroke-width="1">
      <g opacity=".43">${repeat(9,19,'M0 0Q-33-31 0-105Q33-31 0 0Z')}</g>
      <g stroke-width="1.5" fill="url(#petal)">${repeat(3,39,'M0 1C-37-47-10-66 0-118C10-66 37-47 0 1Z')}</g>
      <path d="M-70 10Q0 4 70 10M-49 17H49M-15 24H15" opacity=".6"/>
      <path d="M0-89Q2-61 16-57Q2-53 0-25Q-2-53-16-57Q-2-61 0-89Z" fill="#e3fff4" stroke-width=".5"/>
    </g>
  </svg>`
}
const emblem=seal()
// Each mark is a shortcut to the same item on a wing. Keep the visible list
// as the primary keyboard path, with a matching highlight in either direction.
export function orbit(board:HTMLElement){
  const hub=board.querySelector<HTMLElement>('.emblem')!
  const ring=document.createElement('div')
  ring.className='orbit-guide'
  hub.replaceWith(ring)
  ring.append(hub)
  board.querySelectorAll<HTMLElement>('.wing section').forEach((section,i)=>{
    const rows=section.querySelectorAll<HTMLButtonElement>('.idea button:first-child')
    rows.forEach((row,j)=>{
      const theta=(i<2?-1:1)*Math.PI/180*(10+(i%2)*84+76*(j+.5)/rows.length)
      const dot=document.createElement('button')
      dot.tabIndex=-1
      dot.title=row.querySelector('b')!.textContent!
      dot.setAttribute('aria-label',dot.title)
      dot.dataset.dot=row.dataset.open
      dot.dataset.color=section.dataset.color
      dot.style.left=50+48*Math.sin(theta)+'%'
      dot.style.top=50-48*Math.cos(theta)+'%'
      const light=(active:boolean)=>{row.classList.toggle('pointed',active);dot.classList.toggle('pointed',active)}
      for(const item of [row,dot]){
        item.onpointerenter=item.onfocus=()=>light(true)
        item.onpointerleave=item.onblur=()=>light(false)
      }
      ring.append(dot)
    })
  })
}
export function overview(m:Model,mind:string){
  const link=(path:string,label:string,mark:Icon)=>'<button data-open="'+esc(path)+'">'+icon(mark,16)+label+'</button>'
  const group=([tone,heading,rows]:typeof groups[number])=>'<section data-color="'+tone+'"><h2>'+heading+'</h2>'+
    rows.map(([word,mark,hint,ref])=>{
      if(word==='思考'&&m.terms[word])hint=esc(m.terms[word])
      if(m.stage&&word==='原点')hint=m.office?'入场时不自动带入':'按启蒙状态决定是否带入'
      if(m.stage&&word==='往来')hint='本场来信另存于剧场信件库'
      if(m.stage&&word==='意象')hint='入场时保留的意象原件'
      const path=ref?.startsWith('/')?mind+ref:ref
      const file=path&&m.byPath.get(path)
      const target=word==='脉络'?'<button data-view="nodes" title="查看脉络结构" aria-label="查看脉络结构">'+icon('nodes',15)+'</button>':
        file&&!file.virtual?'<button data-open="'+esc(path)+'" title="打开 '+esc(path)+'" aria-label="打开 '+esc(path)+'">'+icon(file.dir?'folder':'paper',15)+'</button>':''
      return '<div class="idea"><button data-open="@'+word+'" title="'+esc(m.terms[word])+'">'+icon(mark,17)+'<b>'+word+'</b><span>'+hint+'</span></button>'+target+'</div>'
    }).join('')+'</section>'
  const outputs=m.items.filter(i=>!i.dir&&/^思维\/[^/]+\/思考\/[^/]+\.json$/.test(i.path))
  const counts=new Map<string,number>()
  for(const i of outputs){
    const key=parent(parent(i.path))
    counts.set(key,1+(counts.get(key)??0))
  }
  const thoughts=m.thoughts.map(i=>i.path).sort((a,b)=>Number(b==='思维/启蒙')-Number(a==='思维/启蒙'))
  const choice=thoughts.length?'<label>查看思维<select id="thought" aria-label="查看思维" title="'+esc(mind)+'">'+thoughts.map(p=>
    opt(p,(m.alias(p)||base(p).slice(-10))+'　'+(counts.get(p)??0)+' 次思考',p===mind)).join('')+'</select></label>':''
  const action=m.records.get(mind)
  const trace=action?'<button data-trace="'+esc(action.id)+'" title="打开这次收信的行动实录">'+icon('clock',15)+'实录</button>':''
  const number=(n:number,text:string)=>'<button data-open="@'+text+'"><strong>'+n+'</strong>'+text+'</button>'
  const center='<div class="portrait"><button class="emblem" data-open="'+origin+'" title="打开原点">'+emblem+'</button>'+
    '<h2>'+esc(m.name==='默认'?'默认灵':m.name)+'</h2><div class="totals" title="按当前目录统计">'+number(thoughts.length,'思维')+number(outputs.length,'思考')+number(m.children('经历').filter(i=>i.dir).length,'经历')+'</div>'+
    '<div class="originals">'+link(origin,'原点','lotus')+link(m.images,'世界意象','book')+'</div>'+
    '<div class="per-mind">'+choice+'<div>'+(['心中.json','脑海.json','思考'].map(f=>{
      const p=mind+'/'+f
      return m.byPath.has(p)?link(p,f.split('.')[0],f==='思考'?'folder':'paper'):''
    }).join(''))+trace+'</div></div></div>'
  return '<div class="overview">'+center+'<div class="wing">'+group(groups[0])+group(groups[1])+'</div><div class="wing">'+group(groups[2])+group(groups[3])+'</div></div>'
}
