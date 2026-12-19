import type {Event,Performance,Phase,TheaterView} from '../../server/theater/contract.ts'
import type {Detail} from '../../server/store.ts'
import {btn,el,esc,n,round,time,modal} from '../ui'
import {entries,fold,prose} from '../mind'
import {icon} from '../marks'
import {heading,description,modelName,cost} from './prepare'

const stages:Record<Phase,string>={ready:'待开幕',opening:'同时唤醒中',running:'演出中',paused:'已暂停',ended:'已落幕'}
const kinds:Record<string,string>={open:'开幕',opening:'开幕唤醒',finish:'落幕',letter:'来信',mail:'收信',prop:'道具',tick:'时点',wake:'唤醒',pause:'暂停',resume:'继续',error:'异常',failure:'传递失败',sent:'寄信',ready:'入场',start:'发起行动',result:'行动结果',settings:'参数',plan:'事项',judgment:'传递判断',append:'追加',interrupt:'中断'}
const status:Record<string,string>={running:'进行中',done:'已结束',failed:'失败',interrupted:'中断',paused:'暂停',limited:'已达上限',stopped:'停止',repeated:'输入重复'}
const address=(s:Performance,actor?:string)=>s.cast.find(c=>c.id===actor)?.address??actor??''
const clock=(ms:number)=>new Date(ms).toLocaleTimeString('zh-CN',{hour12:false})
const label=(e:Event)=>kinds[e.kind]??e.kind
const raw=(x:unknown)=>'<pre>'+esc(JSON.stringify(x,null,2))+'</pre>'

export function library(v:TheaterView,id:string){
  const entry=(type:string,key:string,title:string,meta:string)=>
    `<button data-do="${type}" data-id="${esc(key)}" aria-current="${key===id}"><strong>${esc(title)}</strong><small>${esc(meta)}</small></button>`
  return btn('new','新建剧场','pale full','add')+`<h3>剧场<span>${v.scripts.length}</span></h3><nav>
    ${v.scripts.map(s=>entry('script',s.id,s.title,modelName(s.model)+' · '+s.id.slice(-5))).join('')||'<small>保存后可在此复用。</small>'}
    </nav><h3>场次<span>${v.shows.length}</span></h3><nav>
    ${v.shows.map(s=>entry('show',s.id,s.title,stages[s.phase]+' · '+time(s.created)+' · '+s.id.slice(-5))).join('')||'<small>尚无场次</small>'}</nav>`
}

export function roomHeader(s:Performance){
  const ready=s.phase==='ready',end=s.phase==='ended',paused=s.phase==='paused'
  const waiting=s.runs.some(r=>r.pending)?'请先在后台答复或跳过问题':''
  const blocked=waiting||(s.retryRequired?'需要先核对并重试中断的行动':
    s.runs.some(r=>r.status==='paused')?'需要先继续暂停的行动':s.runs.some(r=>r.status==='running')?'等待在途行动结束':'')
  const disabled=(reason:string)=>reason?'disabled title="'+reason+'"':''
  const controls=(ready?btn('open','同时唤醒','primary','play'):end?'':paused?btn('resume','继续','primary','play','',disabled(waiting))+
    btn('step','推进一刻','plain','chevron','',disabled(blocked)):btn('pause','暂停','plain'))+
    (end?'':btn('end','落幕','danger','stop'))+btn('reuse','复用场次','plain','cycle')
  return heading('场次　·　'+esc(s.id.slice(-8))+'　/　'+stages[s.phase],s.title,
    [time(s.created),'第 '+s.tick+' 时点',s.cast.length+' 个分支',s.next&&!paused&&!end?'下一时点 '+clock(s.next):''].filter(Boolean).join('　·　'),controls)
}

