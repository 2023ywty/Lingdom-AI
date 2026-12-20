import {esc} from '../ui'
import {icon} from '../marks'
import {reading} from '../reading'
import {attr,neighbours} from './views'
import {type Model,base,concept,glyph,steps,title,images,origin} from './model'
import {guide} from './articles'
import type {Plan} from '../../server/heart'
import type {Heart} from '../../server/store'
import './articles.css'

function documentText(m:Model,path:string,text:string){
  const refs=m.byPath.get(path)?.links??[]
  // Process links only in escaped text nodes, never as HTML or external navigation.
  const linked=(html:string)=>html.replace(/<pre>[\s\S]*?<\/pre>|<code>[\s\S]*?<\/code>|(?<!!)\[([^\]<>\n]+)\]\(([^)<>\n]+)\)/g,(full,label,href)=>{
    if(!href)return full
    const match=refs.find(l=>esc(l.href)===href)
    return match&&m.byPath.has(match.target)?'<button class="ref"'+attr(match.target)+'>'+label+'</button>':full
  })
  const source=text.split(/\r?\n/)
  if(source[0].trim()==='# '+title(path))source.shift()
  const rows:string[]=[],plain:string[]=[]
  const flush=()=>{
    const body=plain.splice(0).join('\n')
    if(body.trim())rows.push(linked(reading(body)))
  }
  let fenced=false
  for(let i=0;i<source.length;i++){
    const line=source[i]
    if(line.startsWith('```'))fenced=!fenced
    if(fenced||!line.trim().startsWith('|')||!/^\s*\|\s*:?-+/.test(source[i+1]??'')){plain.push(line);continue}
    flush()
    const cells=(s:string,tag:string)=>s.trim().replace(/^\||\|$/g,'').split('|').map((v,n)=>{
      const term=v.trim()
      const link=path===images&&!n&&tag==='td'&&Object.hasOwn(m.terms,term)
      const cell=link?'<button class="term-link" title="查看技术说明" data-term="'+esc(term)+'">'+esc(term)+'</button>':linked(esc(term))
      return '<'+tag+'>'+cell+'</'+tag+'>'
    }).join('')
    rows.push('<div class="table"><table><thead><tr>'+cells(line,'th')+'</tr></thead><tbody>')
    i++
    while(source[i+1]?.trim().startsWith('|')){
      rows.push('<tr>'+cells(source[++i],'td')+'</tr>')
      if(path===images&&source[i+1]===''&&source[i+2]?.startsWith('|')){
        rows.push('<tr aria-hidden="true" class="term-gap"><td colspan="2">&nbsp;</td></tr>')
        i++
      }
    }
    rows.push('</tbody></table></div>')
  }
  flush()
  return rows.join('')
}
const raw=(text:string)=>'<pre>'+esc(text)+'</pre>'
function source(m:Model,key:string){
  const src=m.code[key]
  if(!src?.line)return ''
  const code=src.text.split('\n').map((line,i)=>'<div><i>'+(src.line+i)+'</i><code>'+esc(line)+'</code></div>').join('')
  return '<details class="snippet"><summary>'+icon('terminal',15)+'关键源码 · '+esc(src.path)+' L'+src.line+'</summary><div>'+code+'</div></details>'
}
const jump=(key:string,label=key)=>'<button class="topic"'+attr('@'+key)+'>'+icon(glyph(key),14)+esc(label)+'</button>'
const topics=(keys:string[])=>'<div class="topics">'+keys.map(k=>jump(k)).join('')+'</div>'
const field=(name:string,value:string)=>'<div><dt>'+esc(name)+'</dt><dd>'+esc(value)+'</dd></div>'
const rows=(data:[string,string][])=>data.length?'<dl class="fields">'+data.map(([k,v])=>field(k,v)).join('')+'</dl>':''
function list(m:Model,paths:string[]){
  return paths.map(p=>{
    const row=m.byPath.get(p)!
    return '<button class="jump'+(row.virtual?' future':'')+'"'+attr(p)+' title="'+esc(p)+'">'+icon(row.dir?'folder':'paper',16)+
      '<span>'+esc(m.alias(p)||p)+'</span>'+(row.virtual?'<small>尚未生成</small>':'')+icon('chevron',14)+'</button>'
  }).join('')
}
function guidePage(m:Model,key:string,mind?:string){
  const info=guide(m,key,mind),meaning=m.terms[key]
  const quotation=meaning?'<blockquote class="term-quote"><button'+attr(images)+'>初始意象原文 '+icon('chevron',12)+'</button><div>'+esc(meaning)+'</div></blockquote>':''
  const scope=key==='临时收信'?'小剧场':key==='收信'?'主库':m.stage?'小剧场分支':'当前实现'
  const kind=['记忆','念头'].includes(key)?'抽象概念':scope
  const facts='<div class="guide-label">'+kind+'</div><h3>'+esc(info.title)+'</h3><p>'+esc(info.body)+'</p>'+rows(info.rows)
  const paths=info.paths
  const material=paths.length?'<h3>可对照的材料</h3>'+list(m,paths.slice(0,5))+
    (paths.length>5?'<button class="focus" data-view="tree">共 '+paths.length+' 处 · 查看文件结构</button>':''):''
  const operations=info.tools.length?'<details class="op-list"><summary>'+icon('settings',15)+'对应操作 · '+info.tools.length+'</summary>'+
    info.tools.map(t=>'<div>'+(t.topic===key?'<b>'+esc(t.title)+'</b>':jump(t.topic,t.title))+
      '<samp>'+esc(t.name)+'</samp><p>'+esc(t.description)+'</p></div>').join('')+'</details>':''
  const sources=info.sources.map(k=>source(m,k)).join('')
  const extra=key==='脉络'&&m.byPath.has(origin)?'<button class="focus" data-center="'+origin+'">'+icon('nodes',15)+'从原点查看脉络</button>':
    ['行动','脑海','思考','算力','能力','推理','拼装'].includes(key)?'<button class="focus" data-view="evidence">'+icon('open',15)+'查看行动实录</button>':''
  return quotation+'<div class="guide">'+facts+extra+material+'<h3>相关条目</h3>'+topics(info.see)+operations+sources+'</div>'
}

