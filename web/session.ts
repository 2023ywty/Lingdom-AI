import type {State} from '../server/store.ts'
import {pair} from './client'
import {btn,el,help,item,modal,notify,problem,sep} from './ui'

export const selection='lingyu.core.spirit'
export function selected(state:State,requested=localStorage.getItem(selection)){
  return requested&&(requested==='默认'||state.people.some(x=>x.name===requested))?requested:state.people[0]?.name??'默认'
}
export function people(state:State,current:string,create=false){
  modal('选择灵','<div class="list">'+state.people.map(x=>
    item('select',x.name===current?'tick':'lotus',x.name,state.manual.includes(x.name)?'亲自收发信件':x.domain||'域未填写',x.name)).join('')+
    item('select','box','默认','初始模板 · 仅供查看与试跑','默认')+'</div>'+(create?sep+btn('create','新建灵','primary full','add'):''))
}
export function pairing(e:unknown){
  modal('连接本机灵域',help(problem(e))+'<label>本机配对码<input name="key" autocomplete="off" required></label>','连接',async data=>{
    await pair(String(data.get('key')))
    location.reload()
  })
}
export function actions(run:(op:string,id:string)=>Promise<unknown>){
  document.addEventListener('click',e=>{
    const button=(e.target as Element).closest<HTMLButtonElement>('button[data-do]')
    if(!button||button.disabled)return
    const op=button.dataset.do!
    if(op==='close'){el<HTMLDialogElement>('popup').close();return}
    button.disabled=true
    run(op,button.dataset.id??'').catch(e=>notify(problem(e))).finally(()=>{button.disabled=false})
  })
}
