import type {Setting,ToolBook,ToolSetup} from '../../server/design-tools.ts'
import type {HostTool,State} from '../../server/store.ts'
import type {Summary} from '../../server/theater/contract.ts'
import {groups,native} from '../../engine/abilities.json'
import {request} from '../client'
import {launchAccess} from '../access'
import {toolTitle} from '../mind'
import {el,esc,help,json,modal,opt,time} from '../ui'
import type {Frame,Step} from './plan'
import {num} from './paths'

const settings:Record<Setting,string>={
  template:'默认模板 · 独立试跑',spirit:'灵 · 启蒙或试跑',wake:'灵 · 刻度唤醒',receive:'灵 · 自动收信',
  native:'双灵 · 原生对话',speak:'双灵 · 发言工具',stage:'通用场次',office:'第一场 · 办公室',show:'取自已有场次'
}
const editable=(s:Setting)=>s==='template'||s==='spirit'
const fileKeys=['files','view_image','write_file','apply_patch']
const paired:Record<string,string>={view_image:'files',apply_patch:'write_file'}
const label=(k:string,b:ToolBook)=>b.sandbox&&k==='terminal'?'沙箱终端':toolTitle(k)
const available=(f:Frame)=>f.tools.map(t=>t.split('.')[1])
const later=(f:Frame)=>Object.keys(f.book.access).filter(k=>f.book.access[k]==='deferred'&&!available(f).includes(k))
const disabled=(f:Frame)=>Object.keys(f.book.access).filter(k=>f.book.access[k]==='off')
const mark=(k:string,t:string)=>'<button data-act="'+k+'">'+t+'</button>'

export function loadPicker(f:Frame,s:Step,save:(keys:string[])=>void){
  let previous:string[]=[]
  if(s.call==='ability.load')try{const keys=JSON.parse(s.args).能力;if(Array.isArray(keys))previous=keys}catch{}
  const list=later(f)
  modal('模拟加载能力',help('本步填入 ability.load，下一次思考才会带入勾选的声明。')+
    '<div id="load-pick">'+list.map(k=>'<label><input type="checkbox" name="load" value="'+k+'" '+(previous.includes(k)?'checked':'')+'>'+
      label(k,f.book)+'<code>'+k+'</code></label>').join('')+'</div>'+
    (s.call&&s.call!=='ability.load'?help('将替换本步已有的模拟工具调用。'):''),
    '填入本步',async data=>{
      const selected=data.getAll('load').map(String)
      if(!selected.length)throw Error('请选择能力。')
      save(selected)
    })
}

export function toolPanel(f:Frame,i:number,custom:boolean){
  const {book:b,setup,tools}=f,setting=setup.setting??'template'
  const active=available(f),waiting=later(f),off=disabled(f)
  const fixed=f.origin!==i,canEdit=!fixed&&editable(setting)
  const line=(k:string)=>{
    const mode=b.access[k],pair=paired[k],onFile=fileKeys.includes(k)
    const def=b.members[k]?.tools[0]?.tools[0]??b.initial.tools.flatMap(g=>g.tools).find(t=>t.name===k)
    const status=active.includes(k)?'可调用':mode==='deferred'?'按需':'未启用'
    let state=mode==='initial'?'起始':active.includes(k)?'已加载':status
    if(k==='view_image'&&!b.vision)state='模型不支持'
    else if(onFile&&!b.workspace)state='未接目录'
    else if(k==='send_letter'&&setting==='template')state='模板不可寄信'
    else if(k==='stage_action'&&mode==='off')state='仅场内'
    else if(k==='speak'&&mode==='off')state='仅发言模式'
    else if(pair)state+=' · 随'+(k==='view_image'?'读取':'写入')
    const future=onFile&&!b.workspace
    const selected=future?(setup.modes?.[k as HostTool]??'initial'):mode
    const control=canEdit&&!pair&&nativeKeys.has(k)&&!['select_context','stage_action','speak'].includes(k)&&
      !(k==='send_letter'&&setting==='template')&&(!future||!!b.attach)
    const text='<b>'+label(k,b)+'</b><code>'+esc(k)+'</code>'
    return '<div class="ability-row" data-access="'+mode+'" data-name="'+k+'">'+
      (def?'<details id="def-'+k+'"><summary>'+text+'</summary><p>'+esc(def.description)+'</p>'+json(def.parameters)+'</details>':'<div>'+text+'</div>')+
      (control?'<select data-field="access:'+k+'" aria-label="'+label(k,b)+'加载方式">'+
        opt('initial',future?'接入后加载':'起始',selected==='initial')+opt('deferred',future?'接入后按需':'按需',selected==='deferred')+opt('off','关闭',selected==='off')+'</select>':
        '<small>'+state+'</small>')+'</div>'
  }
  const byGroup=new Map<string,string[]>()
  for(const group of b.initial.tools)byGroup.set(group.name,group.tools.map(d=>d.name))
  for(const [ns,keys] of Object.entries(native)){
    const ordered=byGroup.get(ns)??[]
    byGroup.set(ns,[...ordered,...keys.filter(k=>Object.hasOwn(b.access,k)&&!ordered.includes(k))])
  }
  const sections=[...byGroup].map(([ns,keys])=>{
    const caption=groups[ns as keyof typeof groups].split(' · ')[0]
    return '<details id="ns-'+ns+'" class="ns"><summary>'+caption+'　<code>'+ns+'</code><small>'+
      keys.filter(k=>active.includes(k)).length+' / '+keys.length+' 可调用</small></summary>'+keys.map(line).join('')+'</details>'
  }).join('')
  return '<details id="abilities"><summary>工具声明 <small>可调用 '+tools.length+'　按需 '+waiting.length+'　未启用 '+off.length+'</small></summary>'+
    '<div class="tool-setup"><span>'+settings[setting]+'</span>'+
    (fixed?mark('source:'+f.origin,'来自第 '+num(f.origin)+' 步'):mark('setup','更改条件'))+'</div>'+
    '<p>'+esc(b.model)+' · '+(b.sandbox?'Linux 共享沙箱':b.workspace?'本机 · 已接目录':'本机 · 未接目录')+
      (b.vision?' · 支持看图':' · 仅文字')+'</p>'+
    '<div class="tool-links">'+(waiting.length?mark('load','模拟加载…'):'')+
    (!fixed&&custom?mark('inherit:setup',i?'恢复沿用':'恢复默认'):'')+'</div>'+
    sections+'<p>展开函数看说明和参数。起始声明和已加载声明会进入脑海。'+(fixed?'同一行动共用起始设置。':'')+'</p></details>'
}
const nativeKeys=new Set(Object.values(native).flat())