// Only a real file under the selected spirit can become a link. A recorded
// source may also be a response ID, a delivery or a path outside this library.
function reference(m:Model,path:string){
  return m.byPath.has(path)?'<button class="ref"'+attr(path)+'>'+esc(path)+'</button>':esc(path)
}
function heart(m:Model,value:{plan?:Plan,pending?:unknown[],completed?:unknown[]}){
  const refs=value.plan?.refs
  if(refs!=null&&!Array.isArray(refs))return ''
  const lines=(refs??[]).map((r,i)=>'<div><dt>'+esc(r?.slot)+'</dt><dd><small>#'+i+'</small> '+reference(m,r?.path)+'</dd></div>')
  const status=lines.length?'<dl class="fields selected-files">'+lines.join('')+'</dl>':'<p>尚未选入文档。每次请求仍固定带入自我。</p>'
  const state:[string,string][]=[]
  if(!m.stage)state.push(['新事件',value.plan?.events??'z99（默认）'])
  if(Array.isArray(value.pending))state.push(['待提醒',value.pending.length+' 条'])
  if(Array.isArray(value.completed))state.push(['待梳理',value.completed.length+' 段行动'])
  return '<h3>自主引用 · '+lines.length+'</h3>'+status+rows(state)
}
function brain(m:Model,value:Heart){
  if(!Array.isArray(value.parts))return ''
  const items=value.parts.slice(0,12).map((p,i)=>{
    const key=String(p?.key??'')
    const name=key.startsWith('心中/')?reference(m,p?.source):key==='tool'?'起始能力':
      key.startsWith('stage/')?'剧场现场':key.startsWith('call/')?'工具调用与回执':esc(key)
    return '<div title="'+esc(key)+'"><dt>'+String(i+1).padStart(2,'0')+'</dt><dd>'+name+'</dd></div>'
  })
  return rows([['模型',[value.model,value.effort].filter(Boolean).join(' · ')||'未记录']])+
    '<h3>材料顺序 · '+value.parts.length+' 组</h3><dl class="fields selected-files">'+items.join('')+'</dl>'+
    (value.parts.length>12?'<p class="where">前 12 组如上，其余见完整记录。</p>':'')
}
function structured(m:Model,path:string,text:string){
  let value
  try{value=JSON.parse(text)}catch{return raw(text)}
  let note=''
  if(value&&typeof value==='object'&&!Array.isArray(value)){
    if(concept(path)==='心中')note=heart(m,value)
    if(concept(path)==='脑海')note=brain(m,value)
  }
  if(concept(path)==='脑海'&&value===null)return '<p>脑海为空，还没有保存过请求。</p>'+raw('null')
  return note+(note?'<h3>完整记录</h3>':'')+raw(JSON.stringify(value,null,2))
}
function beside(m:Model,path:string){
  const mind=path.startsWith('思维/')?path.split('/').slice(0,2).join('/'):''
  const choices=path===origin?[images,'自我.md','思维/启蒙']:
    path===images?[origin,'意象/意象.md']:mind?['心中.json','脑海.json','思考'].map(f=>mind+'/'+f):[]
  return choices.filter(p=>p!==path&&m.byPath.has(p)).map(p=>'<button class="topic"'+attr(p)+'>'+icon(glyph(p),14)+esc(title(p))+'</button>').join('')
}
export function article(m:Model,path:string,text?:string,mind?:string){
  const step=path.startsWith('@'),key=concept(path),item=m.byPath.get(path)
  const name=step?title(path):m.label(path)
  const kind=step?m.terms[key]?'意象解读':'运行说明':item?.virtual?'尚未生成':item?.dir?'目录':path.endsWith('.json')?'JSON':path.endsWith('.jsonl')?'JSONL':path.endsWith('.txt')?'文本':'Markdown'
  const head='<div class="kicker">'+icon(glyph(path),17)+esc(kind)+'</div><h2>'+esc(name)+'</h2>'
  if(step)return head+guidePage(m,key,mind)
  const target=Object.hasOwn(steps,key)?key:'文档'
  const links='<div class="topics">'+jump(target,target+' · 说明')+beside(m,path)+'</div>'
  if(item?.virtual)return head+'<p>当前目录中还没有这份文件。虚线标记预留位置。</p>'+links
  const index=neighbours(m,path).length?'<button class="focus" data-center="'+esc(path)+'">'+icon('nodes',16)+'以此为中心查看脉络</button>':''
  if(item?.dir){
    const children=m.children(path)
    const count=children.filter(c=>!c.virtual).length
    return head+'<p>'+esc(guide(m,target).body)+'</p>'+links+
      '<h3>'+(count?'目录内容 · '+count:'目录为空')+'</h3>'+list(m,children.map(c=>c.path))+index
  }
  if(text===undefined)return head+'<p>正在读取原件…</p>'
  let body=''
  if(path.endsWith('.json'))body=structured(m,path,text)
  else if(path.startsWith('经历/'))body=raw(text)
  else body=documentText(m,path,text)
  if(path===images)body='<p class="where">点击意象名称，查看本版实现、关联材料与源码。</p>'+body
  if(!body)body='<p class="where">'+(text.trim()?'原件只有标题。':'这份文件目前为空。')+'</p>'
  return head+links+body+index
}
