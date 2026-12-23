import '../style.css'
import './design.css'
import './toolbox.css'
import {paths,num} from './paths'
import {divider} from './divider'
import {enter,spirit,request,part} from '../client'
import {launchAccess} from '../access'
import {actions,pairing} from '../session'
import {el,esc,opt,modal,notify,problem} from '../ui'
import {icon,type Icon} from '../marks'
import {assemble,begin,modes,removeStep,step,type Mode,type Plan} from './plan'
import {configureTools,loadPicker,toolPanel,toolSource} from './toolbox'
import type {ToolSetup} from '../../server/design-tools.ts'
import type {HostTool,State,ToolMode} from '../../server/store.ts'
import type {Summary} from '../../server/theater/contract.ts'
import {count,payload,preview,tabs,type View} from './preview'
const books=toolSource()
let state:State,shows:Pick<Summary,'id'|'title'|'created'>[]

const key='lingyu.agent.design.v1'
const root=el('agent')
root.id='studio'
document.title='设计工作台 · 灵域'
root.innerHTML=`
<header><a href="/" class="brand"><img src="${new URL('../sigil.svg',import.meta.url).href}" alt="">灵域</a><h1>设计工作台</h1>
<input aria-label="方案名称" id="title"><a href="/agent?mode=flow" style="color:var(--mint);flex:none">流程图样板 ↗</a><span class="fill"></span>
<button data-jump title="快速前往 /">前往　/</button><a href="/structure" target="_blank" rel="noopener">灵的结构</a><a href="/agent">Agent 实录</a>
<button data-act="undo">撤销</button><button data-act="redo">重做</button>
<button data-act="reset">新建</button><button data-act="import">导入</button><button class="accent" data-act="export">导出方案</button>
<input type="file" accept=".json" id="openFile" hidden></header>
<div class="panes">
<aside><div class="bar"><h2>运转流程</h2><small id="steps"></small></div>
<div id="nodes"></div>
<div id="create"><small>从所选步骤出发</small>
<button data-act="next">${icon('open',16)}继续行动<span>同一思维</span></button>
<button data-act="wake">${icon('cycle',16)}再次唤醒<span>新行动</span></button>
<button data-act="branch">${icon('nodes',16)}分支思维<span>继承现场</span></button></div></aside>
<section><div class="bar"><h2 id="current">上下文拼装</h2><button data-act="remove" id="remove">移除这步</button></div>
<div id="edit"></div></section>
<div class="divider" role="separator" aria-orientation="vertical" aria-label="调整编辑与预览宽度" tabindex="0"></div>
<section><div class="bar"><h2>脑海预览</h2><nav id="views"></nav><button data-act="copy" title="复制拼装 JSON">复制</button></div>
<div id="read"></div></section>
</div>
<footer><span id="saved"></span><span>设计推演 · 不改本体，不运行模型或工具</span><span class="fill"></span><span id="count"></span></footer>`
const edit=el('edit'),read=el('read'),title=el<HTMLInputElement>('title')
const file=el<HTMLInputElement>('openFile')
const button=(action:string,label:string,g?:Icon,disabled=false)=>'<button data-act="'+action+'" '+(disabled?'disabled':'')+'>'+(g?icon(g,15):'')+label+'</button>'
const field=(k:string,label:string,text:string,placeholder='',rows=2)=>'<textarea data-field="'+k+'" aria-label="'+esc(label)+'" rows="'+rows+'" spellcheck="false" placeholder="'+esc(placeholder)+'">'+esc(text)+'</textarea>'
const line=(k:string,label:string,value:string,placeholder='')=>'<input data-field="'+k+'" aria-label="'+label+'" value="'+esc(value)+'" placeholder="'+esc(placeholder)+'">'
divider(root,root.querySelector('.divider')!,edit.parentElement!,read.parentElement!,'lingyu.design.split')
const hints={first:'启蒙首个请求载入原点和自我。',next:'按当前思绪重读正文，保留前面的消息与模拟返回。',wake:'沿用心中和自我，重新拼装，不带上次对话。',branch:'从来源步骤的输入和返回分出一段新思维。'}
let plan:Plan,seed:Plan,frames:ReturnType<typeof assemble>,index=0,view:View='read'
let sources:Record<string,string>,systems:Record<string,string>
const undo:string[]=[],redo:string[]=[]
let last:EventTarget|null=null
const current=()=>plan.steps[index]
const snapshot=()=>JSON.stringify({plan,index})
async function restore(raw:string){
  const data=JSON.parse(raw),p:Plan=data.plan
  if(typeof p?.title!=='string'||typeof p.origin!=='string'||!Array.isArray(p.steps)||!p.steps.length||
    !p.steps.every((s,i)=>s&&Number.isInteger(s.parent)&&(i?s.parent>=0&&s.parent<i&&['wake','branch','next'].includes(s.mode):s.parent===-1&&s.mode==='first')&&
      [s.name,s.when,s.answer,s.call,s.args,s.result].every(x=>typeof x==='string')&&
      [s.system,s.self].every(x=>x===undefined||typeof x==='string')&&
      (!s.call||/^[a-z_]+\.[a-z_]+$/.test(s.call))&&
      (s.attach===undefined||typeof s.attach==='boolean')&&
      (s.inheritStage===undefined||typeof s.inheritStage==='boolean')&&
      (s.setup===undefined||s.setup&&typeof s.setup==='object'&&!Array.isArray(s.setup))&&
      (s.rows===undefined||Array.isArray(s.rows)&&s.rows.every(r=>[r.path,r.text,r.slot].every(x=>typeof x==='string')))&&
      Array.isArray(s.events)&&s.events.every(e=>['user','developer'].includes(e.role)&&typeof e.text==='string')))throw Error('无法读取这份方案。')
  for(const s of p.steps)if(s.setup)await books.prepare(s.setup)
  if(p.steps.some(s=>'tools' in s)){
    localStorage.setItem(key+'.legacy',raw)
    for(const s of p.steps)Reflect.deleteProperty(s,'tools')
    notify('已保留旧版草稿副本。旧样本中的工具勾选已按当前 Core 重新生成。')
  }
  plan=p;index=Number.isInteger(data.index)&&p.steps[data.index]?data.index:0
}
function remember(target?:EventTarget|null){
  if(!target||target!==last){
    undo.push(snapshot());if(undo.length>60)undo.shift()
  }
  redo.length=0;last=target??null
}
function save(){
  try{localStorage.setItem(key,snapshot());el('saved').textContent='已保存到此浏览器'}
  catch{el('saved').textContent='未保存，请导出方案'}
  for(const [action,stack] of [['undo',undo],['redo',redo]] as const)root.querySelector<HTMLButtonElement>('[data-act='+action+']')!.disabled=!stack.length
}
function nodes(){
  el('steps').textContent=plan.steps.length+' 步'
  el('nodes').innerHTML=paths(plan,index)
}
function paint(){
  const f=frames[index],p=current().parent
  el('views').innerHTML=Object.entries(tabs).map(([k,v])=>'<button data-act="view:'+k+'" aria-pressed="'+(view===k)+'">'+v+'</button>').join('')
  const opened=Array.from(read.querySelectorAll('details'),d=>d.open)
  const y=read.scrollTop
  read.innerHTML=(view==='diff'&&p>=0?'<small>对照第 '+num(p)+' 步 · 只显示变化</small>':'')+
    f.warnings.map(t=>'<p class="warning">'+esc(t)+'</p>').join('')+preview(f.request,frames[p]?.request,view)
  read.querySelectorAll('details').forEach((d,i)=>d.open=opened[i]??false)
  read.scrollTop=y
  el('count').textContent=count(f.request)
}
function update(){
  frames=assemble(plan,books.resolve)
  nodes();paint();save()
}
function render(focus='',jump=false){
  last=null
  const y=jump?0:edit.scrollTop
  const visible=jump?[]:Array.from(edit.querySelectorAll('details[open]'),d=>d.id)
  if(jump){read.replaceChildren();read.scrollTop=0}
  update()
  const s=current(),f=frames[index],i=index
  title.value=plan.title
  el('current').textContent=num(i)+'　'+modes[s.mode]
  el('remove').hidden=!index
  const options=Object.entries(systems).map(([k])=>opt(k,k)).join('')
  const parent=i?'<div class="inline"><select data-field="mode" aria-label="衔接方式">'+Object.entries(modes).slice(1).map(([k,v])=>opt(k,v,k===s.mode)).join('')+
    '</select><select data-field="parent" aria-label="来源步骤">'+plan.steps.slice(0,i).map((p,j)=>opt(String(j),'来自 '+num(j)+' · '+(p.name||modes[p.mode]),s.parent===j)).join('')+'</select></div>':''
  const inherit=(k:string,on:boolean)=>!i?'':'<span data-inherit="'+k+'">'+(on?button('inherit:'+k,'恢复沿用'):'<small>沿用 '+num(s.parent)+'</small>')+'</span>'
  const group=(title:string,rest='')=>'<div class="sectionhead"><strong>'+title+'</strong>'+rest+'</div>'
  edit.innerHTML=`
  ${parent}
  <div class="inline">${line('name','步骤名称',s.name,modes[s.mode])}${line('when','触发条件',s.when,'触发条件 · 仅注记')}</div>
  <p>${s.mode==='wake'&&s.inheritStage&&f.book.access.stage_action==='initial'?'按场内母行动继承输入和返回，重新核对工具声明。':hints[s.mode]}</p>
  ${group('系统上下文',(s.mode==='next'?inherit('system',s.system!==undefined):'')+'<select aria-label="载入系统原文" data-field="preset"><option value="">载入原文…</option>'+options+'</select>')}
  ${field('system','系统上下文',f.request.base,'留空则不添加系统文字',3)}
  ${toolPanel(f,i,!!s.setup)}
  ${s.mode==='wake'&&f.book.access.stage_action==='initial'?'<label class="stage-parent"><input type="checkbox" data-field="inheritStage" '+(s.inheritStage?'checked':'')+'>以来源步骤为场内母行动的最后一次思考</label>':''}
  ${group('心中 · 思绪',inherit('rows',!!s.rows)+button('add','添加材料','add'))}
  ${!i?'<details id="origin"><summary><code>a00</code>原点.md <small>启蒙首请求 · 副本</small></summary>'+field('origin','原点',plan.origin,'',12)+'</details>':''}
  <details id="identity" ${!i||jump?'open':''}><summary><code>a01</code>自我.md <small>每次载入</small></summary>
    ${inherit('self',s.self!==undefined)}${field('self','自我',f.self,'自我正文',3)}</details>
  ${f.rows.map((r,j)=>`<div class="material"><div class="inline">${line('slot:'+j,'思绪位置',r.slot,'z99')}${line('path:'+j,'材料名',r.path,'材料名')}
  ${button('up:'+j,'↑',undefined,j===0)}${button('down:'+j,'↓',undefined,j===f.rows.length-1)}${button('drop:'+j,'移除')}</div>
  ${field('text:'+j,'材料正文',r.text,'输入这一步引用的正文',3)}</div>`).join('')}
  ${f.rows.length?'<p>按位置排序，同位按列表顺序。修改后从本步起使用独立材料副本。</p>':''}
  ${group('追加消息',button('event','添加消息','add'))}
  ${s.events.map((e,j)=>'<div class="material"><div class="inline"><select aria-label="消息角色" data-field="role:'+j+'">'+['user','developer'].map(k=>opt(k,k,e.role===k)).join('')+'</select>'+button('forget:'+j,'移除')+'</div>'+field('msg:'+j,'消息正文',e.text,'输入事件或消息原文')+'</div>').join('')}
  <details id="return" ${s.call||s.answer?'open':''}><summary>模拟这次思考 <small>供后续步骤引用</small></summary>
    ${field('answer','模拟回答',s.answer,'可留空，或手写模型返回的文字',3)}
    <select data-field="call" aria-label="模拟工具调用">${opt('','不模拟工具调用')+(!s.call||f.tools.includes(s.call)?'':opt(s.call,s.call+' · 不可用',true))+f.tools.map(t=>opt(t,t,s.call===t)).join('')}</select>
    ${s.call?field('args','模拟参数',s.args,'工具参数 JSON')+
      (s.call==='ability.load'?button('load','选择要加载的能力'):'')+
      (s.call==='workspace.environment'&&f.book.attach?'<label class="attachment"><input type="checkbox" data-field="attach" '+(s.attach?'checked':'')+'>模拟本次 change 成功接入目录</label>':'')+
      '<div id="projection">'+resultField()+'</div>':''}
    <p>模拟加载自动生成回填。其他调用的回填由你填写，工具不会执行。</p>
  </details>`
  for(const id of visible){const d=el<HTMLDetailsElement>(id);if(d)d.open=true}
  edit.scrollTop=y
  if(jump)el('nodes').querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest'})
  if(focus)edit.querySelector<HTMLElement>('[data-field="'+focus+'"]')?.focus()
}
function resultField(){
  const {outcome}=frames[index]
  return outcome.auto?'<small>推演回填</small><pre>'+esc(outcome.result)+'</pre>':field('result','模拟回填',current().result,'工具返回原文')
}
async function applyTools(setup:ToolSetup){
  const target=current()
  root.inert=true
  try{
    await books.prepare(setup,true)
    remember();target.setup=setup;render()
  }finally{root.inert=false}
}
function override(){
  const s=current()
  return s.rows??=structuredClone(frames[index].rows)
}
function input(e:Event){
  const t=e.target as HTMLInputElement
  if(t===title){remember(t);plan.title=t.value;save();return}
  const [k,j]=t.dataset.field?.split(':')??[]
  if(!k)return
  const s=current(),x=t.value
  if(k==='access'){
    const setup=frames[index].setup
    const modes=launchAccess({...setup.modes,[j as HostTool]:x as ToolMode},!!setup.workspace)
    void applyTools({...setup,modes}).catch(error=>{render();notify(problem(error))})
    return
  }
  remember(t)
  switch(k){
    case 'origin':plan.origin=x;break
    case 'name':case 'when':case 'system':case 'self':case 'answer':case 'args':case 'result':s[k]=x;break
    case 'slot':case 'path':case 'text':override()[+j][k]=x;break
    case 'msg':s.events[+j].text=x;break
    case 'role':s.events[+j].role=x as 'user'|'developer';break
    case 'call':s.call=x;s.args='{}';s.result='';delete s.attach;return render(x?'args':'')
    case 'inheritStage':case 'attach':s[k]=t.checked;return render()
    case 'mode':s.mode=x as Mode;return render()
    case 'parent':s.parent=+x;return render()
    case 'preset':if(x)s.system=systems[x];return render()
  }
  const key=['slot','path','text'].includes(k)?'rows':k
  const label=edit.querySelector<HTMLElement>('[data-inherit="'+key+'"]')
  if(label&&!label.firstElementChild?.matches('button'))label.innerHTML=button('inherit:'+key,'恢复沿用')
  update()
  if(k==='args'){
    const projection=el('projection')
    if(frames[index].outcome.auto||!projection.querySelector('textarea'))projection.innerHTML=resultField()
  }
}
function add(){
  modal('添加到心中','<label>材料来源<select name="source">'+opt('','自定义正文')+Object.keys(sources).map(k=>opt(k,k)).join('')+'</select></label>'+
    '<label>思绪位置<input name="slot" value="z99" required pattern="[a-z][0-9]{2}"></label><label>材料名<input name="path" placeholder="自定义材料"></label>'+
    '<label>正文副本<textarea name="text" rows="8"></textarea></label>','加入当前步骤',async data=>{
      remember()
      const j=override().push({slot:String(data.get('slot')),path:String(data.get('path')).trim()||'自定义材料',text:String(data.get('text'))})-1
      render('text:'+j)
    })
  const picker=document.querySelector<HTMLSelectElement>('#popup select')!
  picker.onchange=()=>{
    picker.form!.querySelector<HTMLInputElement>('[name=path]')!.value=picker.value
    picker.form!.querySelector<HTMLTextAreaElement>('textarea')!.value=picker.value==='原点.md'?plan.origin:sources[picker.value]??''
  }
}
async function click(e:MouseEvent){
  const b=(e.target as Element).closest('button')
  if(!b?.dataset.act)return
  const [a,arg]=b.dataset.act.split(':'),j=Number(arg),s=current()
  switch(a){
    case 'setup':return configureTools(state,shows,frames[index],applyTools)
    case 'load':return loadPicker(frames[index],s,keys=>{
      remember()
      s.call='ability.load';s.args=JSON.stringify({能力:keys});s.result='';delete s.attach
      render()
      el('return').scrollIntoView({block:'nearest'})
    })
    case 'locate':{
      const target=read.querySelectorAll('article')[j]
      target?.scrollIntoView({block:'start'})
      if(target&&!matchMedia('(prefers-reduced-motion: reduce)').matches)target.animate([{backgroundColor:'#25524f'},{backgroundColor:'transparent'}],650)
      return
    }
    case 'source':index=j;render('',true);el<HTMLDetailsElement>('abilities').open=true;return
    case 'pick':index=j;return render('',true)
    case 'view':view=arg as View;sessionStorage.setItem('lingyu.design.tab',view);read.replaceChildren();return paint()
    case 'add':return add()
    case 'copy':await navigator.clipboard.writeText(payload(frames[index].request));return notify('已复制设计输入')
    case 'export':{
      const link=document.createElement('a')
      link.download=(plan.title||'灵的运转')+'.json'
      link.href=URL.createObjectURL(new Blob([snapshot()],{type:'application/json'}));link.click()
      setTimeout(()=>URL.revokeObjectURL(link.href),1000);return
    }
    case 'import':file.click();return
    case 'reset':
      return modal('新建方案','<p>新方案会替换浏览器里的当前草稿。要长期保留，请先导出方案。</p>','从默认灵开始',async()=>{
        remember();plan=structuredClone(seed);index=0;view='read';render('',true)
      })
    case 'undo':case 'redo':{
      const [from,to]=a==='undo'?[undo,redo]:[redo,undo]
      if(!from.length)return
      const old=index
      to.push(snapshot());await restore(from.pop()!);return render('',index!==old)
    }
    case 'remove':
      if(plan.steps.some(p=>p.parent===index))return notify('还有步骤引用这里，先修改它们的来源。')
      remember();if(removeStep(plan,index))index=s.parent;return render('',true)
  }
  remember()
  switch(a){
    case 'next':case 'branch':case 'wake':
      index=plan.steps.push(step(a,index))-1;return render('',true)
    case 'event':return render('msg:'+(s.events.push({role:'user',text:''})-1))
    case 'forget':s.events.splice(j,1);break
    case 'drop':override().splice(j,1);break
    case 'up':case 'down':{
      const rows=override(),to=j+(a==='up'?-1:1)
      rows.splice(to,0,...rows.splice(j,1));break
    }
    case 'inherit':delete s[arg as 'self'|'system'|'rows'|'setup'];break
  }
  render()
}
async function start(){
  state=await enter()
  const [p,scenes,personal,budget]=await Promise.all([spirit('默认'),request<typeof shows>('design-tools?shows'),part('默认','意象/意象.md'),part('默认','算力.md'),books.prepare({})])
  shows=scenes
  systems=state.systems
  sources={'意象/世界意象.md':p.images,'意象/意象.md':personal,'原点.md':p.origin,'算力.md':budget,'构思/SKILL.md':state.skill}
  seed=begin(p.origin,p.self,systems.被唤醒)
  plan=structuredClone(seed)
  const prev=sessionStorage.getItem('lingyu.design.tab')
  if(prev&&Object.hasOwn(tabs,prev))view=prev as View
  const raw=localStorage.getItem(key)
  if(raw)try{await restore(raw)}catch(error){
    localStorage.setItem(key+'.backup',raw)
    try{
      const next=JSON.parse(raw)
      for(const s of next.plan.steps)delete s.setup
      await restore(JSON.stringify(next))
      notify(problem(error)+' 已备份旧草稿，工具条件恢复为默认模板。')
    }catch{notify('无法读取草稿，已保留备份并打开默认灵。')}
  }
  render()
  el('nodes').onkeydown=e=>{
    if(e.key!=='ArrowDown'&&e.key!=='ArrowUp')return
    e.preventDefault()
    index=Math.max(0,Math.min(plan.steps.length-1,index+(e.key==='ArrowUp'?-1:1)))
    render('',true)
    el('nodes').querySelector<HTMLButtonElement>('[aria-pressed=true]')?.focus()
  }
  root.oninput=input
  root.onclick=e=>void click(e).catch(err=>notify(problem(err)))
  file.onchange=async()=>{
    const f=file.files?.[0]
    if(!f)return
    try{
      const data=await f.text(),old=snapshot()
      await restore(data);undo.push(old);redo.length=0;view='read';render('',true)
    }catch(err){notify(problem(err))}finally{file.value=''}
  }
}
actions(async()=>{})
start().catch(e=>{
  if(!state)return pairing(e)
  modal('工作台未能载入', '<p>'+esc(problem(e))+'</p>','重试',async()=>location.reload())
})
