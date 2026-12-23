import type {Entry,Heart,Profile,Live} from '../server/store.ts'
import {esc,help,json,modal,sep} from './ui'
import {picture} from './pictures'
import {icon} from './marks'
import {ops} from '../engine/abilities.json'

type Action=Pick<Live,'mode'|'thought'>
export const status={running:'运行中',paused:'已暂停 · 待续发',done:'已结束',stopped:'已停止',limited:'达到轮次上限',repeated:'输入重复，已停止',failed:'失败',interrupted:'已中断',unknown:'状态未知'}
export const isLaunch=(r:Action)=>r.mode==='trial'||r.mode==='first'
export const runType=(r:Action)=>r.mode==='wake'?(r.thought==='梳理印象'?'梳理印象':'刻度唤醒'):r.mode==='first'?'启蒙':r.mode==='letter'?'收信':'试跑'
export function liveLabel(l:Live){
  const p=l.pending
  const phase=l.stopping?'正在停止':l.waitingTick?'等待刻度 '+l.waitingTick:p?.wait?'计时中':p?.question?'等待答复':
    p?'等待确认 · '+p.tool:l.communicating?'通信中':l.searching?'搜索中':l.watch?'监听中':l.round?'第 '+l.round+' 次思考':'正在启动'
  return l.name+' · '+runType(l)+' · '+phase
}

export const model=(name?:string)=>name==='gpt-6-luna'?'GPT-6 Luna':name==='gpt-6.2-sol'?'GPT-6.2 Sol':name||'—'
export const fold=(title:string,body:string)=>`<details><summary>${esc(title)}</summary>${body}</details>`
export const prose=(s?:string)=>`<p class="prose">${esc(s||'（空）')}</p>`
export const pre=(s:string)=>'<pre>'+esc(s)+'</pre>'
export const meta=(t:string)=>'<div class="hint">'+esc(t)+'</div>'
function message(entry:Entry){
  if(!entry.content?.length)return meta('无内容项')
  return entry.content.map(c=>c.type==='input_image'&&c.image_url?picture(c.image_url,'输入图像 · '+(c.detail??'默认')):typeof c.text==='string'?prose(c.text):
    meta((c.type??'未知内容类型')+(c.detail?' · '+c.detail:''))).join('')
}
const nativeTitles:Record<string,string>={
  select_context:'批量构思',send_letter:'寄信',stage_action:'场景操作',speak:'发言',files:'浏览文件',write_file:'写入文件',
  apply_patch:'应用补丁',view_image:'查看图像',terminal:'本机终端',environment:'工作环境',web_search:'网络搜索',
  http_request:'网络通信',clock_now:'服务器时间',clock_wait:'计时等待',request_input:'请求输入',notify:'通知'
}
export function toolTitle(name:string,namespace?:string){
  const op=Object.hasOwn(ops,name)?ops[name as keyof typeof ops]:undefined
  if(op&&(!namespace||namespace===op.group))return op.title
  return Object.hasOwn(nativeTitles,name)?nativeTitles[name]:name
}
export function tool(entry:Entry){
  const title=toolTitle(entry.name??'',entry.namespace)
  try{
    const a=JSON.parse(entry.arguments??'{}')
    if(entry.name==='send_letter')return '寄信 · '+a.to
    if(entry.name!=='select_context')return title
    if(Array.isArray(a.batch))return '构思 · '+a.batch.map(s=>s?.op??'append').join(' → ')
    return ['构思',a.op??'append',...(a.keys??[])].join(' · ')
  }catch{return title}
}
function callPreview(item:Entry){
  const raw=item.arguments??''
  let args
  try{args=JSON.parse(raw)}catch{return pre(raw)}
  const summary=args?.command??args?.path??args?.query??(typeof args?.patch==='string'?args.patch.split('\n',2)[1]:undefined)??args?.to??args?.op
  return typeof summary==='string'?pre(summary)+fold('调用参数',pre(raw)):pre(raw)
}
export function entries(items:Entry[],preview=false){
  return items.map(item=>{
    switch(item.type){
      case 'message':return meta(item.role??'message')+message(item)
      case 'function_call':return `<div class="call">${icon('settings',15)} ${esc(tool(item))}</div>`+(preview?callPreview(item):pre(item.arguments??''))
      case 'function_call_output':return meta('工具回执')+(typeof item.output==='string'?pre(item.output):Array.isArray(item.output)?message({...item,content:item.output}):json(item.output??null))
      case 'additional_tools':return fold('developer · 工具声明',json(item))
      case 'reasoning':return meta('推理项 · 详见原始记录')
      default:return json(item)
    }
  }).join('')
}
export function heart(m:Heart){
  return meta(model(m.model)+' · '+m.effort)+
    '<h3>系统上下文</h3>'+prose(m.base)+m.parts.map(p=>'<h3>'+esc(p.key)+'</h3>'+meta('来源 · '+p.source)+entries(p.items)).join('')+
    fold('脑海 JSON',json(m))
}
export function showMinds(history:Profile['minds']){
  modal('思维',`<div class="mind-pane">${history.map(m=>`<h3>${esc(m.title)} · ${m.thoughts.length} 次思考</h3>
    ${m.heart?fold('当前脑海',heart(m.heart)):help('还没有保存脑海')}
    ${m.thoughts.map((t,i)=>fold('思考 '+(i+1),entries(t.items)+fold('原始输出',json(t)))).join('')}`).join(sep)||help('没有思维记录')}</div>`)
}
