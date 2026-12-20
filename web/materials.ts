import type {MindToolCommand} from '../server/actions.ts'
import {ops} from '../engine/abilities.json'
import {mindTool} from './client'
import {fold,prose,toolTitle} from './mind'
import {el,esc,help,json,modal,opt,problem} from './ui'
import './materials.css'

type Group={编号:string,类别:string,内容:string,固定?:boolean,位置?:string,来信数?:number}
type Catalog={编号:string,内容:string,已纳入:boolean}
type Page={总数:number,匹配数:number,起点:number,下一页?:number,材料:Group[],目录:Catalog[]}
type Ability={名称:string,简介:string,已加载:boolean,命名空间:string}
type Trace=Group&{来源:string,项数:number,本批来信?:{地址:string,来自?:string}[],工具调用?:{名称:string,回执已配对:boolean}[]}
type Mode='patch'|'replace'|'abilities'
const size=12
const button=(op:string,text:string,key='',style='plain',disabled=false)=>
  '<button type="button" class="'+style+'" data-material="'+op+'" data-key="'+esc(key)+'"'+(disabled?' disabled':'')+'>'+esc(text)+'</button>'
const options=ops.inspect_context.parameters.properties.类别.enum.map(c=>opt(c,c)).join('')
const row=(title:string,info:string,actions:string)=>'<div class="material-row"><div class="grow"><strong>'+esc(title)+'</strong><small>'+esc(info)+'</small></div>'+actions+'</div>'

