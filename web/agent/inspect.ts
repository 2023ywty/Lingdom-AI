import type {Entry} from '../../server/store.ts'
import {icon,type Icon} from '../marks'
import {esc,json,n} from '../ui'
import {tool} from '../mind'
import {reasoningReport} from '../response'
import {changes,matrix,textOf,type Capture,type Material,type round} from './trace'

type Step=ReturnType<typeof round>
export type Tab='plan'|'wire'|'output'|'tools'|'compare'
const symbols:Record<Material['kind'],Icon>={system:'settings',tool:'box',heart:'book',exchange:'network',event:'pulse',history:'clock',other:'paper'}
const two=(i:number)=>String(i).padStart(2,'0')
const panel=(label:string,body:string)=>'<details class="raw"><summary>'+esc(label)+'</summary>'+body+'</details>'
const note=(s:string)=>'<p class="note">'+esc(s)+'</p>'
const text=(s:string)=>'<pre><span>'+esc(s)+'</span></pre>'
function decode(s:unknown){
  if(typeof s==='string')try{return json(JSON.parse(s))}catch{return text(s)}
  return json(s)
}
type Declaration={name:string,description?:string,tools?:Declaration[]}
const tools=(item:Entry)=>(item as Entry&Declaration).tools??[]
export function inspectItem(item:Entry){
  switch(item.type){
    case 'additional_tools':return tools(item).map(t=>t.tools?
      panel(t.name+' · '+t.tools.length+' 项',note(t.description??'')+t.tools.map(op=>panel(t.name+'.'+op.name,note(op.description??'')+json(op))).join('')):
      panel(t.name,json(t))).join('')
    case 'message':return note(item.role??'message')+text(textOf([item]))+
      (item.content?.some(t=>!t.text)?panel('内容项',json(item.content)):'')
    case 'function_call':return note('请求调用 · '+tool(item))+decode(item.arguments)
    case 'function_call_output':return note('工具回填 · '+item.call_id)+decode(item.output)
    case 'reasoning':return note('推理项 · '+('encrypted_content' in item?'含加密内容':'未见加密内容'))+panel('返回项',json(item))
    default:return json(item)
  }
}
export function describe(p:Material){
  const [prefix,slot]=p.key.split('/')
  const source=p.source.replace(/\.md$/,'')
  const call=p.items.find(x=>x.type==='function_call')
  if(p.key.startsWith('inbox/dialogue/'))return ['对方发言',textOf(p.items)]
  if(p.kind==='system')return ['系统上下文',p.base!]
  if(p.kind==='tool'){
    const groups=p.items.flatMap(tools)
    const count=groups.reduce((s,t)=>s+(t.tools?.length??1),0)
    return [p.key==='tool'?'起始工具':'加载工具 · '+source,count+' 项　'+groups.map(t=>t.name).join(' · ')]
  }
  if(p.kind==='heart')return [source+'　'+slot,textOf(p.items).replace(/^# [^\n]+\n?/,'').trim()||textOf(p.items)]
  if(p.kind==='exchange')return [call?'调用与回执 · '+tool(call):'调用与回执',p.items.map(x=>x.type==='function_call_output'?String(x.output):'').join(' ').trim()||p.key]
  return [{parent:'继承输入',answer:'历史回答',stage:'场内事件',inbox:'交互输入'}[prefix]??source,textOf(p.items)||p.key]
}
function block(p:Material,i:number,removed=false){
  const [name,preview]=describe(p)
  const change=removed?'移出':p.change
  return '<details class="part '+p.kind+(removed?' gone':'')+'" id="part'+i+'"><summary>'+
    '<span class="num">'+two(i+1)+'</span><i>'+icon(symbols[p.kind],18)+'</i><div><b>'+esc(name)+'</b><small>'+esc(preview.slice(0,165))+'</small></div>'+
    (change?'<em class="'+(change==='新增'?'new':change==='更新'||removed?'updated':'')+'">'+change+'</em>':'')+
    '<code>'+esc(p.position==='base'?'base':'['+p.position+']')+'</code>'+icon('down',15)+'</summary>'+
    '<div class="inside">'+(p.base!==undefined?text(p.base):note(p.key+' · '+p.source)+p.items.map(inspectItem).join('')+panel('输入项 JSON',json(p.items)))+'</div></details>'
}
export function compare(d:Capture,i:number){
  const header=d.requests.map((_,j)=>'<th><button data-compare="'+j+'" aria-pressed="'+(i===j)+'">请求 '+two(j+1)+'</button></th>').join('')
  const rows=matrix(d).map(({part,cells})=>{
    const label=describe(part)[0].split('　')[0]
    return '<tr class="'+part.kind+'"><th title="'+esc(part.key)+'">'+esc(label)+'</th>'+
      d.requests.map((_,j)=>{
        const hit=cells.get(j)
        if(!hit)return '<td>·</td>'
        const {part:p,index}=hit
        const slot=p.kind==='heart'?p.key.split('/')[1]+'　':''
        const label=slot+two(index+1)
        return '<td><button data-cell="'+index+'" data-index="'+j+'" title="'+esc(p.key)+'" aria-pressed="'+(i===j)+'">'+label+
          '<small>'+esc(p.change??'起始')+'</small></button></td>'
      }).join('')+'</tr>'
  }).join('')
  return rows?note('每列是一次拼装，数字为组序号。点格子看对应原件，空点表示该次没有这组材料。')+
    '<div class="matrix"><table><thead><tr><th>材料来源</th>'+header+'</tr></thead><tbody>'+rows+'</tbody></table></div>'+
    note('同一文件按引用次序对齐，其他材料按编号对齐。沿用表示拼装内容相同，缓存命中量另见回执。'):note('没有可对照的请求材料。')
}
export function inspect(step:Step,prior:Step['req']|undefined,tab:Tab){
  const {req,reply,items,rows,encoded,calls,next}=step
  const last=encoded.at(-1)
  const report=reasoningReport(last?.input,reply)
  if(tab==='output')return (report?note(report):'')+(reply?
    items.map((t,i)=>'<div class="result"><b>'+two(i+1)+'　'+esc(t.type)+'</b>'+inspectItem(t)+'</div>').join('')+panel('模型回执 JSON',json(reply)):
    note('没有完整回执。'))+panel('本次事件 · '+rows.length+' 条',json(rows))
  if(tab==='tools')return (calls.length?calls.map(({call,status,back,prepared,result,events})=>
    '<div class="result"><b>'+esc(tool(call))+'　·　'+status+'</b>'+note([call.namespace,call.name].filter(Boolean).join('.')+'　'+call.call_id)+
    decode(call.arguments)+(result!==undefined?note('执行结果')+json(result):'')+
    note(back?'已在下一次编码输入中找到对应回执':prepared?'下次拼装包含回执，编码未确认':next?'下一次请求未见对应回执':'本行动暂无下一次请求')+
    (back||prepared?panel('回填内容',json(back??prepared)):'')+panel('执行事件',json(events))+'</div>').join(''):note('这次返回没有工具调用。'))+
    (next?'<button class="forward" data-next>查看下一次拼装 '+icon('open')+'</button>':'')
  if(tab==='wire')return (report?note(report):'')+(encoded.length?encoded.map((body,i)=>
    '<div class="result"><b>Core 编码 '+two(i+1)+' · '+n(body?.input?.length)+' 项</b>'+
    (body?.input??[]).map((t,k)=>panel('['+k+']　'+t.type+'　'+(t.role??t.name??''),inspectItem(t))).join('')+
    panel('编码请求 JSON',json(body))+'</div>').join(''):note('未记录编码请求，无法从拼装输入推断最终发送内容。'))
  if(!req)return note('没有请求记录。')
  const {current,removed}=changes(req,prior)
  const fresh=current.filter(p=>p.change==='新增').length
  const bar=current.map((p,i)=>'<button data-part="'+i+'" class="'+p.kind+'" title="'+esc(describe(p)[0])+'" style="flex:'+Math.max(1,p.items.length)+'">'+two(i+1)+'</button>').join('')
  return '<div class="legend"><b>'+current.length+' 组材料</b><span>按拼装顺序 · 数字对应下方材料</span><span class="spacer"></span>'+
    (prior?'<span>较上次　<strong>+'+fresh+'</strong>　<em>−'+removed.length+'</em></span>':'<span>首次请求</span>')+'</div>'+
    '<div class="strip">'+bar+'</div><div class="parts">'+current.map((p,i)=>block(p,i)).join('')+'</div>'+
    (removed.length?'<div class="lost">本次移出 · '+removed.length+' 组</div>'+removed.map((p,i)=>block(p,current.length+i,true)).join(''):'')+
    note('base 为系统文字，方括号是拼装输入的下标。色段宽度按输入项数分配，系统文字占一格。')+panel('拼装请求 JSON',json(req))
}
