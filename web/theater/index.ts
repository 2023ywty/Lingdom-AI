import '../style.css'
import './style.css'
import {request,connect} from '../client'
import {actions,pairing} from '../session'
import {el,area,btn,modal,notify,problem,esc} from '../ui'
import type {Performance,Seat,Production,TheaterCommand,TheaterView} from '../../server/theater/contract.ts'
import type {Detail} from '../../server/store.ts'
import {editScript,scriptData,addPhase,seatEditor,prepare,modelName} from './prepare'
import {executionPicker,cost,environment} from './sandbox'
import {library,roomHeader,backstage,overview,showRun,retryNotice} from './room'
import {reader,type Position} from './reader'
import {tools} from './tools'
import {opening} from './opening'

const desk=el('desk'),link=new URL(location.href)
const tabs={public:'公开现场',logs:'后台记录',setup:'场次设置',preview:'开幕预览'}
let view:TheaterView,script:Production|undefined,seats:Seat[]=[],show:Performance|undefined,book:ReturnType<typeof reader>|undefined
let tab:keyof typeof tabs='public',revision=0,busy=false,dirty=false,loading=false
let position:Position|undefined,actor=''
const params=link.searchParams
const locate=()=>{if(location.href!==link.href)history.replaceState(null,'',link)}
function rememberRead(i:number,live:boolean){
  if(live)params.delete('at')
  else params.set('at',String(i+1))
  locate()
}
el('shelf').onclick=()=>{
  const library=el('library')
  library.hidden=!library.hidden
  el('shelf').textContent=library.hidden?'展开场次':'收起场次'
  el('shelf').setAttribute('aria-expanded',String(!library.hidden))
}
let picker:ReturnType<typeof executionPicker>
let committed:{show?:string,script?:string}|undefined
// Avoid rebuilding an unchanged panel during polling. A selection or an open detail can span many ticks.
const html=new WeakMap<HTMLElement,string>()
function patch(node:HTMLElement,text:string){
  if(html.get(node)===text)return
  node.innerHTML=text;html.set(node,text)
}

