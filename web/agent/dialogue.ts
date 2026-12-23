import type {Performance} from '../../server/theater/contract.ts'
import {expression} from '../../server/theater/dialogue.ts'
import {parts,wires,textOf,type Capture} from './trace'
import {esc} from '../ui'
import {icon} from '../marks'
import './dialogue.css'

export type Sample={show:Performance,captures:Capture[]}
const name=(s:Performance,actor?:string)=>s.cast.find(c=>c.id===actor)?.address??'未关联'
const speech=(s:Performance,id:string)=>s.events.find(e=>e.run===id&&e.kind==='dialogue'&&e.public)
const silent=(s:Performance,id:string)=>s.events.some(e=>e.run===id&&e.kind==='silence')
const two=(i:number)=>String(i+1).padStart(2,'0')

export function path(s:Performance,current:string,sample:boolean){
  return '<span class="mode">'+icon('chat',18)+'原生对话</span><div class="lanes">'+s.runs.map((r,i)=>{
    const action=speech(s,r.id)?'表达':silent(s,r.id)?'沉默':r.status==='done'?'无表达':r.status==='running'?'行动中':'未完成'
    return '<button data-turn="'+i+'" aria-pressed="'+(r.id===current)+'"><code>'+two(i)+'</code>'+esc(name(s,r.actor))+'<span>'+action+'</span></button>'
  }).join(icon('open',15))+'</div><a href="'+(sample?'/theater?mode=dialogue':'/theater?id='+encodeURIComponent(s.id))+'">'+(sample?'新建双灵对话':'查看场次')+' ↗</a>'
}

export function handoff(s:Performance,id:string,d:Capture){
  const i=s.runs.findIndex(r=>r.id===id),r=s.runs[i]
  const from=s.events.find(e=>e.public&&e.kind==='dialogue'&&e.tick===r.tick-1&&e.actor!==r.actor)
  const to=speech(s,id),me=esc(name(s,r.actor)),other=esc(s.cast.find(c=>c.id!==r.actor)?.address)
  const input=parts(d.requests[0]).findLast(p=>p.key.startsWith('inbox/dialogue/'))
  const encoded=wires(d,0).at(-1)?.input
  const actual=encoded?.at(-1)
  const matched=from&&input&&input.items[0]?.role==='user'&&textOf(input.items)===from.text
  const verified=matched&&actual?.role==='user'&&textOf([actual])===from.text
  const answer=expression(d.receipts.at(-1))
  const calls=d.receipts.flatMap(v=>v.items.filter(x=>x.type==='function_call'))
  const link=(index:number,tab:string,title:string)=>'<button data-focus="'+index+'" data-view="'+tab+'">'+title+icon('open',14)+'</button>'
  const block=(role:string,title:string,body:string,detail:string,action:string)=>
    '<section class="bridge"><div><code>'+role+'</code><b>'+title+'</b></div>'+(body?'<p>'+esc(body)+'</p>':'')+
    '<div class="checks"><span>'+detail+'</span>'+action+'</div></section>'
  const start=from?block('user',other+' → '+me,from.text,verified?'首份拼装与编码末条消息均匹配':!matched?'首份拼装未匹配公开原文':encoded?'编码末条消息未匹配':'拼装匹配，未见编码',link(0,'wire','核对编码')):
    block('开场','首次唤醒 · '+me,'','第一位先开口，尚无对方发言',link(0,'plan','查看拼装'))
  const inside=block('过程',me+' 的思维','',d.requests.length+' 次请求 · '+calls.length+' 次工具调用，过程不随表达转交',
    link(Math.max(0,d.receipts.findIndex(v=>v.items.some(x=>x.type==='function_call'))),calls.length?'tools':'plan',calls.length?'查看执行':'查看拼装'))
  const last=Math.max(0,d.requests.length-1)
  const result=to?block('assistant',me+' → '+other,to.text,answer===to.text?'末次回答与公开原文一致':'末次回答未匹配公开原文',link(last,'output','核对返回')):
    silent(s,id)?block('silence',me+' 选择沉默','','未交接正文，工具执行后停止',link(last,'tools','查看执行')):
    block('—','尚无公开表达','','未记录本次行动的公开消息',link(last,'output','查看返回'))
  const next=to?s.runs.findIndex(a=>a.tick===r.tick+1&&a.actor!==r.actor):-1
  return '<div class="relay"><div class="legend"><b>行动 '+two(i)+'　'+me+'</b><span>按行动查看 · 双方独立保留历史</span></div>'+
    start+inside+result+(next>=0?'<button data-turn="'+next+'">查看 '+other+' 的接收记录 '+icon('open',16)+'</button>':
    '<div class="note">'+esc(i<s.runs.length-1?'本次行动没有直接交接':s.phase==='ended'?s.reason||'对话结束':s.reason||'下一次行动尚未开始')+'</div>')+'</div>'
}
