import type {Model} from '../../server/store.ts'
import type {Production,Script,Seat,TheaterView} from '../../server/theater/contract.ts'
import {area,btn,el,esc,modal,opt,round,time} from '../ui'
import {fold,model,prose} from '../mind'
import {icon} from '../marks'

export const modelName=(m:Partial<Model>)=>model(m.model)+' · '+(m.effort??'—')
export const optionList=(models:Model[],m?:Model)=>models.map((x,i)=>opt(String(i),modelName(x),x.model===m?.model&&x.effort===m?.effort)).join('')
const field=(d:FormData,key:string)=>String(d.get(key)??'')
// HTML consumes a leading line break immediately inside a textarea.
const draft=(value?:string)=>'\n'+(value??'')
export const heading=(step:string,title:string,note:string,controls='')=>`<header class="heading">
  <div><div class="overline">${step}</div><h2>${esc(title)}</h2><div class="sub">${esc(note)}</div></div>
  <div class="row">${controls}</div></header>`

function phase(from?:number,seconds?:number){
  return `<div class="phase"><label>起始时点<input type="number" name="from" min="1" required value="${from??''}"></label>
    <label>每时点秒数<input type="number" name="duration" min="1" max="86400" required value="${seconds??''}"></label>
    ${round('remove-phase','移除阶段','minus')}</div>`
}
export function editScript(models:Model[],s?:Script,direct=false){
  return `<form id="script">
    ${heading('剧场设计',direct?'双灵对话':s?'另存剧场':'新建剧场','保存后可多次使用。选择入场的灵、准备场次后，再决定何时开幕。',
      '<button type="submit" class="primary">保存并选灵'+icon('open',16)+'</button>')}
    <div class="split">
      <section class="column">
        <div class="caption">${icon('book')}上下文</div>
        <div class="two"><label>剧场名称<input name="title" placeholder="为剧场命名" maxlength="100" value="${direct?'双灵对话':esc(s?.title)}" required></label>
        <label>交流方式<select name="mode">${opt('free','自由行动')+opt('native','双灵对话 · 原生交流',direct||s?.dialogue==='native')+opt('dialogue','双灵对话 · 工具发言',s?.dialogue===true)}</select></label></div>
        <label><span id="background-label">场景原文</span><textarea rows="7" name="scene" maxlength="60000">${esc(draft(s?.scene))}</textarea></label>
        ${area('system','系统上下文','双方每次请求的系统原文。选填，留空则不附加文字。',60000,false,draft(s?.system),5)}
      </section>
      <section class="column">
        <div class="caption">${icon('settings')}运行设置</div>
        <label>默认模型与思考强度<select name="model">${optionList(models,s?.model)}</select></label>
        <div class="two">
          <label class="timed">每时点秒数<input type="number" name="seconds" min="1" max="86400" value="${s?.seconds??60}" required></label>
          <label>额外重试次数<input type="number" name="retries" min="0" max="10" value="${s?.retries??2}" required></label>
        </div>
        <div id="phases">${s?.phases?.map(p=>phase(p.from,p.seconds)).join('')??''}</div>
        ${btn('phase','添加时序阶段','under','add')}
        <label class="timed">空闲时<select name="idle">${opt('wait','按正常时间等待')+opt('skip','跳到下一有效事件',s?.skipIdle)}</select></label>
        <label>指定落幕时点<input type="number" name="endTick" value="${s?.endTick??''}" min="1" placeholder="选填，到达后停止发起新请求"></label>
        <p class="hint" id="mode-hint"></p>
        <div id="relay" hidden>
          <div class="caption">${icon('network')}对话交接</div>
          <div class="turns">
            <b>第一位</b><span id="speech"></span><b>第二位</b>
            <svg aria-hidden="true" viewBox="0 0 300 54" preserveAspectRatio="none" fill="none">
              <path d="M7 10H293l-7-5M293 10l-7 5"/><path d="M293 44H7l7-5M7 44l7 5"/>
            </svg>
            <small>由你点击「下一步」交给对方</small>
          </div>
          <div id="scope-list"></div>
        </div>
      </section>
    </div>
  </form>`
}

export function addPhase(){
  el('phases').insertAdjacentHTML('beforeend',phase())
  el('phases').lastElementChild!.querySelector('input')!.focus()
}
export function scriptData(form:HTMLFormElement,models:Model[]):Script{
  const d=new FormData(form),durations=d.getAll('duration')
  const phases=d.getAll('from').map((from,i)=>({from:Number(from),seconds:Number(durations[i])})).sort((a,b)=>a.from-b.from)
  if(phases.some((p,i)=>p.from===phases[i-1]?.from))throw Error('阶段起始时点不能重复')
  const title=field(d,'title').trim()
  if(!title)throw Error('请填写剧场名称')
  return {title,dialogue:d.get('mode')==='native'?'native':d.get('mode')==='dialogue',scene:field(d,'scene'),system:field(d,'system'),seconds:Number(d.get('seconds')??60),phases,
    retries:Number(d.get('retries')),model:models[Number(d.get('model'))],skipIdle:d.get('idle')==='skip',endTick:Number(d.get('endTick'))||undefined}
}

