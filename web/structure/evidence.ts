import type {Detail,Entry,State} from '../../server/store.ts'
import type {Performance,TheaterView} from '../../server/theater/contract.ts'
import {sumUsage,usage,type Counts} from '../../server/usage.ts'
import {groupMaterials} from '../../server/materials.ts'
import {request,type Branch} from '../client'
import {icon} from '../marks'
import {model,runType,tool} from '../mind'
import {reasoningReport} from '../response'
import {esc,json,n,opt,problem,time} from '../ui'
import './evidence.css'

type Run={id:string,actor:string,name:string,kind:string,when:string,status:string,order:number}
export type Trace={id:string,round:number}
type Row={at:number,event:unknown[]}
type Wire={model?:string,reasoning?:{effort?:string},input?:Entry[]}
const phases={ended:'已落幕',paused:'已暂停',ready:'待开幕',running:'进行中',opening:'开幕中'}
const states:Record<string,string>={done:'完成',paused:'暂停',running:'进行中',failed:'失败',stopped:'停止',limited:'达到上限',interrupted:'中断',repeated:'输入重复',unknown:'未知'}
const kinds:Record<string,string>={opening:'开幕唤醒',wake:'唤醒',mail:'收信'}
const clock=(at?:number)=>at?new Date(at).toLocaleTimeString('zh-CN',{hour12:false,fractionalSecondDigits:3,hour:'2-digit',minute:'2-digit',second:'2-digit'}):''
const count=({round,received,total,unknown}:Counts)=>
  n(round)+' 次请求 · '+n(received)+' 份回执 · '+(round===unknown?'暂无已知用量':(unknown?'已知 ':'')+n(total)+' Token')+
  (unknown?' · <em>'+n(unknown)+' 次用量未知</em>':'')
const warning=(text:string)=>'<div class="ev-note" role="status">'+esc(text)+'</div>'
const link=(title:string)=>'<button data-open="@'+title+'" title="对照当前版本说明">'+title+icon('open',13)+'</button>'
const reload='<button data-evidence="refresh" title="刷新实录" aria-label="刷新实录">'+icon('cycle',16)+'</button>'
const wire=(rows:Row[])=>rows.filter(r=>r.event[0]==='wire').map(r=>r.event[3] as Wire)
const matched=(items:Entry[]|undefined,id:string)=>items?.find(e=>e.type==='function_call_output'&&e.call_id===id)
function operation(call:Entry){
  if(call.name==='stage_action')try{
    const args=JSON.parse(call.arguments??'{}')
    const action=args.op==='act'?JSON.parse(args.text)?.动作:args.op
    if(typeof action==='string')return tool(call)+' · '+action
  }catch{/* The recorded arguments are still available verbatim. */}
  return tool(call)
}

