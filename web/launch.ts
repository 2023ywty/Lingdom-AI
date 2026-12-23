import {icon} from './marks'
import type {Profile,State,ToolAccess} from '../server/store.ts'
import {reading} from './reading'
import {lastOutput} from './response'
import {btn,el,esc,help,opt,sep,time} from './ui'
import {fold,model,pre,isLaunch,runType} from './mind'
import {bindPictures,pictureFields} from './pictures'
import {timerView} from './clock'

export type Draft={reference?:string,showReference?:boolean,images?:import('../server/images.ts').Upload[],loading?:boolean,directory?:string,steps?:number,confirmTools?:(keyof ToolAccess)[],toolAccess?:Partial<ToolAccess>,timeout?:number,system:string,preset:number,mode:'trial'|'first'}
export const stepBudget=(steps=10)=>'<label>本段最多推理次数<select id="steps" name="steps">'+
  Array.from({length:10},(_,i)=>opt(String(i+1),i===0?'1 次 · 单步':(i+1)+' 次 · 自动续发',steps===i+1)).join('')+'</select></label>'

function policies(draft:Draft,mail:boolean,timer:State['timer']){
  const choice=(name:keyof ToolAccess,title:string,description:string,initial=false)=>{
    const mode=draft.toolAccess?.[name]??(initial?'initial':'deferred')
    const extra=name==='files'?' · view_image':name==='write_file'?' · apply_patch':''
    return `<div class="policy">
      <details><summary>${title}<small>${name}${extra}</small></summary>${help(description)}</details>
      <select data-tool="${name}" aria-label="${title}加载方式">
        ${opt('initial','起始加载',mode==='initial')+opt('deferred','按需加载',mode==='deferred')+opt('off','关闭',mode==='off')}
      </select>
      <label class="confirm-tool" title="每次执行前确认"><input type="checkbox" aria-label="${title}逐次确认" data-confirm="${name}" ${draft.confirmTools?.includes(name)?'checked ':''}${mode==='off'?'disabled':''}></label>
    </div>`
  }
  return `<div class="line"><span class="hint">权限与加载方式</span>${btn('skill','构思 · 工具说明','under','open')}</div>
    <div class="policy legend"><span id="toolCount"></span><span>加载方式</span><span>逐次确认</span></div>
    ${choice('terminal','本机终端','按当前 Windows 用户权限执行，可访问目录外文件、网络和其他终端。进程跨行动保留。',true)}
    ${choice('environment','执行环境','可读取全部环境变量（含密钥）、接入或切换项目，修改后续终端环境。')}
    ${choice('web_search','网络搜索','使用本机订阅。仅附带调用时主动填写的文字。')}
    ${choice('http_request','网络通信','可访问公网、本机及局域网。完整请求与响应含凭据明文保存在本机。')}
    ${choice('request_input','请求输入','即时答复时限从本轮请求开始计 90 秒，异步答复随下次自然请求送入。')}
    ${choice('notify','工作台通知','仅在灵域网页显示，不等待答复。')}
    ${choice('clock_now','服务器时间','读取本机服务器的 UTC 时间。')}
    ${choice('clock_wait','等待','工具时限从本轮请求开始计 90 秒，可在运行记录中提前结束。')}
    ${mail?choice('send_letter','寄信','独立试跑也会真实投递，自动收信将使用订阅。',true):''}
    <div id="filePolicy" class="hint"></div>
    ${choice('files','读取与看图','含目录枚举、搜索、监听和图片读取。读取内容可能发送给模型。',true)}
    ${choice('write_file','写入与补丁','直接写入原文件。补丁可新增、修改、移动和删除。',true)}
    ${help('构思始终可用，可发现并加载按需工具。文件开关不限制终端，终端可访问项目外的文件和网络。')}
    <div class="line manual">${btn('clock','读取服务器时间','under','clock')}<div id="manualTimer">${timerView(timer)}</div>${btn('terminal','管理进程','under','terminal')}</div>`
}