export function seatEditor(v:TheaterView,native:boolean,seat:Seat|undefined,apply:(seat:Seat)=>void){
  const existing=seat?!seat.fields:!!v.people.length
  const original=seat?.fields
  const missing=existing&&seat&&!v.people.some(p=>p.name===seat.name)
  const single=(label:string,key:string)=>`<label>${label}<input name="${key}" value="${esc(original?.[key])}"></label>`
  modal(seat?'编辑入场分支':'添加入场的灵',`<div id="seat-editor">
    <label>分支来源<select id="from" name="from">${opt('','从默认灵衍化',!existing)}
      ${missing?opt(seat.name,seat.name+' · 原灵不可用',true):''}
      ${v.people.map((p,i)=>opt(p.name,p.name,existing&&(seat?p.name===seat.name:i===0))).join('')}</select></label>
    <label id="history">入场起点<select name="version"></select></label>
    <fieldset id="fields">
      <label>灵的名字<input name="name" value="${esc(original&&seat?.name)}" maxlength="64" required></label>
      <div class="two">${single('诞生的域','domain')}${single('唤醒者','by')}</div>
      ${area('idea','最初的念头','追加在默认原文之后',8000,false,draft(original?.idea),2)}
      ${area('wish','唤醒祈愿','追加在默认祈愿之后',8000,false,draft(original?.wish),2)}
      ${area('relations','初始关系','选填',8000,false,draft(original?.relations),2)}
    </fieldset>
    ${area('entry',native?'本次唤醒 · 仅这位灵可见':'入场补充文字',native?'仅在本场第一次行动时加入，与原点中的唤醒祈愿分开。':'只交给这位灵',8000,false,draft(seat?.entry),3)}
    <label>模型与思考强度<select name="model">${opt('','沿用剧场默认设置')+optionList(v.models,seat?.model)}</select></label>
    </div>`,'保存分支',async d=>{
    const from=field(d,'from'),name=from||field(d,'name').trim(),m=field(d,'model')
    if(!name)throw Error('请填写名字')
    const version=from?field(d,'version')||undefined:undefined
    if(from&&!v.people.some(p=>p.name===from&&(!version||p.versions.some(x=>x.id===version))))
      throw Error('原入场起点不可用，请重新选择')
    apply({name,entry:field(d,'entry'),model:m?v.models[+m]:undefined,
      fields:from?undefined:Object.fromEntries(['domain','by','idea','wish','relations'].map(key=>[key,field(d,key)])),
      version})
  })
  const select=el<HTMLSelectElement>('from'),fields=el<HTMLFieldSetElement>('fields')
  function update(){
    fields.disabled=fields.hidden=!!select.value
    el('history').hidden=!fields.hidden
    const versions=v.people.find(p=>p.name===select.value)?.versions??[]
    const prior=seat?.name===select.value?seat.version:undefined
    el('history').querySelector('select')!.innerHTML=opt('','准备场次时的当前状态')+
      (prior&&!versions.some(x=>x.id===prior)?opt(prior,'原版本不可用 · '+prior.slice(-8),true):'')+versions.map(x=>
      opt(x.id,time(x.at)+' · '+(x.action?'行动结束':'入场保存')+' · '+x.id.slice(-8),seat?.version===x.id)).join('')
  }
  select.onchange=update
  update()
}

export function description(s:Script,fixed=false){
  return `<div class="caption">${icon('settings')}剧场设置</div>
    <dl><dt>交流方式</dt><dd>${s.dialogue==='native'?'双灵对话 · 原生交流':s.dialogue?'双灵对话 · 工具发言':'自由行动'}</dd><dt>${fixed?'全员固定模型':'默认模型'}</dt><dd>${esc(modelName(s.model))}</dd><dt>推进方式</dt><dd>${s.dialogue?'手动下一步':s.seconds+' 秒'}</dd>
    ${s.dialogue?'':s.phases?.map(p=>`<dt>第 ${p.from} 时点起</dt><dd>${p.seconds} 秒</dd>`).join('')??''}
    <dt>额外重试</dt><dd>${s.retries} 次</dd>
    ${s.dialogue?'':`<dt>空闲时</dt><dd>${s.skipIdle?'跳到下一事件':'正常等待'}</dd>`}
    <dt>指定落幕</dt><dd>${s.endTick?'时点 '+s.endTick:'未设置'}</dd></dl>
    ${s.scene?fold(s.dialogue==='native'?'共同背景':'场景原文',prose(s.scene)):''}${s.system?fold('系统上下文',prose(s.system)):''}`
}

export function prepare(s:Production,seats:Seat[]){
  return heading('准备场次',s.title,s.dialogue?'选择两位灵，按列表顺序轮流对话。准备场次不会发起推理。':'可以从同一个灵的不同历史时刻入场。准备场次只保存分支，不会发起推理。',
    btn('prepare','准备场次','primary','open','',(s.dialogue?seats.length===2:seats.length)?'':'disabled'))+`
    <div class="split">
      <section class="column">
        <div class="line"><div class="caption">${icon('nodes')}入场分支 · ${seats.length}</div>${s.dialogue&&seats.length===2?'':btn('seat','添加灵','pale','add')}</div>
        ${seats.map((seat,i)=>`<div class="seat">
          <span class="number">${String(i+1).padStart(2,'0')}</span><div class="grow">
            <b>${esc(seat.name)}</b> <span class="hint">${seat.fields?'默认灵衍化':seat.version?'历史版本 · '+esc(seat.version.slice(-8)):'当前状态'}</span>
            <div class="hint">${seat.model?esc(modelName(seat.model)):'沿用剧场模型'}${seat.entry?'　含入场补充文字':''}</div>
          </div>
          ${btn('seat','编辑','quiet',undefined,String(i))}${round('remove-seat','移除 '+esc(seat.name),'close',String(i))}
        </div>`).join('')||`<div class="empty">${icon('lotus',32)}<h3>选择第一个分支</h3><p>从已有灵的当前状态、历史版本或默认灵开始。</p>${btn('seat','添加灵','primary','add')}</div>`}
      </section>
      <section class="column"><div id="stageTarget"></div>${description(s)}${btn('copy','另存剧场','plain','settings',s.id)}
      </section>
    </div>`
}
