import type {Event,Performance,Phase,TheaterView} from '../../server/theater/contract.ts'
import type {Detail} from '../../server/store.ts'
import {sumUsage,usage,type Counts} from '../../server/usage.ts'
import {btn,el,esc,n,opt,round,time,modal} from '../ui'
import {entries,fold,prose} from '../mind'
import {icon} from '../marks'
import {heading,description,modelName} from './prepare'
import {boxLink,cost,environment} from './sandbox'

const stages:Record<Phase,string>={ready:'待开幕',opening:'唤醒中',running:'演出中',paused:'已暂停',ended:'已落幕'}
const kinds:Record<string,string>={silence:'主动沉默',dialogue:'对话',open:'开幕',opening:'开幕唤醒',finish:'落幕',letter:'来信',mail:'收信',prop:'道具',tick:'时点',wake:'唤醒',pause:'暂停',resume:'继续',error:'异常',failure:'传递失败',sent:'寄信',ready:'入场',start:'发起行动',result:'行动结果',settings:'参数',plan:'事项',judgment:'传递判断',append:'追加',interrupt:'中断',act:'场内行动'}
const status:Record<string,string>={running:'进行中',done:'已结束',failed:'失败',interrupted:'中断',paused:'暂停',limited:'已达上限',stopped:'停止',repeated:'输入重复'}
const address=(s:Performance,actor?:string)=>{
  const c=s.cast.find(c=>c.id===actor)
  return s.office&&c?c.address+' · '+c.name:c?.address??actor??''
}
const clock=(ms:number)=>new Date(ms).toLocaleTimeString('zh-CN',{hour12:false})
const label=(e:Event)=>kinds[e.kind]??e.kind
const raw=(x:unknown)=>'<pre>'+esc(JSON.stringify(x,null,2))+'</pre>'
function usageLine({round,received,total,unknown}:Counts){
  const known=round&&round===unknown?'暂无已知用量':'已知 '+n(total)+' Token'
  return n(round)+' 次请求 · '+n(received)+' 份回执 · '+known+(unknown?' · '+n(unknown)+' 次用量未知':'')
}

export function retryNotice(s:Performance){
  if(s.retryBlocked)return '无法单独重试请求。'+s.retryBlocked
  if(s.retryRequests?.length){
    const list=s.retryRequests.map(r=>'「'+address(s,r.actor)+'」的第 '+r.round+' 次请求').join('、')
    return '仅重试'+list+'。不重开其他分支，不重复执行已有工具调用。失败请求也可能已消耗额度。'
  }
  return s.retryRequired?'重试会重新发起中断的行动。文件写入、寄信和网络操作可能重复，请先核对后台记录。':''
}

export function library(v:TheaterView,id:string){
  const entry=(type:string,key:string,title:string,meta:string)=>
    `<button data-do="${type}" data-id="${esc(key)}" title="${esc(title)}" aria-current="${key===id}"><strong>${esc(title)}</strong><small>${esc(meta)}</small></button>`
  return btn('dialogue','双灵对话','primary full','chat')+btn('new','新建剧场','pale full','add')+btn('office','准备第一场','plain full','stars','','title="灵域科技 · 新抽取四个工位，不会自动开幕"')+`<h3>剧场<span>${v.scripts.length}</span></h3><nav>
    ${v.scripts.map(s=>entry('script',s.id,s.title,modelName(s.model)+' · '+s.id.slice(-5))).join('')||'<small>保存后可在此复用。</small>'}
    </nav><h3>场次<span>${v.shows.length}</span></h3><nav>
    ${v.shows.map(s=>`<div class="show-row">${entry('show',s.id,s.title,stages[s.phase]+' · '+time(s.created)+' · '+s.id.slice(-5))}${s.phase==='ended'||s.phase==='ready'?btn('delete','删除','quiet',undefined,s.id):''}</div>`).join('')||'<small>尚无场次</small>'}</nav>`
}

export function roomHeader(s:Performance){
  const ready=s.phase==='ready',end=s.phase==='ended',paused=s.phase==='paused'
  const active=s.runs.filter(r=>r.status==='running').length
  const waiting=s.retryBlocked||(s.runs.some(r=>r.pending)?'请先在后台答复或跳过问题':(s.office||s.sandbox)&&active?'等待在途行动停稳':'')
  const blocked=waiting||(s.retryRequired||s.retryRequests?.length?'需要先核对并重试中断的行动':
    s.runs.some(r=>r.status==='paused')?'需要先继续暂停的行动':active?'等待在途行动结束':'')
  const disabled=(reason:string)=>reason?'disabled title="'+esc(reason)+'"':''
  const controls=(ready?btn('open',s.script.dialogue?'开始对话':s.office?'开幕':'同时唤醒','primary','play'):end?'':paused&&s.script.dialogue&&!blocked?btn('step','下一步 · '+address(s,s.cast[(s.tick+1)%2].id),'primary','chevron'):paused?btn('resume','继续','primary','play','',disabled(waiting))+
    btn('step','推进一刻','plain','chevron','',disabled(blocked)):btn('pause','暂停','plain'))+
    (end?'':btn('end','落幕','danger','stop'))+(s.office?(end?btn('office','再准备一场','plain','cycle'):''):btn('reuse','复用场次','plain','cycle'))
  const progress=ready?s.office?['全员固定 '+modelName(s.script.model),'暂未使用订阅']:[time(s.created),'第 '+s.tick+' 时点',s.cast.length+' 个分支']:
    ['第 '+s.tick+' 时点',s.runs.length+' 次行动',!end?active+' 次进行中':'',usageLine(sumUsage(s.runs))]
  return heading('场次　·　'+esc(s.id.slice(-8))+'　/　'+stages[s.phase]+'　/　'+(s.sandbox?boxLink(s.sandbox):'本机'),s.title,
    [...progress,s.next&&!paused&&!end?'下一时点 '+clock(s.next):''].filter(Boolean).join('　·　'),controls)
}

