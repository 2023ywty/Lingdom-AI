import {esc,n} from '../ui'
import {documentBody} from '../reading'
import {changes,textOf,type Material} from './trace'
import {inspectItem} from './inspect'
import type {Request} from '../../server/store.ts'
export const tabs={read:'正文',raw:'原文',diff:'变化',json:'JSON'}
export type View=keyof typeof tabs
export function payload(r:Request){return JSON.stringify({base:r.base,input:r.input},null,2)}
const value=(p:Material)=>p.base??textOf(p.items)
function card(p:Material,original?:Material,removed=false,formatted=false){
  const role=p.kind==='system'?'base':p.kind==='tool'?'additional_tools':p.items.map(t=>t.role??t.type).join(' · ')
  const badge=removed?'移出':p.change
  const title=p.kind==='heart'?p.key.split('/')[1]+'　'+p.source:p.key==='tool'?'起始工具 · Core':
    p.kind==='tool'?'追加工具 · '+p.source:p.source
  const head='<div class="cap"><strong>'+esc(title)+'</strong>'+(badge?'<em>'+badge+'</em>':'')+'<code>'+esc(role)+'</code></div>'
  const raw=(m:Material)=>{
    if(formatted&&m.source.endsWith('.md')&&m.items.every(t=>t.type==='message')){
      const heading=m.source.split('/').at(-1)!.slice(0,-3)
      return '<div class="paper">'+documentBody(value(m),heading,{gaps:true,link:(href,label)=>'<span class="ref" title="'+href+'">'+label+'</span>'})+'</div>'
    }
    return m.base!=null||m.items.every(t=>t.type==='message')?'<pre>'+esc(value(m))+'</pre>':m.items.map(inspectItem).join('')
  }
  const old=original?'<details><summary>修改前</summary>'+raw(original)+'</details>':''
  return '<article class="'+(removed?'out':p.kind)+'">'+(p.kind==='tool'?'<details><summary>'+head+'</summary>'+old+raw(p)+'</details>':head+old+raw(p))+'</article>'
}
const chars=(m:Material)=>[...value(m)].length
function ruler(parts:Material[]){
  const rows=parts.map((p,i)=>({i,label:p.source.replace(/\.md$/,''),size:chars(p)})).filter(r=>r.size)
  if(!rows.length)return ''
  const palette=['#90dfca','#eac48c','#98c4f1','#c3acf1','#92cbd2']
  const total=rows.reduce((sum,r)=>sum+r.size,0)
  let x=0
  const marks=rows.map(({size},i)=>{
    const w=size/total*1000
    x+=w
    return '<rect x="'+(x-w)+'" width="'+w+'" height="6" fill="'+palette[i%palette.length]+'"/>'
  })
  return '<div class="ruler"><small>正文构成</small>'+rows.map(({i,label,size},j)=>
    '<button data-act="locate:'+i+'" style="--swatch:'+palette[j%palette.length]+'" title="'+esc(label)+' · '+n(size)+' 字符"><span>'+esc(label)+'</span> '+n(size)+'</button>').join('')+
    '<svg aria-label="各段正文字符数占比" viewBox="0 0 1000 6" preserveAspectRatio="none">'+marks.join('')+'</svg></div>'
}
export function preview(r:Request,prior:Request|undefined,view:View){
  if(view==='json')return '<pre class="encoded">'+esc(payload(r))+'</pre>'
  if(view==='diff'&&!prior)return '<p>这是起点。添加下一步后，可对照它和来源步骤的变化。</p>'
  const {current,removed}=changes(r,view==='diff'?prior:undefined)
  const before=changes(prior).current
  const cards=current.filter(p=>p.change!=='沿用').map(p=>card(p,p.change==='更新'?before.find(x=>x.key===p.key||p.kind==='heart'&&x.source===p.source):undefined,false,view==='read'))
  return (view==='read'?ruler(current):'')+cards.join('')+removed.map(p=>card(p,undefined,true)).join('')||'<p>上下文与来源步骤相同。</p>'
}
export function count(r:Request){
  return r.input.length+' 项输入　·　正文 '+n(changes(r).current.reduce((sum,p)=>sum+chars(p),0))+' 字符'
}
