import '../style.css'
import './style.css'
import {request,connect} from '../client'
import {actions,pairing} from '../session'
import {el,area,btn,modal,notify,problem,esc} from '../ui'
import type {Performance,Seat,Production,TheaterCommand,TheaterView} from '../../server/theater/contract.ts'
import type {Detail} from '../../server/store.ts'
import {editScript,scriptData,addPhase,seatEditor,prepare,cost,modelName} from './prepare'
import {library,roomHeader,backstage,overview,showRun,retryNotice} from './room'
import {reader,type Position} from './reader'
import {tools} from './tools'

const desk=el('desk'),link=new URL(location.href)
const tabs={public:'公开现场',logs:'后台记录',setup:'场次设置'}
let view:TheaterView,script:Production|undefined,seats:Seat[]=[],show:Performance|undefined,book:ReturnType<typeof reader>|undefined
let tab:keyof typeof tabs='public',revision=0,busy=false,dirty=false,loading=false
let position:Position|undefined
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
  if(show)link.searchParams.set('id',show.id)
  else link.searchParams.delete('id')
  if(location.href!==link.href)history.replaceState(null,'',link)
}
function edit(s?:Production){
  revision++;script=undefined;show=undefined;dirty=false;book=undefined
  sidebar()
  const models=view.models
  desk.innerHTML=editScript(models,s)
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
function cast(s:Production,items:Seat[]=[]){
  revision++;script=s;show=undefined;seats=items;dirty=items.length>0;book=undefined
  sidebar()
  desk.innerHTML=prepare(s,items)
}
function room(s:Performance,reset=false){
  const fresh=s.id!==show?.id
  if(fresh||s.phase!=='ready'&&show?.phase==='ready'){
    tab=s.phase==='ready'&&!s.office?'setup':'public';position=undefined;reset=true;book=undefined
    desk.innerHTML='<div id="title"></div><nav id="tabs" aria-label="场次"></nav><div id="content"></div>'
  }
  script=undefined;show=s;dirty=false
  sidebar()
  patch(el('title'),roomHeader(s))
  const pending=s.phase==='ended'?0:s.runs.filter(r=>r.pending).length
  const notice=s.phase==='paused'?retryNotice(s):''
  patch(el('tabs'),Object.entries(tabs).map(([key,label])=>btn('tab',label+(key==='logs'&&pending?' · '+pending+' 待答':''),'quiet',undefined,key,
    'aria-pressed="'+(tab===key)+'"'+(key==='public'&&!s.office&&!s.events.some(e=>e.public)?' disabled':''))).join('')+
    (notice?'<span class="hint retry">'+esc(notice)+'</span>':
      s.phase==='paused'?'<span class="hint">'+(s.office?'时点暂停，在途请求和工具仍会返回，等行动停稳后可继续。':'暂停时点推进，已发起的行动仍可返回。')+'</span>':''))
  if(tab==='public'){
    if(reset||!book){html.delete(el('content'));book=reader(s,position)}
    else book.update(s)
  }else{
    if(book){if(!fresh)position=book.position();book=undefined}
    const panel=el('content'),top=panel.scrollTop
    patch(panel,tab==='setup'?overview(s):backstage(s))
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
  if(['new','script','show','copy','office'].includes(op)&&dirty&&!confirm('离开将放弃尚未保存的设置，继续吗？'))return
  const s=show
  switch(op){
    case 'new':return edit()
    case 'office':return submit({op:'theater',do:'office'})
    case 'copy':return edit(view.scripts.find(x=>x.id===id))
    case 'phase':dirty=true;return addPhase()
    case 'script':return cast(view.scripts.find(x=>x.id===id)!)
    case 'show':return exclusive(()=>load(id))
    case 'seat':return seatEditor(view,id?seats[+id]:undefined,seat=>{
      seats[id?+id:seats.length]=seat;cast(script!,seats)
    })
    case 'remove-seat':seats.splice(+id,1);return cast(script!,seats)
    case 'prepare':return submit({op:'theater',do:'prepare',script:script!.id,seats})
  }
  if(!s)return
  const cmd={op:'theater' as const,id:s.id}
  switch(op){
    case 'reuse':return cast(s.script,s.cast.map(({id,address,...seat})=>seat))
    case 'tab':if(id!==tab){tab=id as keyof typeof tabs;room(s,true)}return
    case 'idle':return submit({...cmd,do:'idle',skip:!s.skipIdle})
    case 'tools':return tools(s,view.models,(actor,args)=>exclusive(async()=>{
      const result=await request<string>('action',{...cmd,do:'tool',actor,args} satisfies TheaterCommand)
      await load(s.id,'',true).catch(()=>notify('操作已提交，场次读取失败'))
      return result
    }))
    case 'pause':return submit({...cmd,do:'pause'})
    case 'open':case 'resume':case 'step':case 'end':{
      const title={open:'同时唤醒',resume:'继续演出',step:'推进一个时点',end:'结束演出'}[op]
      if(op==='resume'&&s.retryBlocked)return notify(s.retryBlocked)
      const retryRequests=op==='resume'&&s.retryRequests?.length?s.retryRequests:undefined
      const retry=op==='resume'&&(s.retryRequired||!!retryRequests)
      const warning=retry?retryNotice(s):''
      const who=s.office&&op==='open'?'四位同时行动，全员固定使用 '+modelName(s.script.model)+'。本场未设请求次数上限，可手动暂停或落幕。':s.cast.map(c=>c.address).join('、')
      return modal(title+' · '+s.title,'<p>'+esc(warning||who)+'</p><p class="notice">'+
        (op==='end'?'落幕会停止本场未完成的行动，保留已经发生的记录。':cost)+'</p>',retry?'确认重试':title,()=>submit({...cmd,do:op,retryInterrupted:retry,retryRequests}),op==='end')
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
  const id=link.searchParams.get('id')
  if(id)try{await load(id);return}catch(err){notify(problem(err))}
  await load()
}).catch(pairing)
window.setInterval(()=>{
  if(!show||busy||loading||document.hidden||show.phase==='ended'&&!show.runs.some(r=>r.status==='running'))return
  void load(show.id,'',true).catch(()=>{el('sync').textContent='连接中断，正在重试'})
},1800)
