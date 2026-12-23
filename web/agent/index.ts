import '../style.css'
import './style.css'
import {path as dialoguePath,handoff,type Sample} from './dialogue'
import {actions,pairing} from '../session'
import {connect,request,sync} from '../client'
import {el,esc,n,opt,problem,time} from '../ui'
import {icon,type Icon} from '../marks'
import {model,runType,tool,status} from '../mind'
import {usage} from '../../server/usage.ts'
import type {TheaterView} from '../../server/theater/contract.ts'
import {parts,round,type Capture} from './trace'
import {inspect,compare,type Tab} from './inspect'
import {breakdown} from './tokens'
import {divider} from './divider'
import './trace.css'

const url=new URL(location.href),q=url.searchParams
const source=el<HTMLSelectElement>('source'),run=el<HTMLSelectElement>('run')
const tabs={handoff:'交接',plan:'拼装',compare:'对照',wire:'编码',output:'返回',tools:'执行',budget:'用量'}
const titles={handoff:'对话交接',plan:'上下文拼装',compare:'跨请求对照',wire:'编码请求',output:'思考原件',tools:'执行与回填',budget:'Token 用量'}
const phases={ended:'已落幕',ready:'待开幕',running:'进行中',opening:'开幕中',paused:'已暂停'}
const two=(i:number)=>String(i).padStart(2,'0')
const example='example',main='main',native='native'
let dialogue:Sample['show']|undefined,sample:Sample|undefined
let d:Capture|undefined,steps:ReturnType<typeof round>[]=[]
let ix=0,tab:keyof typeof tabs='plan',serial=0
divider(el('stage'),document.querySelector('.divider')!,el('left'),el('right'),'lingyu.agent.split')
const stepLabel=(r:ReturnType<typeof round>)=>r.calls.length?r.calls.map(c=>{
  if(dialogue&&c.call.name==='stage_action'){
    try{
      const op=JSON.parse(c.call.arguments??'').op
      if(op==='observe')return '查看对话'
      if(op==='silence')return '主动沉默'
      if(op==='settings')return '调整参数'
    }catch{/* Keep the original tool label for malformed calls. */}
  }
  return tool(c.call)
}).join('、'):r.message?(dialogue&&dialogue.events.some(e=>e.run===run.value&&e.kind==='dialogue')&&!r.next?'公开表达':'文字输出'):r.reply?'模型返回':'缺回执'
function draw(center=false){
  if(!d||!steps.length)return
  const s=d.summary,step=steps[ix],{req,reply,items,encoded,calls,next}=step
  const counts=usage(d.requests.length,d.receipts),u=reply?.usage
  const total=counts.round===counts.unknown?'用量未知':(counts.unknown?'已知 ':'')+n(counts.total)+' Token'
  const isExample=source.value===example
  if(dialogue){
    el('turns').innerHTML=dialoguePath(dialogue,run.value,!!sample)
    el('turns').querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest',inline:'nearest'})
  }
  const heading=isExample?'查询服务器时间':s.name+' · '+(dialogue?'原生对话':source.value===main?runType(s):'分支行动')
  el('summary').innerHTML='<div class="action"><div><b>'+esc(heading)+'</b><small>'+(sample?'离线模拟 · Core 回环':esc(status[s.status]??s.status)+'　·　'+total)+'</small></div></div>'+
    '<div class="track">'+steps.map((r,i)=>'<button data-round="'+i+'" aria-pressed="'+(ix===i)+'" title="'+esc(stepLabel(r))+'"><code>'+two(i+1)+'</code><span>'+esc(stepLabel(r))+'</span></button>').join(icon('open',17))+'</div>'+
    '<div class="stats"><b>'+steps.length+' 次请求　'+d.receipts.length+' 次思考</b><small>'+steps.reduce((s,r)=>s+r.calls.length,0)+' 次工具请求'+(counts.unknown?' · '+counts.unknown+' 次用量未知':'')+'</small></div>'
  el('summary').querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest',inline:'nearest'})
  el('scope').textContent='第 '+(ix+1)+' 次请求　·　'+(req?.thought??s.thought)
  const control=(name:string,g:Icon,disabled:boolean)=>'<button title="'+name+'" aria-label="'+name+'" '+(disabled?'disabled ':'')+(g==='back'?'data-prev':'data-next')+'>'+icon(g,17)+'</button>'
  el('controls').innerHTML=control('上一次请求','back',!ix)+'<code>'+two(ix+1)+' / '+two(steps.length)+'</code>'+control('下一次请求','open',ix===steps.length-1)
  function node(key:Tab,g:Icon,name:string,detail:string,tag:string){
    return '<button class="vertex '+key+'" data-tab="'+key+'" aria-pressed="'+(key===tab)+'"><i>'+icon(g,22)+'</i><div><b>'+name+'</b><small>'+esc(detail)+'</small></div><code>'+esc(tag)+'</code></button>'
  }
  const modelName=model(encoded.at(-1)?.model??reply?.model??s.model)
  const passed=calls.filter(c=>c.status==='成功').length
  const paired=calls.filter(c=>c.back).length
  const tools=req?.tools?.visible?.length
  const arrow='<span class="arrow"></span>'
  const route=next?(paired?'已回填 '+paired+' 项':calls.some(c=>c.prepared)?'已拼装':'下次请求'):''
  const outcome=dialogue?.events.find(e=>e.run===run.value&&(e.kind==='dialogue'||e.kind==='silence'))
  const state=next?'进入下一次请求':s.status!=='done'?status[s.status]??s.status:outcome?.kind==='silence'?'主动沉默 · 对话停止':outcome?'最终回答已公开':'行动结束'
  const start=dialogue&&req?.keys.some(k=>k.startsWith('inbox/dialogue/'))?'收到对方发言 · user':'行动开始'
  el('flow').innerHTML='<div class="graph"><span class="end"><i></i>'+(!ix?start:steps[ix-1].req?.thought!==req?.thought?'切换思维':'继续行动')+'</span>'+arrow+
    node('plan','tree','上下文拼装',req?parts(req).length+' 组材料'+(tools!=null?' · '+tools+' 项工具':''):'未留存请求','脑海')+arrow+
    node('wire','pulse','模型请求',modelName+' · '+(encoded.at(-1)?.reasoning?.effort??reply?.effort??s.effort),
      encoded.length?n(encoded.at(-1)?.input?.length)+' 项输入':'无编码')+arrow+
    node('output','stars',reply?'模型返回':'请求状态',stepLabel(step),reply?items.length+' 项输出':'缺回执')+
    (calls.length?arrow+node('tools','terminal','工具执行',calls.map(c=>[c.call.namespace,c.call.name].filter(Boolean).join('.')).join('、'),passed+' / '+calls.length+' 成功'):'')+
    (next?'<div class="loop"><button data-next>'+route+icon('open',14)+'</button></div>':'')+
    arrow+'<button class="end finish" '+(next?'data-next':'disabled')+'><i></i>'+esc(state)+'</button></div>'
  if(center)el('flow').scrollTop=0
  el('heading').textContent=titles[tab]
  el('tabs').innerHTML=Object.entries(tabs).filter(([id])=>dialogue||id!=='handoff').map(([id,title])=>'<button data-tab="'+id+'" aria-pressed="'+(id===tab)+'">'+title+'</button>').join('')
  el('inspect').innerHTML=tab==='budget'?breakdown(d,ix,!!sample):tab==='handoff'?handoff(dialogue!,run.value,d):tab==='compare'?compare(d,ix):inspect(step,d.requests[ix-1],tab)
  el('inspect').scrollTop=0
  el('inspect').querySelector('[data-compare][aria-pressed=true]')?.scrollIntoView({block:'nearest',inline:'nearest'})
  el('inspect').querySelector('[data-budget][aria-pressed=true]')?.scrollIntoView({block:'nearest'})
  el('foot').textContent=sample?'离线演示 · Core 实际编码，模型返回由测试程序模拟，未使用订阅。点击上方行动切换双方思维。':(isExample?'实测样本 · 标识已替换，意象链接已更新，省略客户端元数据与缓存键':time(s.started)+' · '+s.name)+
    '　 /　'+(u?'输入 '+n(u.input_tokens)+'　其中缓存 '+n(u.cached_input_tokens)+'　输出 '+n(u.output_tokens)+'　其中推理 '+n(u.reasoning_output_tokens):'本次用量未知')
  if(isExample||sample){
    q.delete('show');q.delete('run');q.set('sample',isExample?'clock':native)
    if(sample)q.set('turn',String(run.selectedIndex+1));else q.delete('turn')
  }else{
    q.delete('sample');q.delete('turn')
    q.set('run',run.value)
    if(source.value===main)q.delete('show');else q.set('show',source.value)
  }
  q.set('round',String(ix+1))
  if(tab!=='plan'||dialogue)q.set('tab',tab);else q.delete('tab')
  history.replaceState(null,'',url)
}
function clear(message:string){
  d=undefined;steps=[]
  for(const id of ['turns','summary','controls','scope','foot','tabs','flow','inspect'])el(id).replaceChildren()
  el('heading').textContent='上下文拼装'
  el('flow').innerHTML='<p class="empty-state">'+esc(message)+'</p>'
}
async function select(requested=0,initial?:string){
  const id=++serial,src=source.value,key=run.value
  clear('正在读取行动…')
  try{
    const path=src===example?'agent-example':src===main?'run?id='+encodeURIComponent(key):'theater?'+new URLSearchParams({id:src,run:key})
    const data=sample?sample.captures[run.selectedIndex]:await request<Capture>(path)
    if(id!==serial)return
    d=data
    steps=Array.from({length:Math.max(data.requests.length,data.receipts.length)},(_,i)=>round(data,i))
    if(!steps.length){
      clear(data.summary.error||'本次行动尚未留下请求或回执。')
      if(dialogue)el('turns').innerHTML=dialoguePath(dialogue,key,!!sample)
      return
    }
    ix=Number.isInteger(requested)&&requested>=0&&requested<steps.length?requested:0
    tab=initial&&Object.hasOwn(tabs,initial)&&(dialogue||initial!=='handoff')?initial as keyof typeof tabs:dialogue?'handoff':'plan';draw(true)
  }catch(e){if(id===serial)clear(problem(e))}
}
async function load(src:string,key='',at=src===example?1:0,initial?:string){
  dialogue=sample=undefined
  const id=++serial
  clear('正在读取来源…')
  run.innerHTML='';run.disabled=true
  try{
    let list:string[]=[]
    if(src===example)list=[opt('utc','UTC 查时 · Luna low')]
    else if(src===main){
      const state=await sync()
      list=state.records.map(r=>opt(r.id,time(r.started)+'　'+r.name+' · '+runType(r),r.id===key))
    }else{
      const demo=src===native?await request<Sample>('agent-example?mode=native'):undefined
      const show=demo?.show??(await request<TheaterView>('theater?id='+encodeURIComponent(src))).show
      if(id!==serial)return
      if(!show||!demo&&show.id!==src)throw Error('找不到该场次。')
      sample=demo
      if(show.script.dialogue==='native')dialogue=show
      if(demo&&!key)key=show.runs[Number(q.get('turn')??2)-1]?.id??show.runs[0].id
      list=show.runs.map((r,i)=>opt(r.id,(i+1)+' · '+(show.cast.find(c=>c.id===r.actor)?.name??'未关联')+' · 刻度 '+r.tick+' · '+({opening:'入场',wake:'唤醒',mail:'收信'}[r.kind]??r.kind),r.id===key))
    }
    if(id!==serial)return
    run.innerHTML=list.join('')||opt('','暂无行动')
    run.disabled=src===example||!list.length
    if(!list.length)return clear(dialogue?'本场双灵对话尚无行动记录。开幕前可在小剧场查看两位灵的上下文预览。':'当前来源没有行动记录。可在顶部切换到查时样本。')
    if(key&&run.value!==key){run.selectedIndex=-1;return clear('该来源中没有这次行动。')}
    await select(at,initial)
  }catch(e){if(id===serial)clear(problem(e))}
}
async function start(){
  await connect()
  const state=await sync()
  const stage=await request<TheaterView>('theater').catch(()=>undefined)
  source.innerHTML=opt(native,'双灵对话 · 离线演示')+opt(example,'查时 · 实测样本')+opt(main,'本体与试跑 · '+state.records.length)+
    (stage?.shows??[]).map(s=>opt(s.id,phases[s.phase]+' · '+s.title+' · '+time(s.created))).join('')
  const clock=q.get('sample')==='clock'||!q.has('sample')&&(q.has('round')||q.get('tab')==='compare')
  const src=q.get('show')||(q.has('run')?main:clock?example:native)
  source.value=src
  if(!source.value)return clear('实录来源不可用，请重新选择。')
  await load(src,q.get('run')??'',q.has('round')?Number(q.get('round'))-1:undefined,q.get('tab')??undefined)
}
source.onchange=()=>void load(source.value)
run.onchange=()=>void select()
el('reload').innerHTML=icon('cycle')
el('reload').onclick=()=>void load(source.value,run.value,ix,tab)
el('full').innerHTML=icon('full')
el('full').onclick=()=>document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen()
document.onfullscreenchange=()=>el('full').innerHTML=icon(document.fullscreenElement?'shrink':'full')
function jump(i:number){
  if(i<0||i>=steps.length)return
  ix=i;if(tab!=='compare'&&tab!=='budget')tab='plan'
  draw(true)
}
el('agent').onclick=e=>{
  const b=(e.target as Element).closest('button')
  if(!b)return
  const a=b.dataset
  if(a.turn!==undefined&&dialogue){
    run.selectedIndex=Number(a.turn)
    void select()
    return
  }
  if(a.focus!==undefined&&a.view){ix=Number(a.focus);tab=a.view as Tab;draw(true);return}
  if(a.round!==undefined)jump(+a.round)
  if(a.next!==undefined)jump(ix+1)
  if(a.prev!==undefined)jump(ix-1)
  if(a.tab){tab=a.tab as keyof typeof tabs;draw()}
  if(a.compare!==undefined)jump(+a.compare)
  if(a.budget!==undefined){jump(+a.budget);el('inspect').querySelector<HTMLButtonElement>('[data-budget][aria-pressed=true]')?.focus()}
  if(a.cell!==undefined){tab='plan';jump(Number(a.index))}
  if(a.part||a.cell){
    const part=el<HTMLDetailsElement>('part'+(a.part??a.cell))
    part.open=true;part.scrollIntoView({block:'nearest'})
  }
}
document.onkeydown=e=>{
  if(document.querySelector('dialog[open]')||e.target instanceof HTMLSelectElement||e.altKey||e.ctrlKey||e.metaKey)return
  if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();jump(ix+(e.key==='ArrowRight'?1:-1))}
}
actions(async()=>{})
start().catch(pairing)
