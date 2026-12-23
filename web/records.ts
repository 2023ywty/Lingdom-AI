import {reading} from './reading'
import {lastOutput,reasoningReport} from './response'
import {bindTrace,traceCount} from './trace'
import type {State,Detail,Entry,Live,Usage,Request} from '../server/store.ts'
import {btn,el,esc,help,json,n,time} from './ui'
import {httpView} from './http'
import type {Receipt} from '../server/http.ts'
import {searchView} from './search'
import type {SearchRecord} from '../server/search.ts'
import {picture} from './pictures'
import {groupMaterials} from '../server/materials.ts'
import {comparison,describeMaterials,equality as change} from './compare'
import {differences} from './patch'
import type {Preview} from '../server/patch.ts'
import {messages,choices} from './interactions'
import {waitView} from './clock'
import {icon} from './marks'
import {model,fold,pre,prose,entries,tool,toolTitle,meta,heart,runType,status} from './mind'
export {model,fold,pre,prose,showMinds,status} from './mind'

export const seconds=(ms?:number)=>ms==null?'—':n(ms/1000)+' 秒'
const metrics=(values:Record<string,string>)=>`<div class="measure">${Object.entries(values).map(([k,v])=>`<div><small>${k}</small><strong>${v}</strong></div>`).join('')}</div>`
type RecordRow=State['records'][number]
const filters=new Map<string,{text:string,status:string}>()
export const filtersView=`<div class="row filters">
  <input type="search" id="findRecord" aria-label="搜索记录" placeholder="搜索模型、目录、系统文字与结果">
  <select id="filterStatus" aria-label="运行状态"><option value="">全部状态</option>
  ${Object.entries(status).map(([key,value])=>`<option value="${key}">${value}</option>`).join('')}</select>
</div><div class="hint" id="totals"></div><div id="historyList"></div>`
export function bindRecords(rows:RecordRow[],name:string){
  const ordinals=new Map(rows.map((r,i)=>[r.id,rows.length-i]))
  const filter=filters.get(name)??{text:'',status:''}
  filters.set(name,filter)
  const field=el<HTMLInputElement>('findRecord'),select=el<HTMLSelectElement>('filterStatus')
  field.value=filter.text;select.value=filter.status
  function draw(){
    filter.text=field.value;filter.status=select.value
    const word=filter.text.trim().toLowerCase()
    const visible=rows.filter(r=>(!filter.status||filter.status===r.status)&&(!word||
      [r.id,r.model,model(r.model),r.effort,r.system,'project' in r?r.project?.directory:undefined,r.error,r.final].some(t=>t?.toLowerCase().includes(word))))
    const missing=visible.filter(r=>r.total==null).length
    const sum=visible.reduce((a,r)=>a+(r.total??0),0)
    el('totals').textContent=`${visible.length} / ${rows.length} 次 · 已知 ${n(sum)} Token`+(missing?' · '+missing+' 次用量未知':'')
    el('historyList').innerHTML=list(visible,ordinals)||help('没有符合条件的记录。')
  }
  field.oninput=draw;select.onchange=draw;draw()
}
function list(rows:RecordRow[],ordinals:Map<string,number>){
  return rows.map(r=>`<button class="record" data-do="detail" data-id="${r.id}">
    <span class="ordinal">${String(ordinals.get(r.id)).padStart(2,'0')}</span>
    <span class="grow"><span class="row"><strong>${esc(model(r.model))} · ${esc(r.effort)}</strong>
    <small>${r.started?time(r.started):''}</small></span>
    <span class="excerpt">${esc(r.final?.replace(/\*\*/g,'')||r.error||lastOutput(r))}</span>
    <span class="hint">${runType(r)} · ${r.rounds} 次思考 · ${r.total==null?'用量未知':n(r.total)+' Token'}${r.status==='done'?' · 回执累计 '+seconds(r.elapsed):' · '+status[r.status]}</span></span>${icon('chevron',15)}</button>`).join('')
}
type Row={at:number,ms?:number,event:unknown[]}
const decisions:Record<string,string>={waiting:'等待确认',allowed:'已允许',denied:'已拒绝',cancelled:'已取消',expired:'确认超时',closed:'进程退出，未执行'}
function approval(live:Live){
  const p=live.pending!
  if(p.wait)return '<div class="approval"><strong>计时中 · '+esc(live.name)+'</strong>'+
    meta('第 '+live.round+' 次思考 · '+p.call)+waitView(p.wait,p.token)+
    help('提前结束只唤回本次等待。后续推理仍可能使用订阅。')+'</div>'
  if(p.question)return '<div class="approval"><strong>等待答复 · '+esc(live.name)+'</strong>'+
    meta('第 '+live.round+' 次思考 · '+p.call)+prose(p.question)+choices(p.options)+
    '<textarea id="toolInput" rows="3" aria-label="答复" placeholder="输入答复"></textarea>'+
    help('答复将保存并交给模型。跳过后模型可继续思考。'+new Date(p.expires).toLocaleTimeString('zh-CN',{hour12:false})+' 前未处理将停止行动。')+
    '<div class="row">'+btn('answer','提交答复','primary',undefined,p.token)+btn('skip','跳过','plain',undefined,p.token)+'</div></div>'
  return '<div class="approval"><strong>等待确认 · '+esc(live.name)+' · '+esc(p.tool)+'</strong>'+
    meta('第 '+live.round+' 次思考 · '+p.call)+(p.preview?differences(p.preview)+fold('补丁参数',json(p.args)):json(p.args))+
    help('仅决定本次调用。拒绝后模型会收到结果并继续思考。'+new Date(p.expires).toLocaleTimeString('zh-CN',{hour12:false})+' 前未处理将停止行动。')+
    '<div class="row">'+btn('allow','允许这一次','primary',undefined,p.token)+btn('deny','拒绝这一次','plain',undefined,p.token)+'</div></div>'
}
function callStatus(call:Entry,matches:unknown[][]){
  const reject=matches.find(e=>e[0]==='tool_rejected'),end=matches.find(e=>e[0]==='tool_end')
  const result=end?.[4] as {results?:{ok:boolean}[],结果?:{正文?:string}[]}|undefined
  const partial=call.name==='select_context'&&Array.isArray(result?.results)&&result.results.some(s=>s?.ok)
    ||(call.name==='read_letters'||call.name==='read_documents')&&Array.isArray(result?.结果)&&result.结果.some(s=>typeof s?.正文==='string')
  const decision=matches.filter(e=>e[0]==='approval').at(-1)?.[3]
  const state=decision&&decision!=='allowed'?decisions[String(decision)]??'授权状态未知':reject?'未执行':end?end[3]?'成功':partial?'部分成功':'失败':matches.some(e=>e[0]==='tool_begin')?'未见结束记录':'未见执行记录'
  return {state,reject,end}
}
function toolActivity(req:Request,items:Entry[]|undefined,rows:Row[],next:Request|undefined,later:Row[]){
  const briefs:string[]=[]
  const calls=items?.filter(item=>item.type==='function_call')
  const events=rows.map(r=>r.event).filter(Array.isArray)
  const started=events.filter(e=>e[0]==='tool_begin')
  const list=(names:string[])=>names.join('、')||'无'
  const {registered,visible,access}=req.tools??{registered:[],visible:[],access:undefined}
  const modes=access?Object.entries(access).map(([name,mode])=>name+' · '+(
    mode==='off'?'本次关闭':mode==='initial'?'起始加载':visible.includes(name)?'按需已加载':'可按需加载'
  )):[]
  const raw=fold('工具 · 声明 '+visible.length+' 项 · 进入处理 '+started.length+' 次',
    (req.tools?meta('已注册 · '+list(registered))+modes.map(meta).join('')+meta('调用前声明 · '+list(visible)):meta('缺少工具声明记录'))+
    (calls?.length?calls.map(call=>{
      const id=call.call_id
      const qualified=[call.namespace,call.name].filter(Boolean).join('.')
      const label=tool(call)||qualified
      const matches=id?events.filter(e=>e[1]===id):[]
      const {state,reject,end}=callStatus(call,matches)
      const http=call.name==='http_request'?end?.[4] as Receipt|undefined:undefined
      const search=call.name==='web_search'?end?.[4] as SearchRecord|undefined:undefined
      const preview=matches.find(e=>e[0]==='patch')?.[4] as Preview|undefined
      const paired=(item:Entry)=>!!id&&item.type==='function_call_output'&&item.call_id===id
      const wire=later.filter(row=>row.event?.[0]==='wire')
      const encoded=wire.some(row=>{
        const input=(row.event[3] as {input?:Entry[]})?.input
        return Array.isArray(input)&&input.some(paired)
      })
      const delivery=encoded?'下一次编码请求含回执':next?.input.some(paired)?'已加入下一次脑海，未在编码请求中确认':
        next?'下一次输入无独立回执':'尚无下一次请求'
      const result=end?.[4] as {output?:{text?:string}[],code?:number,error?:string}|undefined
      const stream=call.name==='terminal'&&Array.isArray(result?.output)?result.output.map(x=>x?.text).join(''):''
      const code=result?.code!=null?' · 退出码 '+result.code:''
      const sample=stream||result?.error||reject?.[2]||(!http&&!search&&!preview&&result!=null?JSON.stringify(result,null,2):'')
      const text=String(sample||'')
      const excerpt=text.split('\n',5).slice(0,4).join('\n').slice(0,400)
      briefs.push('<div class="outcome"><div class="line"><strong>工具执行 · '+esc(label)+'</strong><span>'+esc(state+code)+'</span></div>'+
        (preview?differences(preview):excerpt?pre(excerpt)+(excerpt.length<text.length?fold('展开完整结果',pre(text)):''):'')+
        '<div class="line"><strong>回执去向</strong>'+(encoded?'<button class="under" data-step="1">下一次编码请求含回执 →</button>':meta(delivery))+'</div></div>')
      return '<h3>'+esc(call.name)+' · '+state+'</h3>'+meta('调用编号 · '+id)+meta(qualified+' · 模型已请求 · '+(end?'已记录处理结果 · ':'')+delivery)+
        (preview?fold(end?.[3]?'已应用的差异':'预览差异 · 未确认应用',differences(preview)):'')+
        (reject?meta(String(reject[2])):http?.key?httpView(http)+btn('http_request','查看通信记录','under','network',http.key):search?.key?searchView(search):end?.[4]!=null?json(end[4]):'')
    }).join(''):meta(calls?'模型没有请求工具':'尚无完整模型回执')))
  return briefs.join('')+raw
}
function incomplete(events:unknown[]=[],fallback=''){
  const rows=(events as Row[]).map(row=>row.event).filter(Boolean)
  const has=(key:string)=>rows.some(e=>e[0]===key)
  const text=rows.filter(e=>e[0]==='text'&&typeof e[1]==='string').map(e=>e[1]).join('')||fallback
  const state=has('completed')||has('wire_done')?'已观察到响应完成':
    has('created')?'服务端已创建响应':'未观察到服务端创建响应'
  const usage=rows.find(e=>e[0]==='completed')?.[2] as Usage|undefined
  return help(state+'。'+(has('wire_cancelled')?'Core 已关闭本地响应流。':'')+
    (has('completed')||has('wire_done')?'':'远端是否停止未知。')+
    (usage?.total_tokens!=null?'完成事件报告 '+n(usage.total_tokens)+' Token。':'本次用量未知。'))+
    (text?fold('已收到的文字 · 无完整回执',prose(text)):'')
}
const position=(start:number,end:number)=>end===start+1?'第 '+end+' 项':'第 '+(start+1)+'–'+end+' 项'
function materials(req:Request){
  if(!req.parts)return entries(req.input)
  const groups=groupMaterials(req)
  if(!groups)return help('材料范围与输入不一致，按原始输入展示。')+entries(req.input)
  return [...groups].map(([key,{start,source,items}])=>{
    const label=items.length?position(start,start+items.length):'空材料'
    return '<h3>'+esc(key)+'</h3>'+meta(label+' · 来源 · '+source)+entries(items)
  }).join('')
}
function alignment(event:unknown[],req?:Request){
  const wire=(event[3] as {input?:Entry[]})?.input
  if(!req||!Array.isArray(wire)||!Array.isArray(event[4]))return ''
  const changes=event[4] as {planned:number[],encoded:number[]}[]
  const describe=(items:Entry[],[a,b]:number[])=>position(a,b)+'（'+items.slice(a,b).map(x=>[x.role,x.type].filter(Boolean).join(' ')).join('、')+'）'
  const rows=changes.map(change=>{
    const {planned:a,encoded:b}=change
    if(!Array.isArray(a)||!Array.isArray(b))return help('差异记录不完整')
    if(a[0]===a[1])return meta('编码后新增 '+describe(wire,b))
    if(b[0]===b[1])return meta('编码后移除原输入 '+describe(req.input,a))
    return meta('原输入 '+describe(req.input,a)+' → 编码后 '+describe(wire,b))
  })
  return fold('Core 编码前后 · '+req.input.length+' → '+wire.length+' 项',
    help('按完整 input 项比对。系统文字在调用前单列，可能由 Core 加入 input。')+
    (rows.join('')||meta('输入项完全一致')))
}
function parallel(event:unknown[]){
  const [a,b]=event.slice(1) as [string,number|null,[number,number]][]
  const label=([id,index,[start,end]]:typeof a)=>id+(index==null?'':' 第 '+(index+1)+' 项')+' · '+(end-start)+' μs'
  const overlap=Math.max(0,Math.min(a[2][1],b[2][1])-Math.max(a[2][0],b[2][0]))
  return meta(label(a))+meta(label(b))+meta('执行区间重叠 '+overlap+' μs，含等待时间')
}
function waitLabel(rows:Row[],event:unknown[]){
  const state=String(event[3])
  const label=({waiting:'开始等待',elapsed:'到时',interrupted:'提前结束',expired:'本轮超时'}[state]??decisions[state])
  const result=rows.find(r=>r.event?.[0]==='tool_end'&&r.event[1]===event[1])?.event[4] as {elapsedMs?:number}|undefined
  const elapsed=state!=='waiting'&&typeof result?.elapsedMs==='number'?'，实际 '+result.elapsedMs+' ms':''
  return ' · '+label+' · 计划 '+event[6]+' ms'+elapsed+' · '+event[1]
}
function timeline(events:unknown[]=[],req?:Request){
  const rows=events as Row[]
  const start=rows[0]?.at
  if(!start)return ''
  const labels:Record<string,string>={patch:'补丁预览',wait:'计时',paused:'保存脑海并暂停',pause_requested:'请求本轮后暂停',resumed:'从暂停点续发',input:'交互输入',parallel_reads:'并行读取',approval:'工具授权',stop_requested:'请求停止',forced_exit:'强制结束',prepared:'请求准备',wire:'Core 编码请求',created:'服务端创建响应',model:'服务端模型',limits:'额度快照',item:'输出项完成',completed:'响应流完成',receipt_saved:'回执保存',worker_exit:'进程退出',failed:'失败',wire_done:'传输完成',wire_failed:'传输失败',branch:'分出思维',tool_step:'开始批内操作',tool_step_end:'结束批内操作',tool_rejected:'未执行工具调用',tool_begin:'开始处理工具调用',tool_end:'结束处理工具调用',local_end:'本地结束等待',wire_cancelled:'Core 已关闭本地响应流',trace_error:'追踪异常',text:'首段文字',arguments:'工具参数开始'}
  const seen=new Set<string>()
  const steps=rows.flatMap(({at,event})=>{
    if(!event)return []
    const key=String(event[0])
    if(key==='mind_tool'){
      const phase=event[2]==='applied'?'已应用':'准备写入'
      return [{stamp:at,html:fold('暂停点 · '+toolTitle(String(event[1]))+' · '+phase+' · '+time(at),
        json({操作:event[1],参数:event[3],结果:event[4],原版本:event[5]}))}]
    }
    const label=key==='failed'&&event[1]==='手动停止'?'手动停止已记录':
      key==='failed'&&String(event[1]).startsWith('单次推理超时')?'推理超时已记录':labels[key]
    if(!label)return []
    const tool=key==='patch'?' · '+event[1]:key==='wait'?waitLabel(rows,event):
      key==='input'?' · '+({waiting:'等待答复',answered:'已答复',skipped:'已跳过',expired:'答复超时'}[String(event[3])]??decisions[String(event[3])])+' · '+event[1]:
      key==='approval'?' · '+decisions[String(event[3])]+' · '+event[2]+' · '+event[1]:
      key==='tool_step'||key==='tool_step_end'?' · '+event[1]+' · 第 '+(Number(event[3])+1)+' 项'+(event[4]===false?' · 失败':''):
      key==='tool_rejected'?' · '+event[3]+' · '+event[1]+' · '+event[2]:
      key==='tool_begin'||key==='tool_end'?' · '+String(event[2])+' · '+event[1]+(event[3]===false?' · 有失败项':''):''
    if(['text','arguments'].includes(key)&&seen.has(key))return []
    seen.add(key)
    const stamp=key.startsWith('wire')?Number(event[2]):at
    const detail=key==='parallel_reads'?parallel(event):key==='wire'?alignment(event,req)+fold('编码后的请求 JSON',json(event[3])):key==='branch'?meta(String(event[1])+' → '+String(event[2])):''
    // Preserve both raw timestamps. The worker and server can disagree by a millisecond.
    let order=stamp
    if(key==='approval'||key==='input'||key==='wait'||key==='patch'){
      const timeOf=(type:string)=>rows.find(r=>r.event?.[0]===type&&r.event[1]===event[1])?.at
      order=Math.max(timeOf('tool_begin')??0,Math.min(stamp,timeOf('tool_end')??Infinity))
    }
    return [{stamp:order,html:meta((stamp>=start?'+':'')+(stamp-start)+' ms · '+label+tool+(order===stamp?'':' · 按调用先后排列'))+detail}]
  })
  return fold('推理时间线 · '+steps.length+' 个节点',steps.sort((a,b)=>a.stamp-b.stamp).map(s=>s.html).join(''))
}
function contextStats(d:Detail,i:number){
  const m=d.measurements?.[i]
  if(!m)return ''
  const c=m.comparison,u=d.receipts[i]?.usage
  const identity=m.identity
  const hit=u&&u.input_tokens>0&&u.cached_input_tokens!=null&&u.cached_input_tokens>=0&&u.cached_input_tokens<=u.input_tokens
    ?'（'+n(100*u.cached_input_tokens/u.input_tokens)+'%） · 未命中 '+n(u.input_tokens-u.cached_input_tokens)+' Token':''
  const prefix=c?meta('与'+(i?'上一次请求':d.variantOf?'对照来源':'重试来源')+'比较 · '+(c.prefix===m.items&&c.prefix===c.items?'input 全部相同':'连续相同 '+c.prefix+' 项，原有 '+c.items+' 项')
    +' · 缓存键'+change(c.sameKey)):''
  return fold('上下文占用 · '+m.items+' 项 · '+n(m.inputBytes)+' B',
    meta('input 数组 '+n(m.inputBytes)+' B · 工具声明 '+n(m.declarationBytes)+' B')+prefix+
    (identity?meta('线程'+change(identity.thread)+' · 会话'+change(identity.session)+' · 回合'+change(identity.turn)):'')+
    (c?describeMaterials(d.materials[i]):'')+
    (c?.changes.length?meta('编码后 input 按位置比较 · '+c.changes.join(' / ')):'')+
    meta('回执输入 '+n(u?.input_tokens)+' Token · 缓存命中 '+n(u?.cached_input_tokens)+' Token'+hit)+
    comparison(d.summary.id+':'+(i+1))+help('按最后一次捕获的紧凑 JSON 计算 UTF-8 字节。声明包括 input 内的工具项与顶层工具列表。前缀仅比较 input 的完整项。'))
}
function usage(u?:Usage|null){
  return u?`<div class="hint">输入 ${n(u.input_tokens)}（缓存 ${n(u.cached_input_tokens)} · 写入 ${u.cache_write_input_tokens==null?'—':n(u.cache_write_input_tokens)}） · 输出 ${n(u.output_tokens)}（推理 ${n(u.reasoning_output_tokens)}）</div>`:help('没有用量回执')
}
// A returned tool call and a completed execution are separate observations.
function roundLabel(items:Entry[]|undefined,rows:Row[],waiting:boolean){
  if(!items)return waiting?'等待回执':'回执不完整'
  const calls=items.filter(x=>x.type==='function_call')
  if(!calls.length)return items.some(x=>x.type==='message')?'文字输出':'模型回执'
  return calls.map(call=>{
    const events=rows.map(r=>r.event).filter(e=>e?.[1]===call.call_id)
    let label=tool(call)||'工具'
    if(call.name&&label!==call.name)label+=' · '+call.name
    const status=callStatus(call,events).state
    return status==='成功'?label:label+' · '+status
  }).join(' / ')
}
export function report(d:Detail,live:Live|undefined,controls:string){
  const r=d.summary
  function sum(key:keyof Usage){
    if(r.total==null||d.receipts.some(x=>x.usage?.[key]==null))return
    return d.receipts.reduce((a,x)=>a+x.usage![key],0)
  }
  const inputTokens=sum('input_tokens'),cached=sum('cached_input_tokens')
  const valid=cached!=null&&inputTokens!=null&&cached>=0&&cached<=inputTokens
  const cache=valid&&inputTokens?n(100*cached/inputTokens)+'%':'—'
  const calls=d.receipts.flatMap(x=>x.items.filter(e=>e.type==='function_call'))
  const ends=d.events.flat().filter(x=>(x as Row)?.event?.[0]==='tool_end')
  return `<div id="monitor" class="workbench">
    ${metrics({'思考':r.rounds+' 次','总 Token':n(r.total??undefined),'回执累计用时':seconds(r.elapsed),'输入':n(inputTokens),'输出':n(sum('output_tokens')),'其中推理':n(sum('reasoning_output_tokens')),'缓存输入':n(cached),'未缓存输入':valid?n(inputTokens-cached):'—','命中占比':cache})}
    <div class="column"><div class="controls">${controls}</div>
    ${d.projectMissing?help('工作目录不可用或已被替换。暂停中的行动可以重新接入后续发。'):''}
    ${live?.waitingTick?help('等待刻度 '+live.waitingTick+' · 当前未发起新的模型请求。等待刻度期间只能停止，不能立即保存暂停点。'):''}
    ${'delivery' in r&&r.delivery?fold('触发刻度 '+r.delivery.tick+' · 合并事件',json(r.delivery)):''}
    ${live?.communicating?help('正在等待 HTTP 响应'):''}
    ${live?.searching?help('正在等待网络搜索回执'):''}
    ${live?.watch?help('正在监听 '+live.watch.path+' · 最多 '+live.watch.ms+' ms') :''}
    ${live?.pausing?help('已请求本轮后暂停。当前工具仍会执行，若模型直接给出最终回答则结束。'):''}
    ${d.pause&&!d.projectMissing?help((d.pause.reason==='input'?'思考已结束，另有待答问题或待发送输入':d.pause.reason==='manual'?'已按要求暂停':'本段推理次数已用完')+'。第 '+d.pause.after+' 次思考后的脑海已保存，等待续发。'):''}
    ${d.forced?help('停止等待超时或通知失败，进程已强制结束。'):''}
    ${live?.pending?approval(live):live&&!live.waitingTick?`<div class="note"><i class="dot busy"></i> ${live.stopping?'正在停止':live.round?'正在进行第 '+live.round+' 次思考':'正在连接 Core'}<div class="stream">${esc(live.text)}</div></div>`:''}
    ${messages(d,!!d.pause||!!live&&!live.stopping&&!live.closed)}
    ${r.error?`<p class="error">${esc(r.error)}</p>`:''}
    <div id="plot"></div>
    <div class="line hint"><span class="tag">${status[r.status]}</span><span>工具请求 ${calls.length} 次 · 处理回执 ${ends.length} 次</span><span>↑ ↓ 切换轮次</span></div>
    ${r.final?'<div class="answer"><div class="line"><strong>最后输出</strong>'+btn('fullAnswer','查看全文','under','open')+'</div>'+reading(r.final)+'</div>':''}
    ${meta('开始于 '+time(r.started))}
    ${r.toolAccess?btn('environment',d.pause?'查看与修改环境':'查看环境','under','box',r.id):''}
    ${live||d.pause?btn('terminal','使用行动环境启动终端','under','terminal',r.id):''}
    ${d.images?.length?fold('本次附图 · '+d.images.length,d.images.map((x,i)=>picture(x.url,'图像/'+(i+1)+' · '+(x.send?'随首轮发送':'仅供构思选取')+' · '+x.detail+' · '+x.width+' × '+x.height)).join('')):''}
    ${d.environmentChanges?.length?fold('环境变化 · '+d.environmentChanges.length,json(d.environmentChanges)):''}
    ${r.project?help('工作目录 · '+r.project.directory):''}
    ${r.steps?meta('首段最多 '+r.steps+' 次推理')+d.segments.map(s=>s.error?help('第 '+s.after+' 次后续发未启动 · '+s.error):meta('第 '+s.after+' 次后续发 · 本段最多 '+s.steps+' 次')+(s.text?fold('追加输入',pre(s.text)):'')).join(''):''}
    ${r.total==null&&d.receipts.some(x=>x.usage)?help('已有用量回执合计 '+n(d.receipts.reduce((sum,x)=>sum+(x.usage?.total_tokens??0),0))+' Token，行动总量未知。'):''}
    ${fold('系统上下文',r.system===undefined?help('未记录'):prose(r.system))}
    ${fold('运行时的原点',d.origin==null?help('缺少独立原点副本，未用当前内容代替。'):pre(d.origin))}
    ${meta(r.id)}
    </div>
    <div id="traceFocus" class="column">${traceCount(d)?'':help(live?'正在准备第一次请求':'没有逐轮记录')}</div>
  </div>`
}
export function bindReport(d:Detail,live?:Live){
  const r=d.summary
  const labels=Array.from({length:traceCount(d)},(_,i)=>roundLabel(d.receipts[i]?.items,(d.events[i]??[]) as Row[],!!live))
  bindTrace(d,labels,i=>{
    const req=d.requests[i],out=d.receipts[i]
    const ms=out?.duration_ms
    const when=(t:number)=>new Date(t).toLocaleTimeString('zh-CN',{hour12:false})
    const timeLabel=[req?.at,out?.at].filter(x=>Number.isFinite(x)).map(t=>when(t!)).join(' → ')
    const lastHeart=!req&&i===d.receipts.length-1?d.history.find(m=>m.thoughts.at(-1)?.response_id===out?.response_id)?.heart:null
    const input=req?meta('Core 调用前 · '+req.thought+(req.tick!=null?' · 刻度 '+req.tick:''))+meta('系统上下文')+prose(req.base)+materials(req)+fold('请求 JSON',json(req)):
      lastHeart?help('来自这段思维最后保存的脑海。')+heart(lastHeart):help('当时未单独留存这一轮的请求。')
    const wire=(d.events[i] as Row[]|undefined)?.findLast(row=>row.event[0]==='wire')?.event[3] as {input?:Entry[]}|undefined
    const report=reasoningReport(wire?.input,out)
    return `<div class="hint">${timeLabel?timeLabel+' · ':''}${seconds(ms)}${out?.usage?' · '+n(out.usage.total_tokens)+' Token':''}</div>
      ${report?meta(report):''}
      ${out?usage(out.usage):help(live?'等待回执':'未收到完整回执')}
      <div class="line focusTitle"><strong>${out?.items.some(x=>x.type==='function_call')?'模型请求':'模型输出'}</strong></div>
      ${out?entries(out.items.filter(x=>x.type!=='reasoning'),true):''}
      ${!out&&!live?incomplete(d.events?.[i],d.stop?.round===i+1?d.stop.text:''):''}
      ${i>0&&req&&d.requests[i-1]?.thought!==req.thought?meta('分支思维 · '+req.thought):''}
      ${req?toolActivity(req,out?.items,(d.events?.[i]??[]) as Row[],d.requests[i+1],(d.events[i+1]??[]) as Row[]):''}${contextStats(d,i)}${timeline(d.events?.[i],req)}${fold('请求上下文',input)}${d.events?.[i]?.length?fold('推理事件 · '+d.events[i].length,json(d.events[i])):''}${out?fold('原始回执',json(out)):''}`
  })
}
