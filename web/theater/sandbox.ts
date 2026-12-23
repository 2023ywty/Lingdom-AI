import type {BoxList} from '../../server/sandbox/contract.ts'
import {request} from '../client'
import {icon} from '../marks'
import {esc,opt,problem} from '../ui'

type Target={id:string,name:string}
const statuses={running:'运行中',stopped:'已停止',missing:'容器缺失',offline:'离线'}
const boxLabel=(box:Target)=>box.name+' · '+box.id.slice(0,8)
const network='命令和 HTTP 只能访问沙箱内服务。联网搜索按需使用订阅。'
export const boxLink=(box?:Target)=>`<a class="stage-box-link" href="/debug${box?'?box='+encodeURIComponent(box.id):''}#sandbox" target="_blank" rel="noopener" title="${esc(box?.id??'沙箱管理')}">${box?'沙箱 · '+esc(boxLabel(box)):'管理沙箱'} ${icon('open',14)}</a>`
export function cost(shared:boolean){
  return '开幕后会使用本机 Codex 订阅，收信、唤醒和重试都可能继续消耗额度。'+
    (shared?'全部分支共享 /workspace 和容器进程。'+network+'落幕时自动停止沙箱，保留副本。':'灵可通过本机终端读写场外文件、访问网络。')
}
export function environment(box?:Target,ended=false){
  return box?`<div class="stage-bound">${boxLink(box)}<p class="hint">${ended?'场次已结束，沙箱工作区独立保留。':'开幕、继续或单步前，请先在沙箱页启动这个容器。'}</p></div>`:''
}

// Reuse the same picker across seat edits. Only query Docker for an explicit sandbox choice.
export function executionPicker(initial?:Target){
  const pane=document.createElement('section')
  pane.className='stage-environment'
  pane.innerHTML=`<div class="caption">${icon('box')}执行环境</div>
    <select id="stageMode" aria-label="执行环境">${opt('host','本机 · Windows',!initial)+opt('sandbox','共享沙箱 · Linux',!!initial)}</select>
    <div id="stageBinding">
      <select id="stageBox" name="sandbox" aria-label="选择共享沙箱"></select>
      <div class="line"><span></span><button type="button" class="quiet">${icon('cycle',14)} 刷新列表</button></div>
      <div class="hint" role="status"></div>
    </div>
    <p class="notice"></p>`
  const mode=pane.querySelector<HTMLSelectElement>('#stageMode')!,field=pane.querySelector<HTMLSelectElement>('#stageBox')!
  const binding=pane.querySelector<HTMLElement>('#stageBinding')!,reload=binding.querySelector('button')!
  let choice=initial,boxes:BoxList['boxes']=[],submit:HTMLButtonElement,hasSeats=false
  const shared=()=>mode.value==='sandbox'
  const selected=()=>boxes.find(b=>b.id===choice?.id&&(b.status==='running'||b.status==='stopped'))
  function update(error=''){
    const box=selected()
    binding.hidden=!shared()
    binding.querySelector('span')!.innerHTML=boxLink(choice)
    binding.querySelector('.hint')!.textContent=error||(reload.disabled?'正在读取沙箱…':
      choice&&!box?'原沙箱不可用。请检查容器或明确选择其他环境。':
      box?.status==='stopped'?'可以先准备场次，开幕前需在沙箱页启动。':
      boxes.length?'本场绑定所选沙箱，复用已有文件。':'暂无沙箱。请先创建，再刷新列表。')
    pane.querySelector('.notice')!.textContent=cost(shared())
    submit.disabled=!hasSeats||shared()&&(!box||reload.disabled)
  }
  async function load(){
    if(reload.disabled)return
    reload.disabled=field.disabled=true
    update()
    let error=''
    try{
      const data=await request<BoxList>('action',{op:'sandbox',do:'list'})
      boxes=data.boxes
      error=data.error??''
    }catch(e){boxes=[];error=problem(e)}
    reload.disabled=field.disabled=false
    const missing=choice&&!boxes.some(b=>b.id===choice?.id)
    field.innerHTML='<option value="" disabled>选择沙箱</option>'+
      (missing?'<option disabled selected value="'+esc(choice!.id)+'">'+esc(boxLabel(choice!))+' · 不可用</option>':'')+
      boxes.map(b=>`<option value="${esc(b.id)}"${b.id===choice?.id?' selected':''}${b.status==='running'||b.status==='stopped'?'':' disabled'}>${esc(boxLabel(b))} · ${statuses[b.status]}</option>`).join('')
    field.value=choice?.id??''
    update(error)
  }
  reload.onclick=()=>void load()
  mode.onchange=()=>{update();if(shared())void load()}
  field.onchange=()=>{choice=boxes.find(b=>b.id===field.value);update()}
  return {
    attach(desk:HTMLElement,occupied:boolean){
      const first=!submit
      hasSeats=occupied
      submit=desk.querySelector<HTMLButtonElement>('[data-do=prepare]')!
      desk.querySelector('#stageTarget')!.replaceChildren(pane)
      update()
      if(first&&shared())void load()
    },
    value(){
      if(!shared())return {}
      const sandbox=selected()?.id
      if(!sandbox||reload.disabled)throw Error('请先选择可以使用的沙箱')
      return {sandbox}
    }
  }
}