export function launch(p:Profile,state:State,draft:Draft){
  const fresh=p.name!=='默认'&&!p.minds.some(m=>m.title==='启蒙'&&m.heart)
  const modes=fresh||draft.mode==='first'?`<label>运行方式<select id="mode">${opt('trial','独立试跑',draft.mode==='trial')}${opt('first',fresh?'写入本体的启蒙':'本体已有启蒙',draft.mode==='first')}</select></label>`:''
  return `<div class="workbench" id="launch">
    <div class="column">
      <div class="line"><strong>本次系统上下文</strong><div>${btn('systems','共用原文','under','settings')}<button id="resetSystem" class="under">还原</button><button id="clear" class="under">清空</button></div></div>
      <textarea aria-label="系统上下文" id="system" spellcheck="false" rows="4" placeholder="留空时不添加系统文本"></textarea>
      <div class="hint" id="charCount"></div>
      <div class="line"><strong>推理设置</strong>${btn('catalog','模型目录','under','open')}</div>
      <div class="parameters">
        <label>模型与思考强度<select id="preset">${state.presets.map((x,i)=>opt(String(i),model(x.model)+' · '+x.effort,i===draft.preset)).join('')}</select></label>
        ${stepBudget(draft.steps)}<label>单次推理超时（秒）<input type="number" min="1" max="90" step="1" id="timeout" value="${draft.timeout??90}"></label>
        ${modes}
      </div>
      <div class="hint" id="modeHint"></div>
      ${sep}
      <div class="line"><strong>工作目录</strong><div>${btn('environment','查看环境','under','box')}<span id="projectControls" ${draft.directory?'':'hidden'}>${btn('patch','文件补丁','under')}${btn('project','操作文件','under','open')}</span></div></div>
      <input id="directory" aria-label="工作目录" autocomplete="off" placeholder="可选 · 本机项目的绝对路径" value="${esc(draft.directory)}">
      ${pictureFields}
      ${fold('启蒙中的材料',help('首次发送原点和自我正文，后续每次请求固定带入自我。')+fold('a00 · 原点.md',pre(p.origin))+fold('a01 · 自我.md',pre(p.self)))}
    </div>
    <div class="column">
      <div id="launchModes"><button type="button">本次工具设置</button><button type="button">参照记录</button></div>
      <div id="launchTools">${policies(draft,p.name!=='默认',state.timer)}</div>
      <div id="reference" hidden></div>
    </div>
  </div>`
}

