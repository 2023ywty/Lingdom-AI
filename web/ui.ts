import { icon, type Icon } from './marks'
import {destinations} from './destinations'
export const el=<T extends HTMLElement=HTMLElement>(s:string)=>document.getElementById(s) as T
export const n=(x?:number)=>x==null?'—':x.toLocaleString('zh-CN',{maximumFractionDigits:2})
export const time=(x:number)=>new Date(x).toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false})
export const esc=(s:unknown)=>String(s??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;')
export const opt=(v:string,label:string,selected=false)=>'<option value="'+esc(v)+'"'+(selected?' selected':'')+'>'+esc(label)+'</option>'
export const btn=(op:string,title:string,style='plain',glyph?:Icon,id='',extra='')=>'<button type="button" class="'+style+'" data-do="'+op+'" data-id="'+esc(id)+'" '+extra+'>'+(glyph?icon(glyph,style.includes('mini')?14:17):'')+esc(title)+'</button>'
export const round=(op:string,title:string,glyph:Icon,id='')=>btn(op,'','round',glyph,id,'aria-label="'+title+'" title="'+title+'"')
export const blank=(glyph:Icon,title:string,text:string,action='')=>'<div class="empty">'+icon(glyph,30)+'<h3>'+esc(title)+'</h3><p>'+esc(text)+'</p>'+action+'</div>'
export const area=(key:string,label:string,placeholder='',max=8000,required=true,value='',rows=4)=>'<label>'+esc(label)+'<textarea rows="'+rows+'" name="'+key+'" placeholder="'+esc(placeholder)+'" maxlength="'+max+'" '+(required?'required':'')+'>'+esc(value)+'</textarea></label>'
export const help=(s:string)=>'<p class="help">'+esc(s)+'</p>'
export const json=(val:unknown)=>'<pre>'+esc(JSON.stringify(val,(k,v)=>
  k==='image_url'&&typeof v==='string'&&v.startsWith('data:image/')?('[图像数据 · '+v.length+' 字符，原文见行动文件]'):v,2))+'</pre>'
export const sep='<div class="sep"></div>'
export const item=(op:string,glyph:Icon,title:string,meta:string,id='')=>'<button type="button" class="item" data-do="'+op+'" data-id="'+esc(id)+'">'+icon(glyph,19)+'<div><strong>'+esc(title)+'</strong><small>'+esc(meta)+'</small></div>'+icon('chevron',16)+'</button>'
export const problem=(e:unknown)=>e instanceof Error?e.message:String(e)
const popup=el<HTMLDialogElement>('popup')
function jump(){
  if(document.querySelector('dialog[open]'))return
  modal('快速前往','<div id="jump"><input type="search" autocomplete="off" aria-label="查找页面" placeholder="查找页面或功能"><section></section><small>↑ ↓ 选择　　　 Enter 在新标签页打开　　　 Esc 关闭</small></div>')
  const panel=el('jump'),box=panel.querySelector('input')!,list=panel.querySelector('section')!
  let index=0
  function point(i:number){
    const items=list.querySelectorAll('a')
    if(!items.length)return
    items[index]?.removeAttribute('aria-current')
    index=(i+items.length)%items.length
    items[index].setAttribute('aria-current','true')
    items[index].scrollIntoView({block:'nearest'})
  }
  function draw(){
    const q=box.value.trim().toLowerCase()
    list.innerHTML=destinations.filter(x=>(x.title+x.info+x.href).toLowerCase().includes(q)).map(({title,info,href})=>
      '<a href="'+href+'" target="_blank" rel="noopener"><b>'+title+'</b><span>'+info+'</span>'+icon('open',16)+'</a>').join('')||'<p>没有匹配的入口</p>'
    point(0)
  }
  box.oninput=draw
  list.onclick=e=>{if((e.target as Element).closest('a'))popup.close()}
  box.onkeydown=e=>{
    if(e.isComposing||!['Enter','ArrowDown','ArrowUp'].includes(e.key))return
    e.preventDefault()
    if(e.key==='Enter')list.querySelector<HTMLAnchorElement>('[aria-current]')?.click()
    else point(index+(e.key==='ArrowUp'?-1:1))
  }
  draw()
}
document.addEventListener('click',e=>{if((e.target as Element).closest('[data-jump]'))jump()})
document.addEventListener('keydown',e=>{
  if(e.defaultPrevented||e.altKey||e.isComposing||!document.querySelector('[data-jump]')||document.querySelector('dialog[open]'))return
  if((e.ctrlKey||e.metaKey)?e.key.toLowerCase()!=='k'||el('atlas'):e.key!=='/'||(e.target as Element).closest('input,textarea,select,[contenteditable]'))return
  e.preventDefault();jump()
})
popup.addEventListener('close',()=>{if(!popup.open)popup.replaceChildren()})
let timer:number|undefined
export function notify(text:string){
  clearTimeout(timer);el('notice').textContent=text
  el('notice').classList.add('show')
  timer=window.setTimeout(()=>el('notice').classList.remove('show'),2900)
}
export function modal(title:string,body:string,label='',save?:(data:FormData,form:HTMLFormElement)=>Promise<void|boolean>,danger=false){
  if(popup.open)popup.close()
  popup.innerHTML='<form><div class="popup-head"><h2 id="popup-title">'+esc(title)+'</h2>'+round('close','关闭','close')+'</div><div class="popup-body">'+body+'</div>'+
    (save?'<div class="formbar"><div class="error" role="alert"></div>'+btn('close','取消','quiet')+'<button type="submit" class="'+(danger?'danger':'primary')+'">'+esc(label)+'</button></div>':'')+'</form>'
  const form=popup.querySelector('form')!
  form.onsubmit=async e=>{
    e.preventDefault()
    if(!save)return
    const button=form.querySelector<HTMLButtonElement>('button[type="submit"]')!
    const msg=form.querySelector<HTMLElement>('.error')!
    if(button.disabled)return
    button.disabled=true;msg.textContent=''
    try{
      const close=await save(new FormData(form),form)
      if(close!==false&&form.isConnected)popup.close()
    }catch(e){
      if(form.isConnected)msg.textContent=problem(e)
      else notify(problem(e))
    }finally{button.disabled=false}
  }
  popup.showModal()
  ;(form.querySelector('input:not([type="checkbox"]),textarea') as HTMLElement|null)?.focus()
}
