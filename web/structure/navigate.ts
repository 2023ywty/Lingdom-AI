import {el,esc,opt,time} from '../ui'
import {icon} from '../marks'
import {base,glyph,steps,type Model} from './model'
import type {Branch,structure} from '../client'

type Shelves=Awaited<ReturnType<typeof structure>>
const phase={opening:'开幕中',running:'进行中',paused:'暂停',ready:'待开幕',ended:'已落幕'}
export const valueOf=(name:string,b?:Branch)=>b?b.show+'/'+b.actor:name
export function choices(data:Shelves,b?:Branch){
  const own=data.people.map(n=>opt(n,n==='默认'?'默认灵':n,!b&&n===data.name)).join('')
  let label=data.name==='默认'?'初始模板':'本体'
  const branchOptions=(data.branches??[]).map(s=>{
    const scene=s.title+' · '+phase[s.phase]+' · '+time(s.created)
    const options=s.cast.map(c=>{
      const selected=s.id===b?.show&&c.id===b.actor
      if(selected)label=scene+' · '+c.address
      return opt(valueOf(c.name,{show:s.id,actor:c.id}),c.name+' · '+c.address,selected)
    }).join('')
    return '<optgroup label="'+esc(scene)+'">'+options+'</optgroup>'
  }).join('')
  return {html:'<optgroup label="灵域">'+own+'</optgroup>'+branchOptions,label}
}

export function finder(open:(path:string)=>void){
  const dialog=el<HTMLDialogElement>('finder'),box=el<HTMLInputElement>('lookup'),list=el('matches')
  let items:{path:string,name:string,detail:string}[]=[]
  let current=0
  const mark=(i:number)=>{
    const rows=Array.from(list.querySelectorAll('button'))
    if(!rows.length)return
    current=(i+rows.length)%rows.length
    for(const [n,row] of rows.entries())row.classList.toggle('highlight',n===current)
    rows[current].scrollIntoView({block:'nearest'})
  }
  box.oninput=()=>{
    const q=box.value.trim().toLowerCase()
    const matches=items.filter(i=>(i.name+' '+i.detail).toLowerCase().includes(q))
    list.innerHTML=matches.slice(0,80).map(i=>'<button data-pick="'+esc(i.path)+'">'+icon(glyph(i.path),17)+'<b>'+esc(i.name)+'</b><span>'+esc(i.detail)+'</span></button>').join('')+
      (matches.length>80?'<p>共 '+matches.length+' 项，显示前 80 项，可继续输入缩小范围。</p>':!matches.length?'<p>未找到匹配的意象或文件</p>':'')
    list.scrollTop=0;mark(0)
  }
  box.onkeydown=e=>{
    if(e.isComposing)return
    if(e.key==='ArrowUp'||e.key==='ArrowDown'){e.preventDefault();mark(current+(e.key==='ArrowUp'?-1:1))}
    if(e.key==='Enter'){e.preventDefault();list.querySelector<HTMLButtonElement>('.highlight')?.click()}
  }
  list.onclick=e=>{
    const path=(e.target as Element).closest('button')?.dataset.pick
    if(path){dialog.close();open(path)}
  }
  dialog.onclick=e=>{if(e.target===dialog)dialog.close()}
  return (m:Model)=>{
    items=m.notes?[...m.items.map(i=>({name:m.label(i.path),path:i.path,detail:i.path+' · '+m.meaning(i.path)})),
      ...Object.keys(m.notes).map(name=>({name,path:'@'+name,detail:'域的结构 · 设计说明'}))]:
      [...Object.keys(m.terms).map(name=>({name,path:'@'+name,detail:m.terms[name]})),
      ...Object.keys(steps).filter(n=>!m.terms[n]&&n!==(m.stage?'收信':'临时收信')).map(name=>({name,path:'@'+name,detail:steps[name].slice(0,2).join(' · ')})),
      ...m.items.map(i=>({name:m.alias(i.path)||base(i.path),path:i.path,detail:i.path}))]
    dialog.showModal()
    box.value='';box.dispatchEvent(new Event('input'));box.focus()
  }
}