export function openMaterials(id:string,after:number,refresh:()=>Promise<void>){
  modal('审视脑海 · 第 '+after+' 次思考后',`<fieldset id="materials">
    <div class="material-toolbar">
      <select id="materialMode" aria-label="操作方式"><option value="patch">局部调整</option><option value="replace">全量重组</option><option value="abilities">查看与加载能力</option></select>
      <select id="materialFilter" aria-label="材料类别"><option value="">全部类别</option>${options}</select>
      <span class="grow hint">仅修改暂停点 · 不启动推理</span>${button('refresh','刷新')}
    </div>
    <div class="error" role="alert"></div>
    <div class="material-grid">
      <section><div id="materialPager"></div><div class="material-scroll" id="materialList"></div></section>
      <section><div id="materialChanges"></div><div class="material-scroll" id="materialDetail" role="status"></div></section>
    </div>
  </fieldset>`)
  const panel=el<HTMLFieldSetElement>('materials'),error=panel.querySelector<HTMLElement>('.error')!
  const selector=el<HTMLSelectElement>('materialMode'),filter=el<HTMLSelectElement>('materialFilter')
  const list=el('materialList'),pager=el('materialPager'),edits=el('materialChanges'),detail=el('materialDetail')
  const picks=new Map<string,{title:string,add:boolean}>()
  let mode:Mode='patch',version='',page:Page|undefined,abilities:Ability[]=[]
  const full=()=>mode==='replace'
  function changes(){
    if(mode==='abilities'){edits.innerHTML='';return}
    const entries=[...picks]
    const count=entries.filter(([,item])=>item.add).length
    const text=full()?'依次保留 '+picks.size+' 组':'移出 '+(picks.size-count)+' 组 · 纳入 '+count+' 组'
    edits.innerHTML='<div class="material-toolbar"><strong class="grow">'+text+'</strong>'+
      button('clear','撤选','','under',!picks.size)+button('save',full()?'替换全部可选组':'应用调整','',full()?'danger':'primary',!full()&&!picks.size)+'</div>'+
      (full()?help('仅保留按点击顺序选中的可选组。未选项将移出。留空会清空可选组。'):help('调整后续请求的材料，原文件、思绪和历史记录不变。'))+
      '<div class="material-picks">'+entries.map(([key,p],i)=>row(p.title,(full()?String(i+1):p.add?'纳入':'移出')+' · '+key,button('undo','撤销',key,'under'))).join('')+'</div>'
  }
  function draw(){
    const top=list.scrollTop
    if(mode==='abilities'){
      pager.textContent='本次可用 '+abilities.length+' 项 · 已加载 '+abilities.filter(a=>a.已加载).length+' 项'
      list.innerHTML=abilities.map(a=>row(toolTitle(a.名称,a.命名空间),a.命名空间+'.'+a.名称+' · '+a.简介,
        button('examine','说明',a.名称,'under')+button('load',a.已加载?'已加载':'加载',a.名称,'plain',a.已加载))).join('')
    }else if(page){
      const {总数,起点,匹配数,下一页,材料,目录}=page
      pager.innerHTML='<span class="grow">共 '+总数+' 组 · '+(材料.length?起点+'–'+(起点+材料.length-1)+' / '+匹配数:'无匹配')+'</span>'+
        button('prev','上一页','','quiet',起点<=1)+button('next','下一页','','quiet',!下一页)
      const toggle=(key:string,add=false)=>picks.has(key)?button('undo','已选',key,'pale'):button(add?'add':'pick',full()?'保留':add?'纳入':'移出',key)
      list.innerHTML=材料.map(r=>row(r.内容,[r.类别,r.位置,r.编号,r.来信数&&r.来信数+' 封来信'].filter(Boolean).join(' · '),
        button('trace','脉络',r.编号,'under')+(r.固定?button('fixed','固定','','quiet',true):toggle(r.编号)))).join('')+
        (目录.length?'<h3>可纳入目录</h3>'+目录.map(r=>row(r.内容,r.编号,r.已纳入?button('held','已纳入','','quiet',true):toggle(r.编号,true))).join(''):'')
    }
    list.scrollTop=top
    changes()
  }
  async function run<T>(tool:MindToolCommand['tool'],args:Record<string,unknown>={}){
    const write=tool==='revise_context'||tool==='load'
    if(write&&!version)throw Error('请先刷新暂停点')
    const r=await mindTool<T>({op:'mind_tool',id,after,tool,args,version:write?version:undefined})
    if(!write&&version&&r.version!==version)throw Error('暂停点已改变，请刷新后重新选取')
    version=r.version
    return r.result
  }
  async function query(start=1){
    if(mode==='abilities')abilities=(await run<{能力:Ability[]}>('discover')).能力
    else page=await run<Page>('inspect_context',{起点:start,数量:size,...filter.value?{类别:filter.value}:{}})
    draw()
    list.scrollTop=0
  }
  async function commit(tool:'load'|'revise_context',args:Record<string,unknown>){
    const result=await run(tool,args)
    picks.clear()
    list.innerHTML=edits.innerHTML=pager.innerHTML=''
    detail.innerHTML='<h3>已保存到暂停点 · 等待手动续发</h3>'+json(result)
    detail.scrollTop=0
    await Promise.all([refresh(),query()])
  }
  async function action(op:string,key=''){
    if(op==='mode'||op==='refresh'){
      if(picks.size&&!confirm('放弃当前选取并刷新？')){selector.value=mode;return}
      mode=selector.value as Mode
      picks.clear();version='';page=undefined;abilities=[]
      filter.hidden=mode==='abilities'
      list.innerHTML=edits.innerHTML=pager.innerHTML=''
      detail.innerHTML=help(mode==='abilities'?'查看参数或加载能力。加载后从下次思考起可调用。':'点击脉络查看来源、关联来信与工具回执。固定项自动保留。')
      return query()
    }
    if(op==='filter')return query()
    if(op==='prev')return query(Math.max(1,page!.起点-size))
    if(op==='next')return query(page!.下一页)
    if(op==='trace'){
      const data=await run<{脉络:Trace[]}>('trace_back',{材料:[key]}),r=data.脉络[0]
      detail.innerHTML='<h3>追溯脉络 · '+esc(key)+'</h3>'+row(r.内容,'来源 · '+r.来源+' · '+r.项数+' 项','')+
        (r.本批来信??[]).map(l=>row('来信'+(l.来自?' · '+l.来自:''),l.地址,'')).join('')+
        (r.工具调用??[]).map(c=>row(c.名称,c.回执已配对?'回执已配对':'未找到配对回执','')).join('')+fold('脉络原文',json(data))
      detail.scrollTop=0;return
    }
    if(op==='examine'){
      const data=await run<{能力:{说明:string,参数:unknown}[]}>('examine',{能力:[key]}),r=data.能力[0]
      detail.innerHTML='<h3>'+esc(toolTitle(key)+' · '+key)+'</h3>'+prose(r.说明)+fold('参数结构',json(r.参数))
      detail.scrollTop=0;return
    }
    if(op==='load')return commit('load',{能力:[key]})
    if(op==='save'){
      if(full()){
        if(!confirm('将以所选 '+picks.size+' 组替换当前全部可选材料。未选内容将从后续输入移出，固定项不变。继续？'))return
        return commit('revise_context',{重组脑海:[...picks.keys()]})
      }
      const 移出脑海:string[]=[],纳入脑海:string[]=[]
      for(const [key,r] of picks)(r.add?纳入脑海:移出脑海).push(key)
      return commit('revise_context',{移出脑海,纳入脑海})
    }
    if(op==='clear')picks.clear()
    if(op==='undo')picks.delete(key)
    if(op==='add'||op==='pick'){
      const add=op==='add',row=(add?page!.目录:page!.材料).find(r=>r.编号===key)!
      picks.set(key,{title:row.内容,add})
    }
    draw()
  }
  async function execute(op:string,key?:string){
    if(panel.disabled)return
    panel.disabled=true;error.textContent=''
    try{await action(op,key)}
    catch(e){error.textContent=problem(e)}
    finally{panel.disabled=false}
  }
  panel.onclick=e=>{
    const b=(e.target as Element).closest<HTMLButtonElement>('button[data-material]')
    if(b)void execute(b.dataset.material!,b.dataset.key)
  }
  selector.onchange=()=>void execute('mode')
  filter.onchange=()=>void execute('filter')
  return execute('refresh')
}