function roundView(d:Detail,index:number){
  const req=d.requests[index],reply=d.receipts[index],next=d.requests[index+1]
  const rows=(d.events[index]??[]) as Row[],encoded=wire(rows),body=encoded.at(-1)
  const later=wire((d.events[index+1]??[]) as Row[])
  const groups=req&&groupMaterials(req),tools=req?.tools?.visible,items=reply?.items??[]
  const message=items.filter(e=>e.type==='message').flatMap(e=>e.content?.map(c=>c.text)??[]).join('\n')
  const calls=items.filter(e=>e.type==='function_call'),u=reply?.usage
  const values:unknown[]=[]
  // Keep large encoded requests and tool outputs out of the DOM until opened.
  function raw(label:string,value:unknown){
    return '<details data-raw="'+(values.push(value)-1)+'"><summary>'+esc(label)+'</summary></details>'
  }
  function heading(step:string,label:string,stamp:string,term:string){
    return '<header><b>'+step+'</b><strong>'+label+'</strong><time>'+stamp+'</time>'+link(term)+'</header>'
  }
  function result(call:Entry){
    const id=call.call_id??'',events=id?rows.filter(r=>r.event[1]===id):[]
    const end=events.find(r=>r.event[0]==='tool_end'),reject=events.find(r=>r.event[0]==='tool_rejected')
    const status=reject?'未执行':end?end.event[3]?'执行成功':'执行有失败项':events.some(r=>r.event[0]==='tool_begin')?'无结束记录':'无执行记录'
    const encodedResult=id?later.map(w=>matched(w?.input,id)).find(Boolean):undefined
    const prepared=id?matched(next?.input,id):undefined
    const back=encodedResult?'下次编码请求含回执':prepared?'下次脑海含回执，未确认编码':next?'下次请求未见配对回执':'本行动暂无下次请求'
    const title=[call.namespace,call.name].filter(Boolean).join('.')
    return '<div class="ev-tool"><div><strong>'+esc(operation(call))+'</strong><code>'+esc(title)+'</code></div>'+
      '<div>'+esc(status)+' '+clock((end??reject)?.at)+' · '+back+'</div>'+
      raw('调用参数与编号',call)+(end?raw('工具结果',end.event[4]):reject?raw('拒绝记录',reject):'')+
      (encodedResult||prepared?raw('回填内容',(encodedResult||prepared)?.output):'')+'</div>'
  }
  const known=u?.total_tokens!=null
  const meter='<div class="ev-meter"><strong>'+esc(model(body?.model??reply?.model??d.summary.model))+' · '+esc(body?.reasoning?.effort??reply?.effort??d.summary.effort)+'</strong>'+
    (known?' <span>输入 '+n(u.input_tokens)+'（缓存 '+n(u.cached_input_tokens)+'） · 输出 '+n(u.output_tokens)+'</span> <b>合计 '+n(u.total_tokens)+' Token</b>':'<em>本次用量未知</em>')+'</div>'
  const history=tools?.includes('inspect_context')?'灵域工具':tools?.includes('select_context')?'旧版工具':'工具'
  const labels=groups?[...groups.keys()].map(k=>k==='tool'?'起始能力':k.startsWith('心中/')?k.split('/').at(-1)!.replace(/\.md$/,''):
    k.startsWith('stage/')?'剧场现场':k.startsWith('call/')?'调用与回执':k.split('/')[0]):[]
  const preview=labels.slice(0,5).join(' → ')+(labels.length>5?' → …':'')
  const material=groups?[...groups].map(([key,g],i)=>raw((i+1)+' · '+labels[i]+' · '+g.items.length+' 项',{key,...g})).join(''):''
  const input=req?(tools?'<div class="ev-muted">'+history+' · 本次声明 '+tools.length+' 项</div><code>'+esc(tools.join(' · '))+'</code>':'')+
    (req.base?raw('系统上下文 · '+req.base.length+' 字',req.base):'<div class="ev-muted">系统上下文为空</div>')+
    (material?'<details><summary>'+groups!.size+' 组材料 · '+esc(preview)+'</summary>'+material+'</details>':raw('拼装输入',req.input))+
    (encoded.length?encoded.map((w,i)=>raw('Core 编码请求'+(encoded.length>1?' '+(i+1):'')+' · '+n(w?.input?.length)+' 项',w)).join(''):warning('没有编码请求记录')):'没有请求记录'
  const output=reply?(message?'<p>'+esc(message)+'</p>':'')+
    (calls.length?'<div>'+esc(calls.map(operation).join('、'))+' · '+calls.length+' 次工具请求</div>':'')+
    raw('模型回执'+(reply.elapsed_ms!=null?' · '+n(reply.elapsed_ms)+' ms':''),reply):
    warning(d.summary.status==='running'?'尚未收到回执':'未留存回执。'+(d.summary.error??''))
  const applied=rows.filter(r=>r.event[0]==='mind_tool'&&r.event[2]==='applied')
  const report=reasoningReport(body?.input,reply)
  const html=meter+(report?'<div class="ev-muted">'+esc(report)+'</div>':'')+'<section>'+heading('01','请求',clock(req?.at),'脑海')+input+'</section>'+
    '<section>'+heading('02','模型返回',clock(reply?.at),'思考')+output+'</section>'+
    (calls.length?'<section>'+heading('03','执行与回填','','能力')+calls.map(result).join('')+'</section>':'')+
    (applied.length?raw('暂停时手动修改 · '+applied.length+' 次',applied):'')+
    (rows.length?raw('本次事件记录 · '+rows.length+' 条',rows):'')
  return {html,values}
}

