import {act,impressions,linkedFile,trail} from './client'
import {btn,el,esc,help,modal,problem,time} from './ui'
import {entries,fold,pre} from './mind'
import type {Delivery} from '../server/heart.ts'

function material(path:string,text:string){
  if(!path.startsWith('新事件/'))return pre(text)
  const event:Delivery=JSON.parse(text)
  const notes=[...event.events.map(item=>item.text),...event.messages.map(item=>item.text)]
  return (event.actions??[]).map(a=>'<h3>'+esc(a.last.thought)+' · 第 '+a.last.round+' 次思考</h3>'+
    entries(a.last.output)+btn('trail','查看行动脉络','under','link',a.trail.id)).join('')+
    notes.map(pre).join('')+fold('新事件原文',pre(text))
}

export async function showImpressions(name:string){
  const s=await impressions(name)
  const description='自动梳理使用 Luna low，会消耗订阅。独立试跑和梳理本身不触发。暂停中的行动在结束后计入，停止或失败的行动有思考才计入。'
  modal('梳理印象 · '+name,`<div class="mind-pane">
    <div class="heart-state"><b>${s.on?'自动梳理已开启':'自动梳理已关闭'}</b><span>格林童话 · Luna ${esc(s.model.effort)}</span>
    ${btn('impressions','刷新','quiet','cycle')}</div>
    ${help(description)}
    <h3>待梳理的行动 · ${s.pending.length}</h3>
    ${s.pending.map(a=>'<div class="term"><b>刻度 '+a.tick+'</b>'+btn('trail',a.id,'under','link',a.id)+'</div>').join('')||help('暂时没有待梳理的行动。')}
    <h3>下一刻的心中 · ${time(s.next)}</h3>
    ${help('按当前文件和队列预览。思维忙时继续积累，在空闲刻度统一梳理。')}
    ${s.warning?help(s.warning):''}
    ${s.rows.map(row=>fold(row.slot+' · '+row.path,material(row.path,row.text))).join('')||help('尚未选入印象，也没有新事件。')}
    ${fold('系统上下文 · 格林童话域共用',pre(s.system||'（空）'))}
    <div class="row">${btn('systems','编辑系统文字','plain','settings','格林童话·梳理印象')}
    ${s.exists?btn('reviewHeart','构思与文档','plain','box'):''}</div>
    ${help('格林童话默认接入，只收集新结束的本体行动。关闭后不再收集，不清除已有队列。')}</div>`,
    s.on?'关闭自动梳理':'开启自动梳理',async()=>{
      await act({op:'experiment',name,thought:'梳理印象',on:!s.on})
      await showImpressions(name)
      return false
    })
}

export async function showTrail(id:string){
  const {index,last}=await trail(id)
  const button=(path?:string,label=path?.split('/').at(-1))=>path?
    '<button type="button" class="plain" data-link="'+esc(path)+'" title="'+esc(path)+'">'+esc(label)+'</button>':''
  modal('行动脉络',`<div class="mind-pane" id="trailPanel">
    ${help(id)}
    ${last?fold('最后一段思考 · 第 '+last.round+' 次 · '+last.thought,entries(last.output)):
      help('当前没有可交接的最后一段思考，可查看已留存的文件。')}
    <h3>整段行动</h3><div class="row" style="flex-wrap:wrap">${index.files.map(f=>button(f)).join('')}</div>
    ${index.rounds.map(r=>'<div class="term"><b>第 '+r.round+' 次</b><div class="row">'+
       button(r.request,'请求')+button(r.receipt,'回执')+button(r.events,'事件')+'</div></div>').join('')}
    <div id="trailFile"></div></div>`)
  const view=el('trailFile')
  let active=''
  el('trailPanel').onclick=async e=>{
    const link=(e.target as HTMLElement).closest<HTMLElement>('[data-link]')?.dataset.link
    if(!link)return
    active=link
    view.innerHTML=help('读取中…')
    try{
      let text=await linkedFile(link)
      if(active!==link)return
      if(link.endsWith('.json'))try{text=JSON.stringify(JSON.parse(text),null,2)}catch{}
      view.innerHTML='<h3>'+esc(link)+'</h3>'+pre(text)
      view.scrollIntoView({block:'start'})
    }catch(e){if(active===link)view.innerHTML=help(problem(e))}
  }
}
