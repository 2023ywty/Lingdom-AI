import type {Model} from '../../server/store.ts'
import type {Performance} from '../../server/theater/contract.ts'
import {el,esc,opt,modal,notify} from '../ui'
import {optionList} from './prepare'

export function tools(s:Performance,models:Model[],run:(actor:string,args:Record<string,unknown>)=>Promise<string>){
  if(s.office)models=[s.script.model]
  const forms={
    speak:'<label>补充公开发言<textarea name="text" required></textarea></label><p class="hint">以刚完成行动的灵的身份追加，点下一步后交给对方。</p>',
    act:`<label>场内行动 · JSON<textarea name="text" rows="4" spellcheck="false" required placeholder='{"动作":"移动","目标":5}'></textarea></label>
      <p class="hint">例如 {"动作":"观察"}、{"动作":"开机"}、{"动作":"移动","目标":"茶水间"}。操作以所选分支的身份执行。</p>`,
    observe:s.script.dialogue==='native'?'<p class="hint">查看公开对话、当前时点与自身设置。</p>':'<p class="hint">读取这位灵的设置、可见道具与公开事件。道具的编写方法见回执里的 format。</p>',
    settings:`<div class="two">
      <label>模型生效范围<select name="scope"><option value="default">灵的默认配置</option><option value="thought">启蒙思维</option><option value="mail">收信</option><option value="next">下一次行动</option></select></label>
      <label>模型与强度<select name="model">${opt('','保持原值')+optionList(models)}</select></label>
      <label>收信继承母思维模型<select name="inherit"><option value="">保持原值</option><option value="true">继承</option><option value="false">不继承</option></select></label>
      <label>启蒙思维接受的打扰<select name="disturb"><option value="">保持原值</option><option value="wait">仅等待</option><option value="append">允许追加</option><option value="interrupt">允许打断</option></select></label>
      </div><label>额外重试次数<input name="retries" type="number" min="0" max="10" placeholder="保持原值"></label>`,
    plan:`<label>唤醒时点<input name="at" type="number" min="${s.tick+1}" value="${s.tick+1}" required></label>
      <label>事项原文<textarea name="text" required></textarea></label>`,
    prop:`<label>道具定义 · JSON<textarea name="text" rows="6" required spellcheck="false" placeholder='{"name":"钟","rules":[{"at":${s.tick+1},"text":"钟响"}]}'></textarea></label>
      <p class="hint">每条规则用 at、event 或 state 之一作为触发条件，用 set、text 或 wake 定义行为。同名道具仅创建者可重写。</p>`
  }
  const labels={speak:'发言',observe:'观察',settings:'保存参数',plan:'安排唤醒',prop:'提交道具',act:'场内行动'}
  const args=(data:FormData)=>{
    const op=String(data.get('op'))
    if(op==='speak')return {op,text:data.get('text')}
    if(op==='observe')return {op}
    if(op==='prop'||op==='plan'||op==='act')return {op,text:data.get('text'),at:op==='plan'?Number(data.get('at')):undefined}
    const optional=(name:string)=>data.get(name)||undefined
    return {op,scope:data.get('scope'),...models[Number(optional('model'))],
      inherit:optional('inherit')&&optional('inherit')==='true',disturb:optional('disturb'),retries:optional('retries')?Number(data.get('retries')):undefined}
  }
  modal('场内操作 · 第 '+s.tick+' 时点',`<div id="toolbox">
    <div class="two"><label>入场分支<select name="actor">${s.cast.map(c=>opt(c.id,s.office?c.address+' · '+c.name:c.address)).join('')}</select></label>
      <label>操作<select name="op">${Object.entries(labels).filter(([k])=>s.script.dialogue?(['observe','settings'].includes(k)||k==='speak'&&s.script.dialogue===true&&s.phase==='paused'):k!=='speak'&&(s.office||k!=='act')).map(([k,v])=>opt(k,v+' · '+k)).join('')}</select></label></div>
    <div id="tool-form"></div><details><summary>查看 stage_action 参数</summary><pre id="preview"></pre></details>
    <p class="notice" hidden>提交将改变本场。后续自动唤醒会使用订阅额度。</p>
    <div id="result" role="status"></div></div>`,labels.observe,async (data,form)=>{
      const payload=args(data)
      if(payload.op==='prop'||payload.op==='act')try{JSON.parse(String(data.get('text')))}catch{throw Error(labels[payload.op]+'需要有效的 JSON')}
      const box=el('toolbox')
      box.inert=true
      try{
        const receipt=await run(String(data.get('actor')),payload)
        if(!form.isConnected){notify('场内操作已提交');return false}
        if(payload.op==='plan')form.querySelector<HTMLTextAreaElement>('[name=text]')!.value=''
        preview()
        el('result').innerHTML='<h3>操作回执</h3><pre>'+esc(JSON.stringify(JSON.parse(receipt),null,2))+'</pre>'
        el('result').scrollIntoView({block:'start'})
      }finally{box.inert=false}
      return false
    })
  const form=el('toolbox').closest('form')!
  const drafts=new Map<string,HTMLElement>()
  const preview=()=>{el('preview').textContent=JSON.stringify(args(new FormData(form)),null,2)}
  function choose(){
    const op=form.querySelector<HTMLSelectElement>('[name=op]')!.value as keyof typeof forms
    const key=form.querySelector<HTMLSelectElement>('[name=actor]')!.value+'/'+op
    if(!drafts.has(key)){
      const inputs=document.createElement('div')
      inputs.innerHTML=forms[op]
      drafts.set(key,inputs)
    }
    el('tool-form').replaceChildren(drafts.get(key)!)
    form.querySelector('.error')!.textContent=''
    el('result').replaceChildren()
    form.querySelector<HTMLElement>('.notice')!.hidden=op==='observe'
    form.querySelector('button[type=submit]')!.textContent=labels[op]
    preview()
  }
  form.oninput=()=>{el('result').replaceChildren();preview()}
  for(const select of form.querySelectorAll<HTMLSelectElement>('[name=op],[name=actor]'))select.onchange=choose
  choose()
}
