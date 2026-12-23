import type {Desk,Field,Spec} from './types.ts'

const main='lingyu.flow.sample.1'
const suffix=/^\d{13}-[0-9a-f]{8}$/
const key=(id:string)=>id?main+'.'+id:main

function validSpec(s:Spec){
  const field=(f:Field)=>typeof f==='string'||f&&[f.from,f.path,f.label].every(v=>typeof v==='string')
  return s&&field(s.model)&&field(s.effort)&&typeof s.schema==='string'&&
    Array.isArray(s.parts)&&s.parts.every(p=>typeof p?.role==='string'&&field(p.value))
}

function read(raw:string):Desk{
  const d:Desk=JSON.parse(raw)
  if(Number.isInteger(d?.current)&&Array.isArray(d.graphs)&&d.graphs[d.current]&&
    d.graphs.every(g=>Array.isArray(g.nodes)&&Array.isArray(g.edges)&&
      g.nodes.every(n=>validSpec(n.spec)&&typeof n.sample==='string'&&Number.isFinite(n.x)&&Number.isFinite(n.y))&&
      g.edges.every(e=>Array.isArray(e)&&e.length===2))&&
    Array.isArray(d.library)&&d.library.every(t=>validSpec(t.spec)))return d
  throw Error('草稿格式不完整')
}

// All graphs and their shared library form a single version. Never merge partial desks.
export function drafts(initial:Desk,menu:HTMLSelectElement,status:HTMLElement){
  const url=new URL(location.href)
  let id=url.searchParams.get('draft')||''
  if(!suffix.test(id))id=''
  let base:string|null|undefined,data=initial
  function report(message:string,warn=false){
    status.textContent=message
    status.classList.toggle('warning',warn)
  }
  function choices(){
    const ids=Object.keys(localStorage).filter(k=>k.startsWith(main+'.'))
      .map(k=>k.slice(main.length+1)).filter(v=>suffix.test(v)).sort().reverse()
    menu.hidden=!ids.length
    menu.replaceChildren(new Option('主草稿',''),...ids.map(v=>new Option('副本 · '+new Date(+v.slice(0,13)).toLocaleString(),v)))
    menu.value=id
  }
  menu.onchange=()=>{
    if(menu.value)url.searchParams.set('draft',menu.value)
    else url.searchParams.delete('draft')
    location.assign(url.href)
  }
  try{
    choices()
    const raw=localStorage.getItem(key(id))
    if(raw!==null)data=read(raw)
    else if(id)throw Error('未找到副本')
    base=raw
    if(raw!==null)report(id?'已打开浏览器副本':'已保存在当前浏览器')
  }catch{report('草稿读取失败，已打开示例。编辑时将另存副本。',true)}

  window.addEventListener('storage',event=>{
    if(event.key&&!event.key.startsWith(main))return
    choices()
    if(base!==localStorage.getItem(key(id)))report('另一页已更新，刷新查看。继续编辑将另存副本。',true)
  })
  function save(d:Desk,selectionOnly=false){
    const raw=JSON.stringify(d)
    const write=()=>{
      const conflict=base!==localStorage.getItem(key(id))
      if(conflict&&selectionOnly)return
      const next=conflict?Date.now()+'-'+crypto.randomUUID().slice(0,8):id
      localStorage.setItem(key(next),raw)
      base=raw
      if(conflict){
        id=next
        url.searchParams.set('draft',id)
        history.replaceState(history.state,'',url)
        choices()
      }
      report(id?'本页已另存为副本，原稿未覆盖':'已保存在当前浏览器',!!id)
    }
    const failed=()=>report('草稿保存失败，请勿刷新',true)
    try{
      if(navigator.locks)void navigator.locks.request(main,write).catch(failed)
      else write()
    }catch{failed()}
  }
  if(base===null)save(data,true)
  return {data,save}
}