function references(a:Draft,state:State,name:string){
  const rows=state.records.filter(r=>r.name===name)
  const list=rows.filter(r=>r.mode!=='letter')
  const panel=el('reference'),buttons=el('launchModes').querySelectorAll('button')
  function draw(){
    const r=list.find(x=>x.id===a.reference)??list.find(isLaunch)??list[0]
    if(!r){panel.innerHTML=help('有启蒙或试跑记录后，可在这里对照原文和输出。');return}
    a.reference=r.id
    panel.innerHTML='<select aria-label="参照记录">'+list.map(x=>opt(x.id,'#'+(rows.length-rows.indexOf(x))+'　'+runType(x)+'　'+time(x.started)+'　'+model(x.model)+' · '+x.effort,x.id===r.id)).join('')+'</select>'+
      '<div class="line"><span class="hint">'+r.rounds+' 次思考 · '+(r.total?.toLocaleString('zh-CN')??'—')+' Token</span>'+
      btn('detail','打开详情','under','open',r.id)+'</div><h3>当时的系统上下文</h3>'+
      (r.system==null?help('未记录'):pre(r.system||'（空）'))+'<h3>最后输出</h3>'+
      (r.final?reading(r.final):help(r.error||lastOutput(r)))
    panel.querySelector('select')!.onchange=e=>{a.reference=(e.target as HTMLSelectElement).value;draw()}
  }
  function show(ref:boolean){
    a.showReference=ref
    panel.hidden=!ref
    el('launchTools').hidden=ref
    buttons.forEach((b,i)=>b.setAttribute('aria-pressed',String(!!i===ref)))
    if(ref)draw()
  }
  buttons.forEach((b,i)=>b.onclick=()=>show(!!i))
  show(!!a.showReference)
}
export function bindLaunch(a:Draft,state:State,p:Profile){
  const name=p.name
  references(a,state,name)
  bindPictures(a)
  const system=el<HTMLTextAreaElement>('system')
  system.value=a.system
  const describe=()=>el('charCount').textContent=a.system.length+' 字符 · 每次请求使用'+(a.system===state.systems.被唤醒?'共用原文':'本次草稿')
  describe()
  system.oninput=()=>{a.system=system.value;describe()}
  const replace=(text:string)=>{a.system=text;system.value=text;describe();system.focus()}
  el('resetSystem').onclick=()=>replace(state.systems.被唤醒)
  el('clear').onclick=()=>replace('')
  const directory=el<HTMLInputElement>('directory')
  const fields=Array.from(el('launch').querySelectorAll<HTMLSelectElement>('select[data-tool]'))
  function count(){
    const active=fields.filter(f=>a.directory||!['files','write_file'].includes(f.dataset.tool!))
    const total=(mode:string)=>active.filter(f=>f.value===mode).length
    el('toolCount').textContent=`起始 ${total('initial')} 组 · 按需 ${total('deferred')} 组 · 关闭 ${total('off')} 组`
    el('filePolicy').textContent=a.directory?'已填写目录 · 文件权限随行动生效':'未填目录 · 以下两组在接入项目后生效'
    el('projectControls').hidden=!a.directory
  }
  count()
  directory.oninput=()=>{a.directory=directory.value.trim();count()}
  const preset=el<HTMLSelectElement>('preset'),steps=el<HTMLSelectElement>('steps')
  const timeout=el<HTMLInputElement>('timeout')
  timeout.oninput=()=>{a.timeout=timeout.valueAsNumber;hint()}
  for(const field of fields){
    const name=field.dataset.tool as keyof ToolAccess
    const confirm=el('launch').querySelector<HTMLInputElement>('[data-confirm="'+name+'"]')!
    confirm.onchange=()=>{
      const selected=new Set(a.confirmTools)
      if(confirm.checked)selected.add(name)
      else selected.delete(name)
      a.confirmTools=[...selected]
    }
    field.onchange=()=>{
      a.toolAccess={...a.toolAccess,[name]:field.value}
      confirm.disabled=field.value==='off'
      count()
    }
  }
  const mode=el<HTMLSelectElement>('mode')
  const button=el('foot').querySelector<HTMLButtonElement>('[data-do=run]')!
  const used=p.minds.some(m=>m.title==='启蒙'&&m.heart)
  function hint(){
    const trial=a.mode==='trial'
    const occupied=state.running.find(l=>trial?l.mode==='trial':l.name===name&&l.mode!=='trial'&&l.thought==='启蒙')
    const blocked=!trial&&used&&!occupied
    const modeText=trial?'试跑思维单独保存，工具执行和寄信仍会生效。':blocked?'本体已有启蒙。如需试跑，请主动切换运行方式。':
      '写入本体的启蒙。'+(p.birth.domain==='格林童话'?'若已开启梳理印象，行动结束后还会自动消耗订阅。':'')
    el('modeHint').textContent=modeText+'单次推理最多 '+(a.timeout||90)+' 秒，次数用完仍需继续时暂停。'
    button.disabled=blocked
    button.dataset.do=occupied?'detail':'run'
    button.dataset.id=occupied?.id??''
    if(occupied){
      el('runSummary').textContent=occupied.name+' · '+runType(occupied)+'运行中'
      button.innerHTML=icon('pulse',16)+'查看正在运行的思维'
      return
    }
    const m=state.presets[a.preset]
    el('runSummary').textContent=model(m.model)+' · '+m.effort+' · '+(a.steps===1?'单步':'最多 '+(a.steps??10)+' 次')
    button.innerHTML=blocked?'已有启蒙':icon('play',16)+(trial?'独立试跑':'开启启蒙')
  }
  if(mode)mode.onchange=()=>{a.mode=mode.value as Draft['mode'];hint()}
  steps.onchange=()=>{a.steps=Number(steps.value);hint()}
  preset.onchange=()=>{a.preset=Number(preset.value);hint()}
  hint()
}
