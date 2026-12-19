import type {State} from '../server/store.ts'
import type {Timing} from '../server/clock.ts'
import {btn,esc,help,n} from './ui'

let tick:number|undefined
function countdown(){
  clearTimeout(tick)
  const fields=document.querySelectorAll<HTMLElement>('[data-due]')
  for(const field of fields){
    const left=Math.max(0,Number(field.dataset.due)-Date.now())
    field.textContent=left?'约剩 '+(left/1000).toFixed(1)+' 秒':'等待服务器回执'
  }
  if(fields.length)tick=window.setTimeout(countdown,150)
}
export function waitView(t:Timing,token:string,manual=false){
  queueMicrotask(countdown)
  return '<div class="line"><strong data-due="'+esc(t.due)+'"></strong>'+
    btn(manual?'endTimer':'wake','提前结束等待','pale',undefined,token)+'</div>'+
    help('计划等待 '+n(t.ms)+' ms · 预计 '+new Date(t.due).toLocaleTimeString('zh-CN',{hour12:false})+' 结束')
}
export function timerView(t:State['timer']){
  if(t&&!t.result)return waitView(t.timing,t.token,true)
  const done=t?.result
  return btn('timer','试用计时','under','clock')+(done?
    help('上次计时'+(done.reason==='elapsed'?'到时':'提前结束')+' · 计划 '+n(done.ms)+' ms，实际 '+n(done.elapsedMs)+' ms'):'')
}
