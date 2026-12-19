import type {HttpArgs,Receipt} from '../server/http.ts'
import {communicate,httpHistory,httpRecord} from './client'
import {el,esc,help,json,modal,n,opt,problem,time} from './ui'

export function httpView(r:Receipt){
  const status=r.status?'HTTP '+r.status+' '+(r.statusText??''):'未收到状态码'
  const timing=r.ended?n(r.ended-r.started)+' 毫秒':'未见结束记录'
  return `<div class="http-reply"><strong>${esc(status)}</strong>
    ${help([timing,n(r.bytes)+' 字节',r.encoding==='base64'?'Base64':'UTF-8',r.sent?'已写出':'未见写出记录'].join(' · '))}
    ${r.error?'<p class="error">'+esc(r.error)+'</p>':''}
    <details><summary>响应头 · ${r.headers?.length??0}</summary>${json(r.headers??[])}</details>
    <pre>${esc(r.body||'（空正文）')}</pre>
    <details><summary>本段完整回执</summary>${json(r)}</details></div>`
}
function headers(raw:string){
  return raw.split(/\r?\n/).filter(line=>line.trim()).map(line=>{
    const i=line.indexOf(':')
    if(i<=0)throw Error('每行填写一项请求头，如 Content-Type: application/json')
    return {name:line.slice(0,i).trim(),value:line.slice(i+1).trim()}
  })
}

export async function openHttp(key=''){
  const methods=['GET','POST','PUT','PATCH','DELETE','HEAD','OPTIONS']
  modal('网络通信',`<div id="httpPanel"><div>
    <div class="line"><label>方法<input name="method" list="methods" value="GET" required></label>
    <datalist id="methods">${methods.map(m=>opt(m,m)).join('')}</datalist>
    <label>地址<input name="url" type="url" placeholder="https://" required></label></div>
    <label>请求头<textarea name="headers" rows="3" placeholder="Content-Type: application/json"></textarea></label>
    <label>请求正文<textarea name="body" rows="5" spellcheck="false"></textarea></label>
    <details><summary>编码、时限与分段</summary><div class="http-options">
      <label>请求正文编码<select name="bodyEncoding">${opt('utf8','UTF-8')+opt('base64','Base64')}</select></label>
      <label>响应显示<select id="codec">${opt('auto','自动')+opt('utf8','UTF-8')+opt('base64','Base64')}</select></label>
      <label>超时毫秒<input name="timeoutMs" type="number" min="1" max="90000" value="45000" required></label>
      <label>每段字节数<input id="lengthHttp" type="number" min="4" max="262144" value="16384" required></label></div>
    </details>
    ${help('本机直接发送，不自动跳转。请求和响应含凭据明文保存。关闭面板会取消等待，已发送的操作仍可能生效。')}
    </div><div><select id="httpHistory" aria-label="通信历史"></select>
    <div id="httpResult">${help('选择记录可查看原请求与已保存的响应，读取记录不会再次联网。')}</div>
    </div></div>`,'发送请求',async data=>{
    const get=(k:string)=>String(data.get(k))
    await show({url:get('url'),method:get('method'),headers:headers(get('headers')),body:get('body')||undefined,
      bodyEncoding:get('bodyEncoding') as 'utf8'|'base64',timeoutMs:Number(get('timeoutMs'))})
    return false
  })
  const history=el<HTMLSelectElement>('httpHistory'),result=el('httpResult')
  const codec=el<HTMLSelectElement>('codec'),length=el<HTMLInputElement>('lengthHttp')
  const controller=new AbortController()
  el<HTMLDialogElement>('popup').addEventListener('close',()=>controller.abort(),{once:true})
  let generation=0
  async function reload(key=''){
    const ticket=++generation
    const rows=await httpHistory()
    if(ticket!==generation)return
    history.innerHTML=opt('','最近通信 · 选择记录')+rows.map(r=>opt(r.key,
      [time(r.started),r.source?'行动':'手动',r.status??(r.error?'失败':'…'),r.method,r.url].join(' · '),key===r.key)).join('')
    if(key&&!rows.some(r=>r.key===key))history.add(new Option('指定记录',key,true,true))
  }
  async function show(args:HttpArgs){
    if(history.disabled)return
    ++generation
    history.disabled=true
    result.textContent='key' in args?'正在读取本机记录…':'正在等待响应…'
    try{
      const r=await communicate({...args,limit:length.valueAsNumber,encoding:codec.value as HttpArgs['encoding']},controller.signal)
      if(!result.isConnected)return
      const meta=await httpRecord(r.key)
      result.innerHTML=`<details><summary>${esc(meta.request.method)} · ${esc(meta.request.url)}</summary>${json(meta)}</details>
        ${httpView(r)}<div class="line">
        <button class="under" type="button" data-offset="0">重读首段</button>
        ${r.next!=null?' <button class="plain" type="button" data-offset="'+r.next+'">下一段</button>':''}
        <small>偏移 ${n(r.offset)} / ${n(r.bytes)}</small></div>`
      result.scrollTop=0
      result.closest('.popup-body')?.scrollTo(0,0)
      result.querySelectorAll<HTMLButtonElement>('[data-offset]').forEach(b=>b.onclick=()=>show({key:r.key,offset:Number(b.dataset.offset)}))
      await reload(r.key)
    }catch(e){result.textContent=problem(e)}
    finally{history.disabled=false}
  }
  history.onchange=()=>{if(history.value)void show({key:history.value});else result.replaceChildren()}
  if(key)await show({key})
  else await reload()
}
