import {isLaunch,liveLabel,fold,prose,toolTitle} from './mind'
import {groups,native,ops} from '../engine/abilities.json'
import {showImpressions,showTrail} from './trail'
import {openHeart} from './heart'
import {reading} from './reading'
import {commands} from './commands'
import {traceRoute} from './trace'
import './style.css'
import {actions,pairing,people,selected,selection} from './session'
import {header as renderHeader,keepView,workspace,inspector,setup,restoreTabs,rememberRound,collapseSide,getTab,closeTab,type Page} from './debug/workspace'
import {overview,bindOverview,resources,bindResources} from './debug/overview'
import {experiment,bindExperiment,compareWithPrevious} from './debug/experiment'
import {updateDock} from './debug/dock'
import {openSandbox} from './debug/sandbox'
import {inbox,interact} from './interactions'
import {openHttp} from './http'
import {openSearch} from './search'
import './workbench.css'
import './debug/desk.css'
import {openPatch} from './patch'
import {openFiles} from './files'
import {timerView} from './clock'
import {pin,showComparison} from './compare'
import {area,blank,btn,el,esc,help,modal,notify,problem,round,sep} from './ui'
import {act,detail,enter,spirit,sync} from './client'
import {create,images,origin} from './spirit'
import {launch,bindLaunch,stepBudget,type Draft} from './launch'
import {launchAccess} from './access'
import {mailbox,openLetter,refreshLetter,compose,configure} from './mail'
import {model,filtersView,bindRecords,bindReport,pre,report,showMinds} from './records'
import type {State,Profile,Detail} from '../server/store.ts'

