import './style.css'
import {inbox,interact} from './interactions'
import {openHttp} from './http'
import {openSearch} from './search'
import {openPatch} from './patch'
import {bindPictures} from './pictures'
import {openFiles} from './files'
import {timerView} from './clock'
import {pin,showComparison} from './compare'
import {icon,type Icon} from './marks'
import {area,blank,btn,el,esc,help,item,modal,n,notify,problem,round,sep} from './ui'
import {act,detail,enter,pair,spirit,sync} from './client'
import {create,edit,images,launch,origin,stepBudget,type Draft} from './spirit'
import {mailbox,openLetter,refreshLetter,compose,configure} from './mail'
import {list,pre,report,showMinds} from './records'
import type {State,Profile,Detail,HostTool} from '../server/store.ts'

let map:ReturnType<typeof import('./map').worldMap>|undefined
const sheet=el('sheet'),popup=el<HTMLDialogElement>('popup')
type Page='origin'|'mail'|'launch'|'records'|'detail'|'home'
let page:Page='origin',state:State,p:Profile,d:Detail|undefined
let revision=0,online=true,refreshing=false,busy=false
const drafts=new Map<string,Draft>()
function draft(){
  let current=drafts.get(p.name)
  if(!current){
    const prev=state.records.find(x=>x.name===p.name&&x.mode!=='letter'&&x.system!=null)
    const preset=state.presets.findIndex(v=>v.model===prev?.model&&v.effort===prev?.effort)
    current={preset:Math.max(0,preset),system:state.systems.被唤醒,mode:'trial'}
    drafts.set(p.name,current)
  }
  return current
}
function header(){
  const nav=(op:Page|'inbox'|'terminal'|'web_search'|'http_request',title:string,glyph:Icon)=>`<button title="${title}" aria-label="${title}" data-do="${op}"
    class="${(page==='detail'?'records':page)===op?'active':''}">${icon(glyph,17)}${title}</button>`
  const manual=state.manual.includes(p.name)
  const count=(title:string,n:number)=>n?title+' '+n:title
  el('navigation').innerHTML=nav('origin','原点','lotus')+(manual?'':nav('launch','初念','stars'))+
    nav('mail','信件','mail')+(manual?'':nav('records','记录','clock'))+
    nav('inbox',count('交互',state.records.reduce((n,r)=>n+r.unread+r.questions,0)),'chat')+
    nav('web_search',count('搜索',state.searchCount),'search')+
    nav('http_request',count('通信',state.httpCount),'network')+
    nav('terminal',count('终端',state.terminalCount),'terminal')
  const live=state.active
  el('account').innerHTML=`<button class="status" data-do="${live?'live':'status'}"><i class="dot ${!online?'alert':live?'busy':'live'}"></i>${!online?'重连中':live?.communicating?'通信中':live?.searching?'搜索中':live?.watch?'监听中':live?.pending?.wait?'计时中':live?.pending?.question?'等待答复':live?.pending?'等待确认':live?(live.mode==='letter'?'收信运行中':'初念运行中'):'本机在线'}</button>
    <button class="profile" data-do="people" title="切换灵"><span class="avatar yu">${esc(p.name.slice(0,1))}</span>
    <span class="name">${esc(p.name)}</span>${icon('down',14)}</button>`
}
function shell(){
  header()
  const open=page!=='home'
  el('map').classList.toggle('show-sheet',open)
  sheet.hidden=!open;map?.panel(open)
  const count=state.records.filter(r=>r.name===p.name).length
  el('welcome').innerHTML=`<button class="pick" data-do="people" aria-label="选择灵"><h1>${esc(p.name)}</h1>${icon('down',19)}</button>
    <p>${esc(p.birth.domain||(p.name==='默认'?'默认模板':'域未填写'))}　·　${count} 次记录</p>${open?'':btn('origin','查看原点','primary','lotus')}`
  el('corner').innerHTML=btn('create','新建灵','pale','add')+`<div class="coord">${state.people.length} 个灵</div>`
  el('lens').innerHTML=round('near','放大','add')+round('far','缩小','minus')+round('reset','适应全景','aperture')
}
function panel(title:string,subtitle:string,body:string,foot:string,back=false){
  sheet.innerHTML=`<div class="head">${back?round('records','返回记录','back'):''}
    <div><h2>${esc(title)}</h2><small>${esc(subtitle)}</small></div>${round('home','收起','close')}</div>
    <div id="body" tabindex="-1">${body}</div><div id="foot">${foot}</div>`
}
function show(view:Page){
  page=view
  shell()
  if(view==='home'){sheet.replaceChildren();map?.all();return}
  if(view==='origin'){
    panel('原点',p.name,origin(p),
      (p.name==='默认'?btn('create','新建灵','plain','add'):btn('edit','编辑原点','plain','settings'))+
      (state.manual.includes(p.name)?btn('mail','进入信件','primary','mail'):btn('launch','进入初念','primary','open')))
  }
  if(view==='mail'){
    panel('信件',p.name+' · 往来',mailbox(state,p.name),
      btn('configure','收信设置','plain','settings')+btn('systems','系统上下文','under')+(p.name==='默认'?btn('people','切换灵','primary','person'):btn('compose','寄信','primary','mail')))
  }
  if(view==='records'){
    const rows=state.records.filter(r=>r.name===p.name)
    const sum=rows.reduce((t,r)=>t+(r.total??0),0)
    panel('思维记录',p.name+' · '+rows.length+' 次 · 已知 '+n(sum)+' Token',
      list(state,p.name)||blank('clock','暂无记录','从初念开始一次试跑。'),
      btn('people','切换灵','plain','person')+btn('launch','进入初念','primary','stars'))
  }
  if(view==='launch'){
    const a=draft()
    panel('初念',p.name+' · '+(p.birth.domain||(p.name==='默认'?'默认模板':'域未填写')),launch(p,state,a),
      state.active?btn('live','查看正在运行的思维','primary full','pulse'):
      '<span class="hint">使用本机订阅额度</span>'+btn('run','','primary','play'))
    bindPictures(a)
    const system=el<HTMLTextAreaElement>('system')
    // Setting the value also preserves the first newline in a multiline prompt.
    system.value=a.system
    system.oninput=()=>{a.system=system.value;el('charCount').textContent=a.system.length+' 字符 · 每次请求使用同一份文本'}
    const directory=el<HTMLInputElement>('directory')
    directory.oninput=()=>{
      a.directory=directory.value.trim()
      el('projectControls').hidden=!a.directory
      if(a.directory)el<HTMLDetailsElement>('filePolicy').open=true
    }
    const preset=el<HTMLSelectElement>('preset')
    const steps=el<HTMLSelectElement>('steps')
    steps.onchange=()=>{a.steps=Number(steps.value)}
    const timeout=el<HTMLInputElement>('timeout')
    timeout.oninput=()=>{a.timeout=timeout.valueAsNumber}
    preset.onchange=()=>{a.preset=Number(preset.value)}
    for(const field of sheet.querySelectorAll<HTMLSelectElement>('select[data-tool]')){
      const name=field.dataset.tool as HostTool
      const confirm=sheet.querySelector<HTMLInputElement>('[data-confirm="'+name+'"]')!
      confirm.onchange=()=>{
        const selected=new Set(a.confirmTools)
        if(confirm.checked)selected.add(name)
        else selected.delete(name)
        a.confirmTools=[...selected]
      }
      field.onchange=()=>{
        a.toolAccess={...a.toolAccess,[name]:field.value}
        confirm.disabled=field.value==='off'
      }
    }
    const mode=el<HTMLSelectElement>('mode')
    function hint(){
      el('modeHint').textContent=a.mode==='trial'?'独立试跑会从空白初念开始，记录单独保存。':'心思和每次思考将写入这个灵的初念。'
      const button=sheet.querySelector<HTMLButtonElement>('[data-do=run]')
      if(button)button.innerHTML=icon('play',16)+(a.mode==='trial'?'独立试跑':'开启初念')
    }
    if(mode)mode.onchange=()=>{a.mode=mode.value as Draft['mode'];hint()}
    hint()
  }
  if(view==='detail'&&d){
    const id=d.summary.id,live=state.active?.id===id?state.active:undefined
    const records=state.records.filter(r=>r.name===d!.summary.name)
    const index=records.findIndex(r=>r.id===id)
    const prev=records[index+1],next=records[index-1]
    const received=d.summary.mode==='letter'
    const sent=state.letters.filter(e=>'run' in e.source&&e.source.run===id)
    panel((received?'收信':'初念')+' · '+String(records.length-index).padStart(2,'0'),d.summary.name+' · '+(d.variantOf?'同线程对照':d.summary.mode==='trial'?'独立试跑':'本体'),
      (live&&!live.stopping&&!live.pausing?btn('pause','本轮后暂停','pale',undefined,id):'')+
      (d.pause&&!d.projectMissing&&!state.active?btn('resume','续发或追加输入','primary','play',id):'')+
      (d.variantOf?btn('detail','对照来源','under','back',d.variantOf):'')+
      (d.canVary&&!state.active?btn('variant','同线程对照','under','cycle',id):'')+
      (d.retryOf?btn('detail','重试来源 · 第 '+(d.retryRound??1)+' 次推理','under','back',d.retryOf):'')+
      (d.retryable&&!state.active?btn('retry','重试第 '+d.requests.length+' 次推理','pale','cycle',id):'')+
      sent.map(e=>btn('letter','寄给 '+e.to+' · '+e.summary,'under','mail',e.id)).join('')+report(d,live),
      `<div class="row">${prev?round('detail','上一条','back',prev.id):''}${next?round('detail','下一条','open',next.id):''}</div>`+
      btn('history','思维','plain','pulse')+(live?btn('stop','停止','danger','stop',id):
      received?btn('letter','查看来信','pale','mail',id):btn('reuse','复用设置','pale','cycle',id,'title="沿用模型和系统上下文，使用当前原点"')),true)
  }
}
async function select(name:string,view:Page='origin'){
  const rev=++revision
  const [s,profile]=await Promise.all([sync(),spirit(name)])
  if(rev!==revision)return
  state=s;p=profile;d=undefined
  if(state.manual.includes(name)&&view==='origin')view='mail'
  localStorage.setItem('lingyu.core.spirit',name)
  show(view)
}
async function inspect(id:string){
  const rev=++revision
  const [s,record]=await Promise.all([sync(),detail(id)])
  const profile=await spirit(record.summary.name)
  if(rev!==revision)return
  const pending=state.active?.pending?.token
  const draft=pending&&pending===s.active?.pending?.token?el<HTMLTextAreaElement>('toolInput')?.value:undefined
  state=s;p=profile;d=record
  show('detail')
  const field=el<HTMLTextAreaElement>('toolInput')
  if(field&&draft!==undefined)field.value=draft
  if(state.active)schedulePoll()
}
function people(){
  modal('选择灵','<div class="list">'+state.people.map(x=>
    item('select',x.name===p.name?'tick':'lotus',x.name,state.manual.includes(x.name)?'亲自收发信件':x.domain||'域未填写',x.name)).join('')+
    item('select','box','默认','初始模板 · 仅供查看与试跑','默认')+'</div>'+sep+btn('create','新建灵','primary full','add'))
}
function launchScope(){
  const a=draft(),toolAccess={...a.toolAccess}
  delete toolAccess.apply_patch;delete toolAccess.view_image
  if(!a.directory){
    if(toolAccess.files==='initial')delete toolAccess.files
    if(toolAccess.write_file==='initial')delete toolAccess.write_file
  }
  return {name:p.name,directory:a.directory,toolAccess,confirmTools:a.confirmTools}
}
async function run(){
  if(busy||state.active)return
  const a=draft()
  if(a.loading)throw Error('图片读取中，请稍候')
  if(a.timeout!==undefined&&(!Number.isInteger(a.timeout)||a.timeout<1||a.timeout>90))throw Error('请输入 1 到 90 秒的整数')
  busy=true
  try{
    const id=await act({op:'run',...(a.images?.length?{images:a.images}:{}),...launchScope(),origin:p.origin,system:a.system,steps:a.steps,timeout:a.timeout,mode:a.mode,...state.presets[a.preset]})
    a.images=undefined
    await inspect(id)
  }finally{busy=false}
}
async function doAction(op:string,id:string){
  if(op==='close'){popup.close();return}
  if(!p)return
  switch(op){
    case 'origin':case 'launch':case 'home':case 'mail':case 'records':++revision;show(op);return
    case 'near':map?.zoom(1/1.4);return
    case 'far':map?.zoom(1.4);return
    case 'reset':map?.all();return
    case 'people':people();return
    case 'inbox':return inbox(await sync())
    case 'openInbox':popup.close();return inspect(id)
    case 'choose':{
      const field=el<HTMLTextAreaElement>('incoming')??el<HTMLTextAreaElement>('toolInput')
      field.value=id;field.focus();return
    }
    case 'append':case 'post':case 'ask':case 'readNote':case 'respond':case 'omit':
      if(d)return interact(op,id,d,inspect)
      return
    case 'environment':{
      const target=id&&d?.summary.id===id?{id,after:d.pause?.after}:page==='launch'?{preview:launchScope()}:{}
      return (await import('./environment')).openEnvironment(target,()=>inspect(id))
    }
    case 'http_request':return openHttp(id)
    case 'web_search':return openSearch([...new Set(state.presets.map(p=>p.model))])
    case 'terminal':return (await import('./terminal')).openTerminal(id?d?.summary.project?.directory:page==='launch'?draft().directory:undefined,id||undefined)
    case 'patch':return openPatch(draft().directory!)
    case 'project':return openFiles(draft().directory!)
    case 'timer':
      modal('试用计时',help('仅在本机计时，不启动模型。工作台共用一个试用计时器。')+
        '<label>等待时长（毫秒）<input type="number" min="1" max="2147483647" name="ms" value="5000" required></label>',
        '开始计时',async data=>{
          await act({op:'clock_wait',ms:Number(data.get('ms'))})
          await poll()
        })
      return
    case 'endTimer':
      await act({op:'wake',id:'workbench',token:id})
      return poll()
    case 'wake':{
      const live=state.active
      if(!live?.pending?.wait||live.pending.token!==id)throw Error('这次等待已结束')
      await act({op:'wake',id:live.id,token:id})
      return inspect(live.id)
    }
    case 'clock':notify('服务器 UTC · '+await act({op:'clock_now'}));return
    case 'compose':compose(state,p.name,()=>select(p.name,'mail'));return
    case 'systems':{
      const current=await sync()
      const scene=page==='mail'?'收信寄信':'被唤醒'
      const previous=current.systems[scene]
      modal('系统上下文 · '+scene,'<div class="editor"><textarea rows="12" name="text" spellcheck="false" aria-label="系统上下文"></textarea>'+
        help(scene==='被唤醒'?'保存后用于所有灵的初念和试跑，并载入当前编辑框。':'单独成行的「信件地址：」和「对方留言：」同时存在时，收信自动填入链接与短讯。')+'</div>','保存',async data=>{
          const text=String(data.get('text'))
          await act({op:'system',scene,previous,text})
          state.systems[scene]=text
          if(scene==='被唤醒'){
            for(const [name,a] of drafts)if(name===p.name||a.system===previous)a.system=text
            show('launch')
          }
          notify('已保存「'+scene+'」')
        })
      popup.querySelector('textarea')!.value=previous
      return
    }
    case 'configure':configure(state,()=>select(p.name,'mail'));return
    case 'letter':return openLetter(await sync(),id)
    case 'select':popup.close();await select(id);return
    case 'create':create(select);return
    case 'edit':edit(p,select);return
    case 'raw':modal('原点 · '+p.name,'<div class="editor">'+pre(p.origin)+'</div>');return
    case 'images':images(p);return
    case 'minds':showMinds(p.minds);return
    case 'history':if(d)showMinds(d.history);return
    case 'clear':{const e=el<HTMLTextAreaElement>('system');e.value='';e.dispatchEvent(new Event('input'));e.focus();return}
    case 'variant':{
      if(!d?.canVary||id!==d.summary.id||state.active||busy)return
      const previous=d.summary.system??''
      modal('同线程对照',help('沿用首轮模型、思考强度、原点和 Core 线程，新建独立试跑。只修改本次系统上下文。将使用订阅，寄信会真实送达。')+
        area('system','系统上下文','',1048576,false,'',11),'发起对照试跑',async (data,form)=>{
          const field=form.querySelector('textarea')!
          const system=field.value===previous.replace(/\r\n?/g,'\n')?previous:String(data.get('system'))
          await inspect(await act({op:'variant',id,system}))
        })
      popup.querySelector('textarea')!.defaultValue=previous
      return
    }
    case 'pause':
      await act({op:'pause',id})
      return refresh()
    case 'resume':{
      if(!d?.pause||id!==d.summary.id||busy||state.active)return
      const after=d.pause.after
      modal('从第 '+after+' 次思考后续发',help('沿用当前思维和模型，已执行的工具不会重放。新推理会使用订阅，模型仍可发起新的工具调用。')+
        stepBudget(1)+'<label>追加输入（可选）<textarea name="text" rows="5" placeholder="留空时直接使用已保存的心思"></textarea></label>',
        '续发',async data=>{
          await inspect(await act({op:'resume',id,after,steps:Number(data.get('steps')),text:String(data.get('text'))}))
        })
      return
    }
    case 'retry':
      if(busy||state.active||!d?.retryable||d.summary.id!==id)return
      if(!confirm('从未收到回执的请求恢复心思，创建独立试跑。不会重放之前的工具。上次请求可能已计费，本次会再次使用订阅，最多推理 '+d.retrySteps+' 次。模型新发出的寄信仍会真实送达。继续吗？'))return
      busy=true
      try{await inspect(await act({op:'retry',id}))}finally{busy=false}
      return
    case 'run':return run()
    case 'answer':case 'skip':{
      const live=state.active
      if(!live||live.pending?.token!==id)throw Error('这次输入已结束')
      const text=op==='answer'?el<HTMLTextAreaElement>('toolInput').value:null
      await act({op:'input',id:live.id,token:id,text})
      return inspect(live.id)
    }
    case 'allow':case 'deny':{
      const live=state.active
      if(!live||live.pending?.token!==id)throw Error('这次确认已结束')
      await act({op:'decide',id:live.id,token:id,allow:op==='allow'})
      return inspect(live.id)
    }
    case 'stop':await act({op:'stop',id});return
    case 'pin':return pin(id)
    case 'compare':return showComparison(id)
    case 'detail':popup.close();return inspect(id)
    case 'live':if(state.active)await inspect(state.active.id);return
    case 'reuse':{
      if(!d||d.summary.id!==id||d.summary.mode==='letter')return
      const r=d.summary
      const preset=state.presets.findIndex(x=>x.model===r.model&&x.effort===r.effort)
      if(preset===-1||r.system==null)throw Error('这条记录缺少可复用的设置')
      const toolAccess={notify:'off' as const,request_input:'off' as const,clock_wait:'off' as const,environment:'off' as const,http_request:'off' as const,web_search:'off' as const,terminal:'off' as const,...r.toolAccess}
      delete toolAccess.apply_patch;delete toolAccess.view_image
      if(!r.project){
        delete toolAccess.files;delete toolAccess.write_file
        if(r.onAttach){toolAccess.files=r.onAttach.files;toolAccess.write_file=r.onAttach.write_file}
      }
      drafts.set(p.name,{preset,directory:d.projectMissing?undefined:r.project?.directory,steps:r.steps,timeout:r.timeout,toolAccess,confirmTools:r.confirmTools,mode:'trial',system:r.system})
      show('launch')
      notify(d.projectMissing?'原目录已失效，复用时已清空工作目录。':d.origin===p.origin?'已载入模型与系统上下文':'已载入设置。原点以当前版本为准。')
      return
    }
    case 'status':modal('本机服务',help(location.origin+' · Codex Core')+help('网页已连接本机服务。初念和自动收信会使用本机订阅。')+
      help('拖动旋转，滚轮缩放。可用左上角的灵域标记回到全景。')+btn('environment','本机环境','plain','box')+btn('refresh','重新读取文件','plain','cycle'));return
    case 'refresh':popup.close();return select(p.name)
  }
}
document.addEventListener('click',e=>{
  const button=(e.target as Element).closest<HTMLButtonElement>('button[data-do]')
  if(!button||button.disabled)return
  button.disabled=true
  doAction(button.dataset.do!,button.dataset.id??'').catch(e=>notify(problem(e))).finally(()=>{button.disabled=false})
})
let pollTimer:number|undefined
function schedulePoll(delay?:number){
  clearTimeout(pollTimer)
  const due=state.timer&&!state.timer.result?state.timer.timing.due:undefined
  const interval=due?Math.min(650,Math.max(50,due-Date.now()+20)):state.active?650:4000
  pollTimer=window.setTimeout(poll,delay??interval)
}
async function poll(){
  await refresh()
  schedulePoll()
}
async function refresh(){
  if(!p||refreshing||busy)return
  refreshing=true
  const rev=revision
  try{
    const s=await sync()
    if(rev!==revision)return
    if(s.timer?.token!==state.timer?.token||s.timer?.result?.reason!==state.timer?.result?.reason){
      state.timer=s.timer
      const slot=el('manualTimer')
      if(slot)slot.innerHTML=timerView(s.timer)
    }
    const mailChanged=JSON.stringify(s.receiveTools)!==JSON.stringify(state.receiveTools)||s.letters[0]?.id!==state.letters[0]?.id||s.receiveModel.model!==state.receiveModel.model||s.receiveModel.effort!==state.receiveModel.effort
    const systemChanged=s.systems.被唤醒!==state.systems.被唤醒
    const phaseChanged=s.records.some((r,i)=>r.messages!==state.records[i]?.messages||r.unread!==state.records[i]?.unread||r.status!==state.records[i]?.status||r.rounds!==state.records[i]?.rounds)
    const countsChanged=s.terminalCount!==state.terminalCount||s.searchCount!==state.searchCount||s.httpCount!==state.httpCount
    const changed=countsChanged||phaseChanged||systemChanged||mailChanged||!!s.active||!!state.active||s.records[0]?.id!==state.records[0]?.id||s.people.length!==state.people.length
    if(!online){online=true;header()}
    if(!changed)return
    const sameWait=s.active?.pending&&s.active.pending.token===state.active?.pending?.token
    if(sameWait&&!phaseChanged&&!countsChanged&&s.active?.pausing===state.active?.pausing&&!mailChanged&&!systemChanged)return
    const last=state.active?.id
    const record=page==='detail'&&d&&(d.summary.id===s.active?.id||d.summary.id===last||phaseChanged||mailChanged)?await detail(d.summary.id):null
    const profile=last!==s.active?.id||s.records[0]?.id!==state.records[0]?.id?await spirit(p.name):p
    if(rev!==revision)return
    const scroll=s.active?.pending&&s.active.pending.token!==state.active?.pending?.token?0:el('body')?.scrollTop??0
    const folds=Array.from(sheet.querySelectorAll('details')).map(e=>e.open)
    const toggle=state.active?.id!==s.active?.id||s.records[0]?.id!==state.records[0]?.id
    if(systemChanged)for(const a of drafts.values())if(a.system===state.systems.被唤醒)a.system=s.systems.被唤醒
    state=s;p=profile
    refreshLetter(state)
    if(record)d=record
    if(record||page==='mail'||page==='records'||page==='launch'&&(toggle||systemChanged)||page==='origin'&&toggle){
      const draft=sameWait&&el<HTMLTextAreaElement>('toolInput')
      show(page)
      const field=el<HTMLTextAreaElement>('toolInput')
      if(draft&&field)field.value=draft.value
      sheet.querySelectorAll('details').forEach((x,i)=>x.open=folds[i]??false)
      el('body').scrollTop=scroll
    }else header()
  }catch{if(online){online=false;header()}}
  finally{refreshing=false}
}
async function init(){
  try{
    state=await enter()
    const last=localStorage.getItem('lingyu.core.spirit')
    const name=state.active?.name??(last&&(last==='默认'||state.people.some(x=>x.name===last))?last:state.people[0]?.name??'默认')
    p=await spirit(name)
    if(state.active)await inspect(state.active.id)
    else show(state.manual.includes(name)?'mail':'origin')
    schedulePoll(750)
  }catch(e){
    el('welcome').innerHTML='<h1>灵域</h1>'
    modal('连接本机灵域',help(problem(e))+'<label>本机配对码<input name="key" autocomplete="off" required></label>','连接',async data=>{
      await pair(String(data.get('key')))
      location.reload()
    })
  }
}
void init()
void import('./map').then(({worldMap})=>{
  map=worldMap(el('field'))
  map.panel(!sheet.hidden)
}).catch(()=>notify('场景加载失败，仍可使用原点、初念、信件和记录'))