export function overview(s:Performance){
  return `<div class="split"><section class="column"><div class="caption">${icon('nodes')}入场分支</div>
    ${s.cast.map(c=>fold(c.address+'　·　'+modelName(c.model??s.script.model),
      '<p class="hint">'+esc(c.id)+'</p>'+raw(c.fields??{version:c.version})+(c.entry?prose(c.entry):''))).join('')}
    ${s.phase==='ready'?'<p class="notice">'+cost+'</p>':''}</section>
    <section class="column">${description(s.script)}</section></div>`
}

export function backstage(s:Performance){
  const known=s.runs.filter(r=>r.total!=null),sum=known.reduce((sum,r)=>sum+r.total!,0)
  const tools=(s.phase==='paused'||s.phase==='ready')&&!s.runs.some(r=>r.status==='running')
  return `<div class="split logs"><section class="column"><div class="line"><div class="caption">${icon('pulse')}行动 · ${s.runs.length}</div>
    <span class="hint">${s.queued} 项待处理　·　${known.length!==s.runs.length?'已知 ':''}${known.length?n(sum):'—'} Token</span>
    ${tools?btn('tools','场内操作','pale','settings'):''}</div>
    ${s.reason?'<p class="notice">'+esc(s.reason)+'</p>':''}
    ${s.runs.toReversed().map(r=>`<article>
      <button class="run" data-do="run" data-id="${esc(r.id)}">
      <span class="number">${r.tick}</span><div class="grow"><strong>${esc(address(s,r.actor))}</strong>　${esc(kinds[r.kind]??r.kind)}
      <div class="hint">${esc(modelName(r))}　·　${n(r.total??undefined)} Token</div></div>
      <span class="hint">${esc(status[r.status]??r.status)}</span>${icon('chevron',15)}</button>
      ${r.error?'<p class="error">'+esc(r.error)+'</p>':''}
      ${r.pending&&s.phase!=='ended'?'<div class="ask">'+esc(r.pending.question)+btn('answer','答复','pale','chat',r.id)+btn('skip','跳过','quiet',undefined,r.id)+'</div>':''}</article>`).join('')||'<p class="hint">尚无行动</p>'}
    </section><section class="column">
      <div class="line"><div class="caption">${icon('clock')}所有事件</div>
      ${s.phase==='ended'||s.phase==='ready'?'':btn('idle',s.skipIdle?'空闲时跳转':'空闲时等待','under','cycle')}</div>
      ${s.events.toReversed().map(e=>`<article class="event"><small>${clock(e.at)}　·　${e.tick}　·　${esc(label(e))}　${esc(address(s,e.actor))}　${e.public?'公开':'后台'}</small>
        ${prose(e.text)}${e.run?btn('run','核对行动','under','open',e.run):''}</article>`).join('')}
    </section></div>`
}

export function showRun(d:Detail){
  const {summary:r}=d
  modal('行动 · '+r.name+'　'+modelName(r),`<div id="receipt">
    <p class="hint">${esc(r.id)}　·　${esc(status[r.status]??r.status)}　·　${n(r.total??undefined)} Token</p>
    ${r.error?'<p class="error">'+esc(r.error)+'</p>':''}
    ${r.final?'<div class="answer">'+prose(r.final)+'</div>':''}
    ${fold('行动配置与交互',raw(r)+raw(d.inbox))}
    ${d.requests.map((req,i)=>{
      const reply=d.receipts[i],u=reply?.usage
      return `<h3>第 ${i+1} 次请求　·　${clock(req.at)}　·　${n(u?.total_tokens)} Token</h3>
        <p class="hint">输入 ${n(u?.input_tokens)}　缓存输入 ${n(u?.cached_input_tokens)}　输出 ${n(u?.output_tokens)}　其中推理 ${n(u?.reasoning_output_tokens)}</p>
        ${fold('请求原文',raw(req))}${fold('事件与实际编码',raw(d.events[i]))}
        ${reply?fold('完整回执',raw(reply))+entries(reply.items,true):'<p class="hint">尚无回执</p>'}`
    }).join('')}
    </div>`)
}