export function overview(s:Performance){
  return `<div class="split"><section class="column"><div class="caption">${icon('nodes')}入场分支</div>
    ${s.cast.map(c=>fold(address(s,c.id)+'　·　'+modelName(s.office?s.script.model:c.model??s.script.model),
      '<p class="hint">'+esc(c.id)+'</p>'+raw(c.fields??{version:c.version})+(c.entry?prose(c.entry):''))).join('')}
    ${environment(s.sandbox,s.phase==='ended')}
    ${s.phase==='ready'?'<p class="notice">'+cost(!!s.sandbox)+'</p>':''}</section>
    <section class="column">${description(s.script,!!s.office)}</section></div>`
}

export function backstage(s:Performance,actor=''){
  const runs=actor?s.runs.filter(r=>r.actor===actor):s.runs
  const events=actor?s.events.filter(e=>e.actor===actor):s.events
  const filter='<select id="logActor" aria-label="按灵筛选后台">'+opt('','全部分支')+s.cast.map(c=>opt(c.id,address(s,c.id),actor===c.id)).join('')+'</select>'
  const tools=(s.phase==='paused'||s.phase==='ready')&&!s.runs.some(r=>r.status==='running')
  return `<div class="split logs"><section class="column"><div class="line"><div class="caption">${icon('pulse')}行动 · ${runs.length}</div>${filter}
    <span class="hint">${s.queued} 项待处理</span>
    ${tools?btn('tools','场内操作','pale','settings'):''}</div>
    <p class="hint">${usageLine(sumUsage(runs))}</p>
    ${actor&&s.phase!=='ended'&&s.runs.some(r=>r.actor!==actor&&r.pending)?'<p class="notice">其他分支有待答问题，请切换到全部分支。</p>':''}
    ${s.reason?'<p class="notice">'+esc(s.reason)+'</p>':''}
    ${runs.toReversed().map(r=>`<article>
      <button class="run" data-do="run" data-id="${esc(r.id)}">
      <span class="number">${r.tick}</span><div class="grow"><strong>${esc(address(s,r.actor))}</strong>　${esc(kinds[r.kind]??r.kind)}
      ${r.retryOf?'　重试原行动第 '+n(r.retryRound)+' 次请求':''}
      <div class="hint">${esc(modelName(r))}　·　${usageLine(sumUsage([r]))}</div></div>
      <span class="hint">${esc(status[r.status]??r.status)}</span>${icon('chevron',15)}</button>
      <a class="under" target="_blank" rel="noopener" href="/agent?show=${encodeURIComponent(s.id)}&amp;run=${encodeURIComponent(r.id)}">查看 Agent 范式${s.script.dialogue==='native'?' · 对话交接':''} ↗</a>
      ${r.error?'<p class="error">'+esc(r.error)+'</p>':''}
      ${r.pending&&s.phase!=='ended'?'<div class="ask">'+esc(r.pending.question)+btn('answer','答复','pale','chat',r.id)+btn('skip','跳过','quiet',undefined,r.id)+'</div>':''}</article>`).join('')||'<p class="hint">尚无行动</p>'}
    </section><section class="column">
      <div class="line"><div class="caption">${icon('clock')}${actor?'分支事件':'所有事件'} · ${events.length}</div>
      ${s.script.dialogue||s.phase==='ended'||s.phase==='ready'?'':btn('idle',s.skipIdle?'空闲时跳转':'空闲时等待','under','cycle')}</div>
      ${events.toReversed().map(e=>`<article class="event"><small>${clock(e.at)}　·　${e.tick}　·　${esc(label(e))}　${esc(address(s,e.actor))}　${e.public?'公开':'后台'}</small>
        ${prose(e.text)}${e.run?btn('run','核对行动','under','open',e.run):''}</article>`).join('')||'<p class="hint">没有匹配的事件</p>'}
    </section></div>`
}

export function showRun(d:Detail){
  const {summary:r}=d
  modal('行动 · '+r.name+'　'+modelName(r),`<div id="receipt">
    <p class="hint">${esc(r.id)}　·　${esc(status[r.status]??r.status)}<br>${usageLine(usage(d.requests.length,d.receipts))}</p>
    ${r.error?'<p class="error">'+esc(r.error)+'</p>':''}
    ${r.final?'<div class="answer">'+prose(r.final)+'</div>':''}
    ${fold('行动配置与交互',raw(r)+raw(d.inbox))}
    ${d.requests.map((req,i)=>{
      const reply=d.receipts[i],u=reply?.usage
      return `<h3>第 ${i+1} 次请求　·　${clock(req.at)}　·　${u?.total_tokens==null?'用量未知':n(u.total_tokens)+' Token'}</h3>
        ${u?`<p class="hint">输入 ${n(u.input_tokens)}　缓存输入 ${n(u.cached_input_tokens)}　输出 ${n(u.output_tokens)}　其中推理 ${n(u.reasoning_output_tokens)}</p>`:''}
        ${fold('请求原文',raw(req))}${fold('事件与实际编码',raw(d.events[i]))}
        ${reply?fold('完整回执',raw(reply))+entries(reply.items,true):'<p class="hint">尚无回执</p>'}`
    }).join('')}
    </div>`)
}