function sidebar(){
  desk.classList.toggle('office',!!show?.office)
  patch(el('library'),library(view,show?.id??script?.id??''))
  if(show||script)link.searchParams.delete('mode')
  if(show){
    params.set('id',show.id)
    if(tab==='public')params.delete('tab')
    else params.set('tab',tab)
    if(tab==='logs'&&actor)params.set('actor',actor)
    else params.delete('actor')
  }else for(const k of ['id','tab','at','actor'])params.delete(k)
  locate()
}
function edit(s?:Production,direct=false){
  if(direct)link.searchParams.set('mode','dialogue')
  else link.searchParams.delete('mode')
  revision++;script=undefined;show=undefined;dirty=false;book=undefined
  sidebar()
  const models=view.models
  desk.innerHTML=editScript(models,s,direct)
  const mode=desk.querySelector<HTMLSelectElement>('[name=mode]')!
  const scene=desk.querySelector<HTMLTextAreaElement>('[name=scene]')!
  const system=desk.querySelector<HTMLTextAreaElement>('[name=system]')!
  const describe=()=>{
    const line=(field:HTMLTextAreaElement,caption:string,timing:string)=>
      '<button type="button" data-input="'+field.name+'"><span>'+caption+'</span><small>'+timing+'</small><b>'+
      (field.value?[...field.value].length.toLocaleString()+' 字符':'未填')+'</b></button>'
    el('scope-list').innerHTML=line(scene,mode.value==='native'?'共同背景':'场景原文',mode.value==='native'?'各自首次行动':'每次行动')+
      line(system,'系统上下文','每次请求')
  }
  scene.oninput=system.oninput=describe
  el('scope-list').onclick=e=>{
    const key=(e.target as Element).closest('button')?.dataset.input
    if(key)(key==='scene'?scene:system).focus()
  }
  const timing=()=>{
    const manual=mode.value!=='free',native=mode.value==='native'
    el('relay').hidden=!manual
    el('speech').textContent=native?'最终回答':'发言工具'
    describe()
    el('background-label').textContent=native?'共同背景 · 双方首次行动各加入一次':'场景原文'
    scene.placeholder=native?'选填。双方共同知道的情况，开幕时公开，后续随历史延续。':'描述场内可以观察到的环境和初始状态'
    el('mode-hint').textContent=native?'第一位先开口。最终回答直接交给对方，进度和工具回执留在各自思维中。选择沉默即结束。':manual?'只有发言工具发送的文字交给对方。未发言则落幕。':'自由行动同时唤醒，首次行动全部完成后推进时点。'
    for(const node of desk.querySelectorAll<HTMLElement>('.timed,#phases,[data-do=phase]')){
      node.hidden=manual
      for(const input of node.querySelectorAll('input'))input.disabled=manual
    }
  }
  mode.onchange=timing
  timing()
  el<HTMLFormElement>('script').onsubmit=async e=>{
    e.preventDefault()
    if(busy)return
    const form=e.currentTarget as HTMLFormElement,b=form.querySelector('button[type=submit]')!
    b.setAttribute('disabled','')
    try{await submit({op:'theater',do:'save',script:scriptData(form,models)})}
    catch(err){notify(problem(err))}
    finally{b.removeAttribute('disabled')}
  }
}
function cast(s:Production,items:Seat[]=[],env=executionPicker()){
  revision++;script=s;show=undefined;seats=items;dirty=items.length>0;book=undefined
  sidebar()
  desk.innerHTML=prepare(s,items)
  picker=env
  picker.attach(desk,s.dialogue?items.length===2:items.length>0)
}
function room(s:Performance,reset=false){
  const fresh=s.id!==show?.id
  if(fresh||s.phase!=='ready'&&show?.phase==='ready'){
    tab=s.phase==='ready'&&!s.office?'setup':'public';position=undefined;reset=true;book=undefined
    const saved=params.get('id')===s.id&&fresh
    actor=saved&&s.cast.some(c=>c.id===params.get('actor'))?params.get('actor')!:''
    const wanted=saved&&params.get('tab')
    if(wanted==='logs'||wanted==='setup'||wanted==='preview'&&s.phase==='ready'&&!s.office)tab=wanted
    const at=Number(params.get('at'))-1
    if(saved&&Number.isInteger(at)&&at>=0&&at<s.events.filter(e=>e.public).length)position={index:at,follow:false}
    else params.delete('at')
    desk.innerHTML='<div id="title"></div><nav id="tabs" aria-label="场次"></nav><div id="content"></div>'
  }
  script=undefined;show=s;dirty=false
  sidebar()
  patch(el('title'),roomHeader(s))
  const pending=s.phase==='ended'?0:s.runs.filter(r=>r.pending).length
  const notice=s.phase==='paused'?retryNotice(s):''
  const pauseHint=s.script.dialogue?'对话仅由你手动推进。':s.office||s.sandbox?'暂停期间不启动下一轮推理，已发请求和工具仍可返回。':'暂停时点推进，已发起的行动仍可返回。'
  const available=Object.entries(tabs).filter(([key])=>key!=='preview'||s.phase==='ready'&&!s.office)
  patch(el('tabs'),available.map(([key,label])=>btn('tab',label+(key==='logs'&&pending?' · '+pending+' 待答':''),'quiet',key==='preview'?'eye':undefined,key,
    'aria-pressed="'+(tab===key)+'"'+(key==='public'&&!s.office&&!s.events.some(e=>e.public)?' disabled':''))).join('')+
    (notice?'<span class="hint retry">'+esc(notice)+'</span>':
      s.phase==='paused'?'<span class="hint">'+pauseHint+'</span>':''))
  if(tab==='public'){
    if(reset||!book){html.delete(el('content'));book=reader(s,position,rememberRead)}
    else book.update(s)
  }else{
    if(book){if(!fresh)position=book.position();book=undefined}
    const panel=el('content'),top=panel.scrollTop
    if(tab==='preview'){
      if(panel.querySelector<HTMLElement>('#opening')?.dataset.events!==String(s.events.length)){
        html.delete(panel)
        opening(panel,s)
      }
      return
    }
    const offsets=reset?[]:[...panel.querySelectorAll('.logs .column')].map(c=>c.scrollTop)
    patch(panel,tab==='setup'?overview(s):backstage(s,actor))
    if(offsets.length)panel.querySelectorAll('.logs .column').forEach((c,i)=>c.scrollTop=offsets[i])
    const filter=el<HTMLSelectElement>('logActor')
    if(filter)filter.onchange=()=>{actor=filter.value;room(s,true);el('logActor').focus()}
    panel.scrollTop=reset?0:top
  }
}