const sheet=el('sheet'),popup=el<HTMLDialogElement>('popup')
let page:Page='overview',state:State,p:Profile,d:Detail|undefined
let revision=0,online=true,refreshing=false,busy=false
const references=new Map<string,string>()
const drafts=new Map<string,Draft>()
function draft(){
  let current=drafts.get(p.name)
  if(!current){
    const prev=state.records.find(x=>x.name===p.name&&isLaunch(x)&&x.system!=null)
    const preset=state.presets.findIndex(v=>v.model===prev?.model&&v.effort===prev?.effort)
    current={preset:Math.max(0,preset),system:state.systems.被唤醒,mode:'trial'}
    drafts.set(p.name,current)
  }
  return current
}
function header(){
  renderHeader(page,p.name,state,online,page==='detail'?d:undefined)
}
function dock(){
  const round=Number(el('traceFocus')?.dataset.round)
  updateDock(state,page==='detail'?d:undefined,round?round-1:undefined)
}
sheet.addEventListener('tracechange',()=>{rememberRound();dock()})
function panel(title:string,subtitle:string,body:string,foot='',back=false){
  const toggle=page==='launch'||page==='detail'?'<button type="button" id="toggleInspector" class="under"></button>':''
  sheet.innerHTML=`<div class="head">${back?round('records','返回记录','back'):''}
    <div><h2>${esc(title)}</h2><small>${esc(subtitle)}</small></div>${page==='launch'?btn('raw','查看原点','under','eye'):''}${toggle}</div>
    <div id="body" tabindex="-1">${body}</div><div id="foot">${foot}</div>`
}
function show(view:Page){
  page=view
  const restore=workspace(view,p.name,state,view==='detail'?d?.summary.id:'')
  header()
  if(view==='overview'){
    panel('总览','本体与试跑 · '+state.records.length+' 次行动',overview(state,p.name))
    bindOverview(state,p.name)
  }
  if(view==='sandbox'){
    document.querySelector<HTMLButtonElement>('#dock [data-tab=terminal][aria-expanded=true]')?.click()
    openSandbox(sheet)
  }
  if(view==='resources'){
    panel('资源用量','按灵、模型与思考强度筛选',resources(state,p.name))
    bindResources(state,p.name)
  }
  if(view==='experiment'){
    panel('实验对比',p.name+' · 启蒙、试跑与刻度唤醒',experiment(state,p.name))
    bindExperiment(state,p.name,restore)
  }
  if(view==='system'){
    panel('系统',location.origin,`<div class="settings-grid">
      <div><h3>本机服务</h3>
      <div class="term"><b>Codex Core</b><span>${esc(location.origin)}</span></div>
      <div class="term"><b>自动收信</b><span>每 ${state.batchMinutes} 分钟 · ${esc(model(state.receiveModel.model))} · ${esc(state.receiveModel.effort)}</span></div>
      ${btn('configure','收信设置','plain','mail')} ${btn('environment','本机环境','plain','box')}
      ${sep}<h3>系统上下文</h3>
      ${btn('systems','被唤醒','plain','stars','被唤醒')} ${btn('systems','收信寄信','plain','mail','收信寄信')} ${btn('systems','梳理印象','plain','box','格林童话·梳理印象')}
      ${sep}<h3>工具与时钟</h3>
      ${btn('skill','构思说明','plain','box')} ${btn('clock','读取服务器时间','plain','clock')}<div id="manualTimer">${timerView(state.timer)}</div></div>
      <div><h3>本机模型目录</h3>${catalog()}</div></div>`)
  }
  if(view==='origin'){
    panel('原点',p.name,origin(p,true),
      (p.name==='默认'?btn('create','新建灵','plain','add'):btn('raw','原点全文','plain','eye'))+
      (state.manual.includes(p.name)?btn('mail','进入信件','primary','mail'):btn('launch','进入启蒙','primary','open')))
  }
  if(view==='mail'){
    panel('信件',p.name+' · 往来',mailbox(state,p.name),
      btn('configure','收信设置','plain','settings')+btn('systems','系统上下文','under')+(p.name==='默认'?btn('people','切换灵','primary','person'):btn('compose','寄信','primary','mail')))
  }
  if(view==='records'){
    const rows=state.records.filter(r=>r.name===p.name)
    panel('思维记录',p.name+' · '+rows.length+' 次行动',
      rows.length?filtersView:blank('clock','暂无记录','从启蒙开始一次试跑。'),
      btn('people','切换灵','plain','person')+btn('launch','进入启蒙','primary','stars'))
    if(rows.length)bindRecords(rows,p.name)
  }
  if(view==='launch'){
    const a=draft()
    panel('启蒙',p.name+' · '+(p.birth.domain||(p.name==='默认'?'默认模板':'域未填写')),launch(p,state,a),
      '<div class="hint"><strong id="runSummary"></strong><br>使用本机订阅，文件改动和寄信真实生效</div>'+btn('run','','primary','play'))
    bindLaunch(a,state,p)
  }
  if(view==='detail'&&d){
    const id=d.summary.id,live=state.running.find(l=>l.id===id)
    const records=state.records.filter(r=>r.name===d!.summary.name)
    const index=records.findIndex(r=>r.id===id)
    const prev=records[index+1],next=records[index-1]
    const received=d.summary.mode==='letter'
    const sent=state.letters.filter(e=>'run' in e.source&&e.source.run===id)
    panel(received?'收信':d.summary.mode==='wake'?(d.summary.thought==='梳理印象'?'梳理印象':'刻度唤醒'):d.variantOf?'同线程对照':d.summary.mode==='trial'?'独立试跑':'启蒙',d.summary.name+' · 第 '+(records.length-index)+' 条记录　'+model(d.summary.model)+' · '+(d.summary.effort??'—'),
      report(d,live,btn('trail','行动脉络','under','link',id)+(live&&!live.stopping&&!live.pausing&&!live.waitingTick?btn('pause','本轮后暂停','pale',undefined,id):'')+
      (d.pause&&d.requests.at(-1)?.tools?.visible.includes('inspect_context')?btn('materials','审视脑海','pale','nodes',id):'')+
      (d.pause&&!d.projectMissing?btn('resume','续发或追加输入','primary','play',id):'')+
      (d.variantOf?btn('detail','对照来源','under','back',d.variantOf):'')+
      (d.retryOf?btn('detail','重试来源 · 第 '+(d.retryRound??1)+' 次推理','under','back',d.retryOf):'')+
      (d.retryable&&!state.running.some(l=>l.mode==='trial')?btn('retry','重试第 '+d.requests.length+' 次推理','pale','cycle',id):'')+
      sent.map(e=>btn('letter','寄给 '+e.to+' · '+e.summary,'under','mail',e.id)).join('')),
      `<div class="row">${prev?round('detail','上一条','back',prev.id):''}${next?round('detail','下一条','open',next.id):''}</div>`+
      (!received&&records.some(r=>r.id!==id&&r.mode!=='letter')?btn('experimentFrom','对比记录','under','cycle',id):'')+
      btn('copyRecord','复制记录链接','under','link',id)+
      (d.canVary&&!state.running.some(l=>l.mode==='trial')?btn('variant','同线程对照','under','cycle',id):'')+
      btn('history','思维','plain','pulse')+(live?btn('stop','停止','danger','stop',id):
      received?btn('letter','查看来信','pale','mail',id):btn('reuse','复用设置','primary','cycle',id,'title="沿用模型和系统上下文，使用当前原点"')),true)
    bindReport(d,live)
  }
  inspector(view)
  restore?.()
  dock()
  if(view==='detail'&&!restore&&traceRoute()&&!state.running.some(l=>l.id===d?.summary.id))
    sheet.querySelector('.round-item[aria-pressed=true]')?.scrollIntoView({block:'nearest'})
}
function catalog(){
  return state.capabilities.map(m=>'<div class="term"><b>'+esc(m.model)+'</b><span>'+
    esc([m.window??'容量未知',m.inputs?.join(' / '),m.lite==null?'':m.lite?'Lite':'Responses',m.efforts.join(' / ')].filter(Boolean).join(' · '))+'</span></div>').join('')||help('无本机目录，仅显示预设')
}
async function select(name:string,view?:Page){
  const rev=++revision
  const [s,profile]=await Promise.all([sync(),spirit(name)])
  if(rev!==revision)return
  state=s;p=profile;d=undefined
  localStorage.setItem(selection,name)
  show(view??(state.manual.includes(name)?'mail':'origin'))
}
async function inspect(id:string){
  const rev=++revision
  const [s,record]=await Promise.all([sync(),detail(id)])
  const profile=await spirit(record.summary.name)
  if(rev!==revision)return
  const pending=page==='detail'&&d?.summary.id===id?state.running.find(l=>l.id===id)?.pending?.token:undefined
  const draft=pending&&pending===s.running.find(l=>l.id===id)?.pending?.token?el<HTMLTextAreaElement>('toolInput')?.value:undefined
  state=s;p=profile;d=record
  show('detail')
  const field=el<HTMLTextAreaElement>('toolInput')
  if(field&&draft!==undefined)field.value=draft
  if(state.active)schedulePoll()
}
function launchScope(){
  const a=draft(),toolAccess=launchAccess(a.toolAccess,!!a.directory)
  return {name:p.name,directory:a.directory,toolAccess,confirmTools:a.confirmTools}
}
async function run(){
  if(busy)return
  const a=draft()
  if(a.loading)throw Error('图片读取中，请稍候')
  if(a.timeout!==undefined&&(!Number.isInteger(a.timeout)||a.timeout<1||a.timeout>90))throw Error('请输入 1 到 90 秒的整数')
  busy=true
  try{
    const id=await act({op:'run',...(a.images?.length?{images:a.images}:{}),...launchScope(),origin:p.origin,system:a.system,steps:a.steps,timeout:a.timeout,mode:a.mode,...state.presets[a.preset]})
    if(a.reference)references.set(id,a.reference)
    a.images=undefined
    await inspect(id)
  }finally{busy=false}
}
async function doAction(op:string,id:string){
  if(!p)return
  if(state.manual.includes(p.name)&&['launch','records','experiment','filesHome'].includes(op))return show('mail')
  switch(op){
    case 'structure':window.open('/structure?spirit='+encodeURIComponent(p.name),'_blank','noopener');return
    case 'domain':window.open('/domain','_blank','noopener');return
    case 'agent':window.open('/agent'+(page==='detail'&&d?'?run='+encodeURIComponent(d.summary.id):''),'_blank','noopener');return
    case 'design':window.open('/agent?mode=design','_blank','noopener');return
    case 'sandbox':case 'overview':case 'origin':case 'launch':case 'experiment':case 'resources':case 'system':case 'mail':case 'records':
      ++revision;show(op);return
    case 'sidebar':collapseSide();return
    case 'panel':el('dock-toggle').click();return
    case 'filesHome':
      ++revision;show('launch')
      if(draft().directory)return openFiles(draft().directory!)
      el('directory').focus();notify('先在启蒙填写工作目录');return
    case 'tab':case 'closeTab':{
      const tab=op==='tab'?getTab(id):closeTab(id)
      if(!tab)return
      if(tab.id)return inspect(tab.id)
      if(tab.name&&tab.name!==p.name)return select(tab.name,tab.page)
      ++revision;show(tab.page);return
    }
    case 'commands':commands(state,p.name,(op,key)=>void doAction(op,key).catch(e=>notify(problem(e))));return
    case 'fullAnswer':if(d)modal('最后输出','<div class="editor">'+reading(d.summary.final)+'<details><summary>原文</summary>'+pre(d.summary.final)+'</details></div>');return
    case 'people':people(state,p.name,true);return
    case 'inbox':return inbox(await sync())
    case 'openInbox':popup.close();return inspect(id)
    case 'choose':{
      const field=el<HTMLTextAreaElement>('incoming')??el<HTMLTextAreaElement>('toolInput')
      field.value=id;field.focus();return
    }
    case 'append':case 'post':case 'ask':case 'readNote':case 'respond':case 'omit':
      if(d)return interact(op,id,d,inspect)
      return
    case 'materials':{
      if(!d?.pause||id!==d.summary.id)return
      const after=d.pause.after
      return (await import('./materials')).openMaterials(id,after,async()=>{
        if(page==='detail'&&d?.summary.id===id)await inspect(id)
      })
    }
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
      const live=state.running.find(l=>l.pending?.token===id)
      if(!live?.pending?.wait||live.pending.token!==id)throw Error('这次等待已结束')
      await act({op:'wake',id:live.id,token:id})
      return inspect(live.id)
    }
    case 'clock':notify('服务器 UTC · '+await act({op:'clock_now'}));return
    case 'compose':compose(state,p.name,()=>select(p.name,'mail'));return
    case 'systems':{
      const current=await sync()
      const scene=id==='格林童话·梳理印象'?'格林童话·梳理印象':page==='mail'||id==='收信寄信'?'收信寄信':'被唤醒'
      const previous=current.systems[scene]
      modal('系统上下文 · '+scene,'<div class="editor"><textarea rows="12" name="text" spellcheck="false" aria-label="系统上下文"></textarea>'+
        help(scene==='格林童话·梳理印象'?'格林童话域共用。保存后只影响新开始的梳理行动。':scene==='被唤醒'?'保存后用于所有灵的启蒙和试跑，并载入当前编辑框。':'单独成行的「信件地址：」和「对方留言：」同时存在时，收信自动填入链接与短讯。')+'</div>','保存',async data=>{
          const text=String(data.get('text'))
          await act({op:'system',scene,previous,text})
          state.systems[scene]=text
          if(scene==='被唤醒'){
            for(const [name,a] of drafts)if(name===p.name||a.system===previous)a.system=text
            if(page==='launch')show('launch')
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
    case 'skill':{
      const guide=Object.entries(groups).map(([key,text])=>{
        const actions=Object.entries(ops).filter(([,op])=>op.group===key)
        const list=(native[key as keyof typeof native]??[]).map(name=>toolTitle(name,key)+' · '+key+'.'+name)
        return '<h3>'+esc(text)+'</h3>'+actions.map(([name,op])=>
          fold(op.title+' · '+key+'.'+name,prose(op.description)+pre(JSON.stringify(op.parameters,null,2)))).join('')+
          (list.length?help(list.join('、')):'')
      }).join('')
      modal('灵域能力 · 工具说明',help('以下是全部操作。每轮实际可用的工具见运行记录中的声明，暂停时可在「审视脑海」查看或加载。')+
        guide+fold('兼容操作 · select_context',pre(state.skill)))
      return
    }
    case 'catalog':modal('本机模型目录',catalog());return
    case 'raw':modal('原点 · '+p.name,'<div class="editor">'+pre(p.origin)+'</div>');return
    case 'images':images(p);return
    case 'impressions':return showImpressions(p.name)
    case 'reviewHeart':return openHeart(p.name,'梳理印象')
    case 'trail':return showTrail(id)
    case 'heart':return openHeart(p.name)
    case 'minds':showMinds((await spirit(p.name)).minds);return
    case 'history':if(d)showMinds(d.history);return

    case 'variant':{
      if(!d?.canVary||id!==d.summary.id||state.running.some(l=>l.mode==='trial')||busy)return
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
      if(!d?.pause||id!==d.summary.id||busy)return
      const after=d.pause.after
      modal('从第 '+after+' 次思考后续发',help('沿用当前思维和模型，已执行的工具不会重放。新推理会使用订阅，模型仍可发起新的工具调用。')+
        stepBudget(1)+'<label>追加输入（可选）<textarea name="text" rows="5" placeholder="留空时直接使用已保存的脑海"></textarea></label>',
        '续发',async data=>{
          await inspect(await act({op:'resume',id,after,steps:Number(data.get('steps')),text:String(data.get('text'))}))
        })
      return
    }
    case 'retry':
      if(busy||state.running.some(l=>l.mode==='trial')||!d?.retryable||d.summary.id!==id)return
      if(!confirm('从未收到回执的请求恢复脑海，创建独立试跑。不会重放之前的工具。上次请求可能已计费，本次会再次使用订阅，最多推理 '+d.retrySteps+' 次。模型新发出的寄信仍会真实送达。继续吗？'))return
      busy=true
      try{await inspect(await act({op:'retry',id}))}finally{busy=false}
      return
    case 'run':return run()
    case 'answer':case 'skip':{
      const live=state.running.find(l=>l.pending?.token===id)
      if(!live||live.pending?.token!==id)throw Error('这次输入已结束')
      const text=op==='answer'?el<HTMLTextAreaElement>('toolInput').value:null
      await act({op:'input',id:live.id,token:id,text})
      return inspect(live.id)
    }
    case 'allow':case 'deny':{
      const live=state.running.find(l=>l.pending?.token===id)
      if(!live||live.pending?.token!==id)throw Error('这次确认已结束')
      await act({op:'decide',id:live.id,token:id,allow:op==='allow'})
      return inspect(live.id)
    }
    case 'stop':await act({op:'stop',id});return
    case 'copyRecord':
      await navigator.clipboard.writeText(location.origin+'/debug'+(traceRoute()?.id===id?location.hash:'?record='+encodeURIComponent(id)))
      notify('已复制本机记录链接')
      return
    case 'pin':return pin(id)
    case 'compare':return showComparison(id)
    case 'detail':popup.close();return inspect(id)
    case 'live':
      if(state.running.length>1){
        modal('正在运行的思维',state.running.map(l=>btn('detail',liveLabel(l),'plain full','pulse',l.id)).join(sep))
      }else if(state.active)await inspect(state.active.id)
      return
    case 'experimentFrom':
      compareWithPrevious(state,p.name,id,d?.variantOf??references.get(id))
      ++revision;show('experiment');return
    case 'reuseRecord':
      await inspect(id)
      if(page!=='detail')return
      return doAction('reuse',id)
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
      drafts.set(p.name,{preset,reference:id,directory:d.projectMissing?undefined:r.project?.directory,steps:r.steps,timeout:r.timeout,toolAccess,confirmTools:r.confirmTools,mode:'trial',system:r.system})
      show('launch')
      notify(d.projectMissing?'原目录已失效，复用时已清空工作目录。':d.origin===p.origin?'已载入模型与系统上下文':'已载入设置。原点以当前版本为准。')
      return
    }
    case 'status':modal('本机服务',state.running.map(l=>btn('detail',liveLabel(l),'plain full','pulse',l.id)).join('')+help(location.origin+' · Codex Core')+help('网页已连接本机服务。启蒙和自动收信会使用本机订阅。')+
      help('Ctrl+K 快速前往 · Ctrl+B 切换侧栏 · Ctrl+J 切换辅助面板')+btn('environment','本机环境','plain','box')+btn('refresh','重新读取文件','plain','cycle'));return
    case 'refresh':popup.close();return select(p.name)
  }
}
window.addEventListener('popstate',()=>{
  if(!state)return
  if(location.hash==='#sandbox'){++revision;show('sandbox');return}
  const route=traceRoute()
  if(route&&(route.id!==d?.summary.id||page!=='detail')){
    if(state.records.some(r=>r.id===route.id))void inspect(route.id).catch(e=>notify(problem(e)))
  }else if(page==='detail')el('plot')?.dispatchEvent(new Event('route'))
})
document.addEventListener('keydown',e=>{
  if(!p||popup.open||e.isComposing||e.defaultPrevented||(e.target as Element)?.closest('.xterm'))return
  if(e.ctrlKey&&!e.altKey&&!e.shiftKey&&['b','j'].includes(e.key.toLowerCase())){
    e.preventDefault()
    if(e.key.toLowerCase()==='b')collapseSide()
    else el('dock-toggle').click()
    return
  }
  const typing=(e.target as Element)?.closest('input,textarea,select,[contenteditable]')
  if((e.key==='/'&&!typing||e.ctrlKey&&e.key.toLowerCase()==='k')&&!e.altKey){
    e.preventDefault()
    void doAction('commands','')
  }else if(e.key==='Escape'&&!typing&&page!=='overview'){
    void doAction(page==='detail'?'records':'overview','')
  }
})
actions(doAction)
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
    if(s.running.length===1&&state.running.length===1&&sameWait&&!phaseChanged&&!countsChanged&&s.active?.pausing===state.active?.pausing&&!mailChanged&&!systemChanged)return
    const current=page==='detail'?d?.summary.id:undefined
    const live=s.running.find(l=>l.id===current),previous=state.running.find(l=>l.id===current)
    const record=current&&(live||previous||phaseChanged||mailChanged)?await detail(current):null
    const toggle=s.running.length!==state.running.length||s.running.some((l,i)=>l.id!==state.running[i].id)||s.records[0]?.id!==state.records[0]?.id
    const profile=toggle?await spirit(p.name):p
    if(rev!==revision)return
    const newWait=live?.pending&&live.pending.token!==previous?.pending?.token
    if(systemChanged)for(const a of drafts.values())if(a.system===state.systems.被唤醒)a.system=s.systems.被唤醒
    state=s;p=profile
    refreshLetter(state)
    if(record)d=record
    const changedView=page==='overview'||page==='resources'&&phaseChanged||page==='system'&&mailChanged||
      page==='mail'&&(mailChanged||phaseChanged)||page==='records'&&phaseChanged||
      page==='launch'&&(toggle||systemChanged)||page==='origin'&&toggle
    if(record||changedView){
      const restore=keepView()
      show(page)
      restore()
      if(newWait)sheet.querySelector('.approval')?.scrollIntoView({block:'nearest'})
    }else {header();dock()}
  }catch{if(online){online=false;header()}}
  finally{refreshing=false}
}
async function init(){
  try{
    state=await enter()
    const params=new URLSearchParams(location.search)
    const target=params.get('record')
    const requested=params.get('spirit')
    const reload=performance.getEntriesByType('navigation').some(e=>(e as PerformanceNavigationTiming).type==='reload')
    const previous=reload?restoreTabs(state):undefined
    const name=selected(state,requested||previous?.name||localStorage.getItem(selection))
    p=await spirit(name)
    const waiting=state.running.find(l=>l.pending)
    const recordId=target??traceRoute()?.id??(requested?undefined:previous?.id??waiting?.id)
    if(target||requested)history.replaceState(null,'',location.pathname+location.hash)
    if(location.hash==='#sandbox'&&!target&&!requested){show('sandbox');schedulePoll(750);return}
    if(recordId&&state.records.some(r=>r.id===recordId))await inspect(recordId)
    else if(!requested&&!previous&&state.active&&reload)await inspect(state.active.id)
    else show(!requested&&previous&&previous.page!=='detail'?previous.page:'overview')
    if(recordId&&d?.summary.id!==recordId)notify('未找到这条行动记录')
    schedulePoll(750)
  }catch(e){pairing(e)}
}
setup()
void init()
