import {el,esc,modal} from './ui'
import {destinations} from './destinations'
import {runType} from './mind'
import type {State} from '../server/store.ts'

const shortcuts=[
  ['overview','总览','工作台'],['resources','资源用量','Token'],['experiment','实验对比','试跑 差异'],['system','系统','模型目录'],['filesHome','项目文件','目录 补丁'],['environment','执行环境','变量'],['origin','原点','诞生'],['launch','启蒙','试跑 模型 工具配置'],
  ['records','记录','思维 历史 回执'],['mail','信件','寄信 收信'],['inbox','交互','提问 通知'],
  ['sandbox','沙箱','共享工作区 Docker'],['web_search','网络搜索','搜索'],['http_request','网络通信','HTTP'],['terminal','本机终端','Windows 命令 进程'],
  ['people','切换灵','默认'],['create','新建灵','创建']
]
export function commands(state:State,name:string,run:(op:string,id:string)=>void){
  const actions=shortcuts.filter(([op])=>!state.manual.includes(name)||!['launch','records','experiment','filesHome'].includes(op))
    .map(([op,title,info])=>({op,title,info,id:'',kind:'调试'}))
  const links=destinations.filter(d=>d.href!=='/debug').map(d=>({
    op:'link',id:d.href,title:d.title,info:d.info,kind:'新窗口'
  }))
  const rows=[...actions,...links,...state.people.map(x=>({op:'select',id:x.name,title:x.name,info:x.domain||'切换灵',kind:'灵'})),
    ...state.records.map(r=>({op:'detail',id:r.id,kind:runType(r),
      title:r.name+' · '+(r.final?.slice(0,90)||r.error||r.id),info:[r.model,r.effort,new Date(r.started).toLocaleString('zh-CN')].join(' · ')}))]
  modal('快速前往',`<div id="commands">
    <input aria-label="快速前往" placeholder="页面、名称、行动编号或回答片段" autocomplete="off" role="combobox" aria-autocomplete="list" aria-expanded="true" aria-controls="matches">
    <div id="matches" role="listbox" aria-label="匹配结果"></div>
    <small>↑ ↓ 选择　　 Enter 前往　　 Esc 关闭</small></div>`)
  const input=el('commands').querySelector('input')!,list=el('matches')
  let index=0,hits=rows
  function choose(i:number){
    const hit=hits[i]
    if(!hit)return
    el<HTMLDialogElement>('popup').close()
    if(hit.op==='link')return window.open(hit.id,'_blank','noopener')
    run(hit.op,hit.id)
  }
  function point(next:number){
    if(!hits.length)return
    list.children[index]?.setAttribute('aria-selected','false')
    index=(next+hits.length)%hits.length
    list.children[index].setAttribute('aria-selected','true')
    input.setAttribute('aria-activedescendant',list.children[index].id)
    list.children[index].scrollIntoView({block:'nearest'})
  }
  function draw(){
    const query=input.value.trim().toLowerCase().split(/\s+/)
    hits=rows.filter(r=>{
      const index=[r.kind,r.title,r.info,r.id].join(' ').toLowerCase()
      return query.every(q=>index.includes(q))
    }).slice(0,50)
    input.removeAttribute('aria-activedescendant')
    list.innerHTML=hits.map((r,i)=>`<button type="button" id="match-${i}" role="option" aria-selected="false" tabindex="-1" data-hit="${i}"><small>${esc(r.kind)}</small><span>${esc(r.title)}</span><small>${esc(r.info)}</small></button>`).join('')||'<p>没有匹配项</p>'
    point(0)
  }
  input.oninput=draw
  input.onkeydown=e=>{
    if(e.isComposing||!['Enter','ArrowDown','ArrowUp'].includes(e.key))return
    e.preventDefault()
    if(e.key==='Enter')choose(index)
    else point(index+(e.key==='ArrowUp'?-1:1))
  }
  list.onclick=e=>{
    const b=(e.target as HTMLElement).closest('button')
    if(b)choose(Number(b.dataset.hit))
  }
  draw()
}