export function configureTools(state:State,shows:Pick<Summary,'id'|'title'|'created'>[],f:Frame,apply:(v:ToolSetup)=>Promise<void>){
  const prev=f.setup,setting=prev.setting??'template'
  modal('工具适用条件',
    '<label>按哪种行动生成声明<select name="setting">'+Object.entries(settings).map(([k,v])=>opt(k,v,k===setting)).join('')+'</select></label>'+
    '<label id="tool-show">场次<select name="show">'+shows.map(s=>opt(s.id,s.title+' · '+time(s.created),s.id===prev.show)).join('')+'</select></label>'+
    '<label id="tool-roster"><span></span><input name="names" list="tool-actors" placeholder="填写灵名，多个用顿号分开" value="'+esc(prev.names?.join('、'))+'">'+
    '<datalist id="tool-actors">'+state.people.filter(p=>!state.manual.includes(p.name)).map(p=>opt(p.name,p.name)).join('')+'</datalist></label>'+
    '<label id="tool-model">模型<select name="model">'+state.capabilities.map(m=>opt(m.model,m.model,m.model===f.book.model)).join('')+'</select></label>'+
    '<label id="tool-workspace">工作环境<select name="workspace"></select></label>'+
    '<p id="tool-hint" class="help"></p>'+help('只推演工具声明。原点、自我和系统文字仍由你编辑，不会创建灵、挂载目录或开场。'),
    '应用到本步',async data=>{
      const target=data.get('setting') as Setting
      const cfg:ToolSetup={setting:target}
      if(!el('tool-model').hidden)cfg.model=String(data.get('model'))
      if(!el('tool-workspace').hidden)cfg.workspace=data.get('workspace')==='yes'
      if(target==='show'){
        if(!data.get('show'))throw Error('还没有可供读取的场次。')
        cfg.show=String(data.get('show'))
      }
      if(!el('tool-roster').hidden)cfg.names=String(data.get('names')).split(/[、,，]/).map(n=>n.trim()).filter(Boolean)
      if(editable(target)&&editable(setting)&&prev.modes){
        cfg.modes=launchAccess(prev.modes,!!cfg.workspace)
        if(target==='template')delete cfg.modes.send_letter
      }
      await apply(cfg)
    })
  const select=document.querySelector<HTMLSelectElement>('#popup [name=setting]')!
  const update=()=>{
    const k=select.value as Setting,local=editable(k),cast=k==='stage',named=['wake','receive','spirit'].includes(k)
    el('tool-show').hidden=k!=='show'
    el('tool-model').hidden=k==='wake'||k==='receive'
    el('tool-roster').hidden=!cast&&!named
    el('tool-roster').querySelector('span')!.textContent=cast?'按入场顺序填写灵名':'本灵与拟加入的灵 · 第一位为本灵'
    el('tool-workspace').hidden=!local&&!['stage','native','speak'].includes(k)
    el('tool-workspace').querySelector('select')!.innerHTML=opt('no',local?'本机 · 未接目录':'本机',!prev.workspace)+opt('yes',local?'本机 · 已接目录':'Linux 共享沙箱',!!prev.workspace)
    el('tool-hint').textContent=named?'主库已有的灵自动列入收件人。新名字只用于本次推演。':cast?'新场次按启蒙思维分配地址。':k==='show'?'按当前场次的通信方式、可投递地址和沙箱状态生成声明。':''
  }
  select.onchange=update
  update()
}

export function toolSource(){
  const books=new Map<string,ToolBook>()
  const key=(v:ToolSetup)=>JSON.stringify(v)
  return {
    resolve:(v:ToolSetup)=>books.get(key(v))!,
    async prepare(v:ToolSetup,refresh=false){
      const k=key(v)
      if(refresh||!books.has(k))books.set(k,await request<ToolBook>('design-tools?'+new URLSearchParams({setup:k})))
    }
  }
}
