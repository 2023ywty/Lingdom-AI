import {el,esc,modal} from './ui'
import type {State} from '../server/store.ts'

const shortcuts=[
  ['overview','总览','工作台'],['resources','资源用量','Token'],['experiment','实验对比','试跑 差异'],['system','系统','模型目录'],['filesHome','项目文件','目录 补丁'],['environment','执行环境','变量'],['origin','原点','诞生'],['launch','启蒙','试跑 模型 工具配置'],
  ['records','记录','思维 历史 回执'],['mail','信件','寄信 收信'],['inbox','交互','提问 通知'],
  ['web_search','网络搜索','搜索'],['http_request','网络通信','HTTP'],['terminal','终端','命令 进程'],
  ['people','切换灵','默认'],['create','新建灵','创建']
]
export function commands(state:State,name:string,run:(op:string,id:string)=>void){
  const actions=shortcuts.filter(([op])=>!state.manual.includes(name)||!['launch','records','experiment','filesHome'].includes(op))
    .map(([op,title,info])=>({op,title,info,id:''}))
  const rows=[...actions,...state.people.map(x=>({op:'select',id:x.name,title:x.name,info:x.domain||'切换灵'})),
    ...state.records.filter(r=>r.name===name).map(r=>({op:'detail',id:r.id,
      title:r.final?.slice(0,90)||r.error||r.id,info:[r.model,r.effort,new Date(r.started).toLocaleString('zh-CN')].join(' · ')}))]
  modal('快速前往',`<div id="commands">
    <input aria-label="快速前往" placeholder="输入页面、灵的名字或当前灵的记录" autocomplete="off">
    <div id="matches"></div>
    <small>↑ ↓ 选择　　 Enter 前往　　 Esc 关闭</small></div>`)
  const input=el('commands').querySelector('input')!,list=el('matches')
  let index=0,hits=rows
  function choose(i:number){
    const hit=hits[i]
    if(!hit)return
    el<HTMLDialogElement>('popup').close()
    run(hit.op,hit.id)
  }
  function point(next:number){
    if(!hits.length)return
    list.children[index]?.removeAttribute('aria-current')
    index=(next+hits.length)%hits.length
    list.children[index].setAttribute('aria-current','true')
    list.children[index].scrollIntoView({block:'nearest'})
  }
  function draw(){
    const query=input.value.trim().toLowerCase()
    hits=rows.filter(r=>[r.title,r.info,r.id].join(' ').toLowerCase().includes(query)).slice(0,50)
    list.innerHTML=hits.map((r,i)=>`<button type="button" data-hit="${i}"><span>${esc(r.title)}</span><small>${esc(r.info)}</small></button>`).join('')||'<p>没有匹配项</p>'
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
