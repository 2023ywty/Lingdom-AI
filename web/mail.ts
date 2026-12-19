import {reading} from './reading'
import type {State} from '../server/store.ts'
import type {Envelope} from '../server/letters.ts'
import {act,letter} from './client'
import {blank,btn,esc,help,modal,notify,opt,sep,time} from './ui'
import {fold,model,pre,prose,status} from './records'
import {icon} from './marks'

const label=(p:State['receiveModel'])=>model(p.model)+' · '+p.effort
const direction=(e:Envelope,name:string)=>e.from===e.to?'寄给自己':e.from===name?'寄给 '+e.to:'来自 '+e.from
function delivery(s:State,e:Envelope,r?:State['records'][number]){
  if(s.manual.includes(e.to))return '已送达 · 亲自收取'
  if(r)return '收信思维 · '+status[r.status]
  return e.due>Date.now()?'待收信 · '+time(e.due)+' 批次':'等待收信 · 已到处理时间'
}
export function mailbox(s:State,name:string){
  const records=new Map(s.records.map(r=>[r.id,r]))
  const letters=s.letters.filter(e=>e.from===name||e.to===name)
  if(name==='默认')return blank('mail','默认模板没有往来','切换到一个灵后，可以查看信件和使用寄信工具。')
  return `<div class="line"><span class="hint">${s.manual.includes(name)?'亲自收发 · 来信直接送达':`每 ${s.batchMinutes} 分钟处理一批`}</span><span class="tag">${esc(label(s.receiveModel))}</span></div>`+
    (letters.map(e=>`<button class="record" data-do="letter" data-id="${esc(e.id)}">
      ${icon(e.from===name?'open':'mail',18)}<span class="grow"><span class="row"><strong>${esc(direction(e,name))}</strong><small>${time(e.sent)}</small></span>
      <span class="excerpt">${esc(e.summary)}</span><span class="hint">${esc(delivery(s,e,records.get(e.id)))}</span></span>${icon('chevron',15)}</button>`).join('')||
      blank('mail','还没有信件','寄出的信和收到的信都会留在这里。'))
}
export function refreshLetter(s:State){
  const box=document.getElementById('mail-trace')
  const e=box&&s.letters.find(x=>x.id===box.dataset.letter)
  if(!e||!box)return
  const source='run' in e.source?btn('detail','寄信思维','plain','pulse',e.source.run):'<span class="hint">网页或接口调用</span>'
  const run=s.records.find(r=>r.id===e.id)
  const receipt=run?btn('detail','收信思维','pale','pulse',e.id):''
  const evidence=!run?'':!run.bodyAt?' · 暂无正文入选记录':` · 第 ${run.bodyAt} 次请求含正文${run.rounds>=run.bodyAt?'，已收到回执':'，暂无回执'}`
  const trace=help(delivery(s,e,run)+evidence)+`<div class="line">${source}${receipt}</div>`
  if(box.dataset.trace!==trace){box.innerHTML=trace;box.dataset.trace=trace}
}
export async function openLetter(s:State,id:string){
  const e=await letter(id)
  modal('信件',`<div class="editor"><div class="line"><strong>${esc(e.from)} → ${esc(e.to)}</strong><small>${time(e.sent)}</small></div>`+
    prose(e.summary)+`<div id="mail-trace" data-letter="${esc(id)}"></div>`+sep+
    reading(e.body)+fold('Markdown 原文',pre(e.body))+help(e.link)+'</div>')
  refreshLetter(s)
}
export function compose(s:State,name:string,done:()=>Promise<void>){
  if(name==='默认')throw Error('请先选择灵')
  modal('寄信 · '+name,
    '<label>收件灵<select name="to" required>'+opt('','选择收件灵',true)+s.people.map(x=>opt(x.name,x.name)).join('')+'</select></label>'+
    '<label>短讯<input name="summary" autocomplete="off" required placeholder="随正文链接送达的一行文字"></label>'+
    '<label>正文 · Markdown<textarea name="body" rows="9" required></textarea></label>'+
    help(`以${name}的身份调用 send_letter。亲自收取的信直接送达。其余来信下一批使用订阅自动收信，当前设置为 ${label(s.receiveModel)}。自动收信可直接执行本机命令并操作所有灵域终端。`),
    '保存并寄出',async data=>{
      await act({op:'send_letter',name,to:String(data.get('to')),summary:String(data.get('summary')),body:String(data.get('body'))})
      notify(s.manual.includes(String(data.get('to')))?'已送达':'已寄出，等待下一批收信')
      await done().catch(()=>notify('信已寄出，刷新页面可查看信件'))
    })
}
export function configure(s:State,done:()=>Promise<void>){
  const tools=['request_input','notify','clock_wait'] as const
  modal('收信设置','<label>模型与思考强度<select name="preset">'+s.presets.map((p,i)=>opt(String(i),label(p),label(p)===label(s.receiveModel))).join('')+'</select></label>'+
    help(`自动收信的灵共用。每 ${s.batchMinutes} 分钟处理一批，每封信各开一段思维，按顺序使用本机订阅。设置对尚未启动的收信生效。`)+
    tools.map((name,i)=>'<label>'+['请求输入','通知','计时等待'][i]+'<select name="'+name+'">'+
      opt('deferred','按需加载')+opt('confirm','按需加载 · 每次确认',s.receiveTools[name]==='confirm')+
      opt('off','关闭',s.receiveTools[name]==='off')+'</select></label>').join('')+
    help('即时提问与逐次确认的 90 秒时限从当轮模型请求开始计算，超时将停止行动。')+
    help('收信时寄出的新信也会自动唤醒收件灵。关闭网页后，本机服务仍继续处理。'),
    '保存',async data=>{
      await act({op:'receive_model',channels:Object.fromEntries(tools.map(t=>[t,String(data.get(t))])),...s.presets[Number(data.get('preset'))]})
      await done()
    })
}