export function createEvidence(host:HTMLElement){
  let identity='',source='',actor='',selected='',round=0
  let state:State|undefined,stage:TheaterView|undefined,show:Performance|undefined
  let all:Run[]=[],runs:Run[]=[],detail:Detail|undefined,raw:unknown[]=[]
  let pending:AbortController|undefined,errors=''
  const get=<T extends Element=HTMLElement>(selector:string)=>host.querySelector<T>(selector)!
  function start(){
    pending?.abort()
    pending=new AbortController()
    return pending.signal
  }
  function display(){
    if(!detail)return
    const d=detail,{summary:r}=d,total=Math.max(d.requests.length,d.receipts.length)
    const run=runs.find(x=>x.id===selected)!
    const thought=d.requests[round]?.thought??r.thought
    const owner=' data-spirit="'+esc(run.name)+'" data-thought="'+esc(thought)+'"'+
      (show?' data-stage="'+esc(show.id)+'" data-actor="'+esc(run.actor)+'"':'')
    const back=show?'<button'+owner+'>看分支结构 '+icon('open',14)+'</button>':''
    const stored=(kind:string)=>'<button'+owner+' data-archive="'+esc('经历/'+run.id+'/'+kind+'-'+String(round+1).padStart(2,'0')+'.json')+'">'+kind+'原件</button>'
    const copies=r.mode==='trial'||!['done','failed','stopped','limited','repeated','interrupted'].includes(r.status)?'':
      (d.requests[round]?stored('请求'):'')+(d.receipts[round]?stored('回执'):'')
    const tabs=Array.from({length:total},(_,i)=>'<button data-round="'+i+'" aria-pressed="'+(i===round)+'">'+(i+1)+
      (!d.receipts[i]?'<em>缺回执</em>':!d.receipts[i].usage?'<em>缺用量</em>':'')+'</button>').join('')
    const view=total?roundView(d,round):undefined
    raw=view?.values??[]
    const page=get('.ev-detail')
    const agent=new URLSearchParams({run:run.id,round:String(round+1)})
    if(show)agent.set('show',show.id)
    page.innerHTML='<div class="ev-paper"><div class="ev-title"><h2>'+esc(run.name+' · '+run.kind)+'</h2>'+back+'<a style="color:var(--mint)" href="/agent?'+esc(agent)+'" target="_blank" rel="noopener">Agent 范式 '+icon('open',14)+'</a></div>'+
      '<div class="ev-muted">第 '+run.order+' 条行动 · '+time(r.started)+' · '+esc(states[r.status]??r.status)+' · '+
        (total>d.requests.length?'仅留存 '+d.requests.length+' 份请求原文 · ':'')+count(usage(total,d.receipts))+'</div>'+
      (r.error&&d.receipts.length===total?warning(r.error):'')+
      (view?'<nav class="ev-rounds" aria-label="选择请求"><span>第 '+(round+1)+' 次请求</span>'+tabs+'</nav>'+
        '<div class="ev-thought"><span>思维 · '+esc(thought)+'</span>'+copies+'</div>'+view.html:warning('尚无请求或回执'))+'</div>'
    page.scrollTop=0
  }
  async function select(id:string,keep=false){
    selected=id;detail=undefined;raw=[]
    const signal=start(),page=get('.ev-detail')
    const row=get<HTMLButtonElement>('[data-run][aria-pressed=true]')
    row?.setAttribute('aria-pressed','false')
    const current=get<HTMLButtonElement>('[data-run="'+CSS.escape(id)+'"]')
    current?.setAttribute('aria-pressed','true')
    current?.scrollIntoView({block:'nearest'})
    get<HTMLSelectElement>('[data-evidence=action]').value=id
    page.innerHTML=warning('正在读取行动…')
    try{
      const data=await request<Detail>(show?'theater?'+new URLSearchParams({id:show.id,run:id}):'run?id='+encodeURIComponent(id),undefined,undefined,signal)
      if(signal.aborted)return
      detail=data
      const length=Math.max(data.requests.length,data.receipts.length)
      round=keep&&round<length?round:data.requests.length>data.receipts.length?data.receipts.length:0
      display()
    }catch(e){if(!signal.aborted)page.innerHTML=warning(problem(e))}
  }
  function draw(){
    pending?.abort()
    const cast=show?.cast.map(c=>[c.id,c.name+' · '+c.address])??
      [...new Set(['默认',...state?.people.map(p=>p.name)??[],...all.map(r=>r.name)])].map(name=>[name,name])
    if(!cast.some(([id])=>id===actor))actor=''
    runs=all.filter(r=>!actor||r.actor===actor)
    const menu=(key:string,label:string,options:string)=>'<label>'+label+'<select data-evidence="'+key+'" aria-label="'+label+'">'+options+'</select></label>'
    const sources=(state?opt('','本体与独立试跑',!source):'')+(stage?.shows??[]).map(s=>opt(s.id,s.title+' · '+phases[s.phase]+' · '+time(s.created),s.id===source)).join('')
    const label=(r:Run)=>r.order+' · '+r.name+' · '+r.kind+' · '+r.when+' · '+(states[r.status]??r.status)
    const buttons=runs.map(r=>'<button data-run="'+esc(r.id)+'" data-status="'+esc(r.status)+'" aria-pressed="false"><small>'+r.order+'</small><span><strong>'+esc(r.name+' · '+r.kind)+'</strong><small>'+esc(r.when+' · '+(states[r.status]??r.status))+'</small></span></button>').join('')
    const records=state?.records.filter(r=>!actor||r.name===actor)??[]
    const total=show?count(sumUsage(show.runs.filter(r=>!actor||r.actor===actor))):
      records.length&&records.every(r=>r.counts)?count(sumUsage(records.map(r=>r.counts!))):'按开始时间倒序'
    host.innerHTML='<div class="ev-top">'+menu('source','实录来源',sources)+menu('actor','观察灵',opt('','全部')+cast.map(([id,name])=>opt(id,name,id===actor)).join(''))+reload+'</div>'+
      (errors?warning(errors):'')+'<div class="ev-total">'+(show?'小剧场':'本体与试跑')+' · '+runs.length+' 条行动 · '+total+'</div>'+
      (runs.length?'<div class="ev-body"><div class="ev-list" aria-label="行动列表">'+buttons+'</div>'+
        menu('action','选择行动',runs.map(r=>opt(r.id,label(r))).join(''))+'<div class="ev-detail"></div></div>':warning('当前来源没有行动记录，可更换来源查看。'))
    const prior=runs.find(r=>r.id===selected)
    if(runs.length)void select(prior?.id??runs[0].id,!!prior)
  }
  async function load(focus?:{spirit:string,branch?:Branch,trace?:Trace},refresh=false){
    const signal=start()
    host.innerHTML=warning('正在读取实录…')
    try{
      if(refresh||!identity||!stage&&!state){
        const [records,theater]=await Promise.allSettled([request<State>('state',undefined,undefined,signal),request<TheaterView>('theater',undefined,undefined,signal)])
        if(signal.aborted)return
        state=records.status==='fulfilled'?records.value:undefined
        stage=theater.status==='fulfilled'?theater.value:undefined
        errors=[records,theater].flatMap(r=>r.status==='rejected'?[problem(r.reason)]:[]).join(' · ')
        if(!state&&!stage)throw Error(errors)
      }
      if(focus){
        source=focus.branch?.show??''
        actor=focus.branch?.actor??(!source?focus.spirit:'')
        selected=focus.trace?.id??''
        round=focus.trace?.round??0
      }
      if(source&&stage?.show?.id!==source){
        const data=await request<TheaterView>('theater?id='+encodeURIComponent(source),undefined,undefined,signal)
        if(signal.aborted)return
        stage=data
      }
      show=source&&stage?.show?.id===source?stage.show:undefined
      if(source&&!show||!source&&!state){
        host.innerHTML=warning(errors||'当前实录来源不可用')+reload
        return
      }
      all=show?show.runs.map((r,i)=>({id:r.id,actor:r.actor,name:show!.cast.find(c=>c.id===r.actor)?.name??'未关联',order:i+1,kind:kinds[r.kind]??r.kind,when:'刻度 '+r.tick,status:r.status})):
        (state?.records??[]).map((r,i)=>({id:r.id,actor:r.name,name:r.name,order:i+1,kind:runType(r),when:time(r.started),status:r.status}))
      if(focus?.trace&&!all.some(r=>r.id===selected&&r.actor===actor)){
        selected=''
        host.innerHTML=warning('当前来源没有与这份经历对应的行动，原件仍可阅读。')+reload
        return
      }
      draw()
    }catch(e){if(!signal.aborted)host.innerHTML=warning(problem(e))+reload}
  }
  host.addEventListener('toggle',e=>{
    const item=e.target as HTMLDetailsElement
    if(item.open&&item.dataset.raw&&!item.querySelector('pre')){
      const value=raw[Number(item.dataset.raw)]
      item.insertAdjacentHTML('beforeend',typeof value==='string'?'<pre>'+esc(value)+'</pre>':json(value))
    }
  },true)
  host.onchange=e=>{
    const {dataset,value}=e.target as HTMLSelectElement
    switch(dataset.evidence){
      case 'source':source=value;actor='';selected='';void load();break
      case 'actor':actor=value;draw();break
      case 'action':void select(value);break
    }
  }
  host.onclick=e=>{
    const b=(e.target as Element).closest('button')
    if(!b)return
    if(b.dataset.run)void select(b.dataset.run)
    if(b.dataset.round!==undefined&&detail){round=Number(b.dataset.round);display()}
    if(b.dataset.evidence==='refresh')void load(undefined,true)
  }
  return {show(spirit:string,refresh=false,branch?:Branch,trace?:Trace){
    const key=JSON.stringify([spirit,branch?.show,branch?.actor])
    const changed=key!==identity
    if(changed||refresh||trace)void load(changed||trace?{spirit,branch,trace}:undefined,true)
    identity=key
  }}
}