async function load(id='',choose='',keep=false){
  const rev=++revision
  loading=true
  const data=await request<TheaterView>('theater'+(id?'?id='+encodeURIComponent(id):'')).finally(()=>loading=false)
  if(rev!==revision)return
  view=data
  el('sync').textContent='已同步 · '+new Date().toLocaleTimeString('zh-CN',{hour12:false})
  if(keep&&!show){sidebar();return}
  const saved=choose&&view.scripts.find(x=>x.id===choose)
  if(saved)cast(saved)
  else if(view.show)room(view.show)
  else if(view.scripts.length)cast(view.scripts[0])
  else edit()
}

async function exclusive<T>(work:()=>Promise<T>){
  if(busy)throw Error('正在提交')
  busy=desk.inert=true;revision++
  try{return await work()}finally{busy=desk.inert=false}
}
function submit(cmd:TheaterCommand){
  return exclusive(async()=>{
    const id=await request<string>('action',cmd)
    dirty=false
    const target=cmd.do==='save'?{script:id}:{show:id}
    try{await load(target.show,target.script)}
    catch(err){
      // The write succeeded. Retrying must fetch its result, never repeat the write.
      committed=target
      script=show=book=undefined
      sidebar()
      desk.innerHTML='<div class="empty"><h3>操作已提交</h3><p>'+esc(id)+'</p><p>'+esc(problem(err))+'</p>'+btn('refresh','重新读取','primary')+'</div>'
    }
  })
}
desk.oninput=()=>{if(!show)dirty=true}
window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue=true}})
el('sync').textContent='正在连接'
actions(async(op,id)=>{
  if(busy)return
  if(committed&&op==='refresh')return exclusive(async()=>{
    await load(committed!.show,committed!.script)
    committed=undefined
  })
  committed=undefined
  if(op==='refresh')return load(show?.id,'',!!view)
  if(!view)return
  if(['new','dialogue','script','show','copy','office'].includes(op)&&dirty&&!confirm('离开将放弃尚未保存的设置，继续吗？'))return
  const s=show
  switch(op){
    case 'dialogue':return edit(undefined,true)
    case 'delete':{
      const item=view.shows.find(x=>x.id===id)
      if(!item)return
      return modal('删除场次','<p>'+esc(item.title)+' · '+esc(id.slice(-8))+'</p><p>本场分支、行动与回放将一起移至本地回收站。剧场设置、原灵和沙箱保留。</p>','移至回收站',()=>exclusive(async()=>{
        await request('action',{op:'theater',do:'delete',id} satisfies TheaterCommand)
        if(s?.id===id){show=undefined;sidebar()}
        try{await load(show?.id,'',!s)}catch{location.reload()}
        notify('场次已移至回收站')
      }),true)
    }
    case 'new':return edit()
    case 'office':return submit({op:'theater',do:'office'})
    case 'copy':return edit(view.scripts.find(x=>x.id===id))
    case 'phase':dirty=true;return addPhase()
    case 'script':return cast(view.scripts.find(x=>x.id===id)!)
    case 'show':return exclusive(()=>load(id))
    case 'seat':return seatEditor(view,script?.dialogue==='native',id?seats[+id]:undefined,seat=>{
      seats[id?+id:seats.length]=seat;cast(script!,seats,picker)
    })
    case 'remove-seat':seats.splice(+id,1);return cast(script!,seats,picker)
    case 'prepare':return submit({op:'theater',do:'prepare',script:script!.id,seats,...picker.value()})
  }
  if(!s)return
  const cmd={op:'theater' as const,id:s.id}
  if(s.script.dialogue&&op==='step')return submit({...cmd,do:'step'})
  switch(op){
    case 'reuse':return cast(s.script,s.cast.map(({id,address,...seat})=>seat),executionPicker(s.sandbox))
    case 'tab':if(id!==tab){tab=id as keyof typeof tabs;room(s,true)}return
    case 'idle':return submit({...cmd,do:'idle',skip:!s.skipIdle})
    case 'tools':return tools(s,view.models,(actor,args)=>exclusive(async()=>{
      const result=await request<string>('action',{...cmd,do:'tool',actor,args} satisfies TheaterCommand)
      await load(s.id,'',true).catch(()=>notify('操作已提交，场次读取失败'))
      return result
    }))
    case 'pause':return submit({...cmd,do:'pause'})
    case 'open':case 'resume':case 'step':case 'end':{
      const title={open:s.script.dialogue?'开始对话':'同时唤醒',resume:'继续演出',step:'推进一个时点',end:'结束演出'}[op]
      if(op==='resume'&&s.retryBlocked)return notify(s.retryBlocked)
      const retryRequests=op==='resume'&&s.retryRequests?.length?s.retryRequests:undefined
      const retry=op==='resume'&&(s.retryRequired||!!retryRequests)
      const warning=retry?retryNotice(s):''
      const who=s.script.dialogue&&op==='open'?s.cast[0].address+' 先行动。'+(s.script.dialogue==='native'?'最终回答会公开并作为对方的下一条消息。':'只有发言工具发送的文字交给对方。')+'由你点击下一步，一次行动可以包含多次推理。':s.office&&op==='open'?'四位同时行动，全员固定使用 '+modelName(s.script.model)+'。本场未设请求次数上限，可手动暂停或落幕。':s.cast.map(c=>c.address).join('、')
      const end=op==='end'
      return modal(title+' · '+s.title,'<p>'+esc(warning||who)+'</p>'+(end?'':environment(s.sandbox))+'<p class="notice">'+
        (end?'落幕会停止本场未完成的行动，保留已经发生的记录。'+(s.sandbox?'沙箱「'+esc(s.sandbox.name)+'」会自动停止，工作区副本保留。':''):cost(!!s.sandbox))+'</p>',retry?'确认重试':title,()=>submit({...cmd,do:op,retryInterrupted:retry,retryRequests}),end)
    }
    case 'run':{
      const d=await request<Detail>('theater?'+new URLSearchParams({id:s.id,run:id}))
      if(show?.id===s.id&&tab==='logs'&&!el<HTMLDialogElement>('popup').open)showRun(d)
      return
    }
    case 'answer':case 'skip':{
      const p=s.runs.find(r=>r.id===id)?.pending
      if(!p)return
      const reply=(text:string|null)=>submit({...cmd,do:'answer',run:id,token:p.token,text})
      if(op==='skip')return reply(null)
      return modal('答复',area('text',p.question),'提交',data=>reply(String(data.get('text'))))
    }
  }
})
desk.addEventListener('click',e=>{
  const b=(e.target as Element).closest('[data-do=remove-phase]')
  if(b){b.closest('.phase')?.remove();dirty=true}
})
void connect().then(async()=>{
  if(link.searchParams.get('mode')==='dialogue'){await load('','',true);edit(undefined,true);return}
  const id=link.searchParams.get('id')
  if(id)try{await load(id);return}catch(err){notify(problem(err))}
  await load()
}).catch(pairing)
window.setInterval(()=>{
  if(!show||busy||loading||document.hidden||show.phase==='ended'&&!show.runs.some(r=>r.status==='running'))return
  void load(show.id,'',true).catch(()=>{el('sync').textContent='连接中断，正在重试'})
},1800)
