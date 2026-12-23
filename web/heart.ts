import {act,heartAction} from './client'
import {area,el,esc,help,modal,notify,opt,problem,time} from './ui'
import {fold,pre} from './mind'
import type {Store} from '../server/store.ts'
import type {HeartInput,Ref} from '../server/heart.ts'
import './heart.css'

type View=ReturnType<ReturnType<Store['space']>['view']>
type Row=Ref&{index?:number}
function changes(v:View,rows:Row[]){
  const kept=new Set(rows.map(r=>r.index))
  const remove=v.rows.filter(r=>!kept.has(r.index)).map(r=>r.index)
  const add:Ref[]=[],move:{index:number,slot:string}[]=[]
  for(const {index,slot,path} of rows){
    if(index===undefined)add.push({slot,path})
    else if(v.rows[index].slot!==slot)move.push({index,slot})
  }
  return {remove,add,move}
}
const button=(key:string,label:string,style='plain')=>'<button type="button" class="'+style+'" data-heart="'+key+'">'+label+'</button>'

export async function openHeart(name:string,thought='启蒙'){
  const request=(args:HeartInput)=>heartAction({op:'select_context',name,thought,args})
  const v=await request({op:'heart'}) as View
  const rows:Row[]=v.rows.map(({slot,path,index})=>({slot,path,index}))
  const options=(paths:string[],value='')=>paths.map(path=>opt(path,path,path===value)).join('')
  const advice=thought==='梳理印象'?'接入后，新的本体行动只要留下思考，结束后就会排队。自动梳理使用 Luna low，后台会消耗订阅。':'加入后，当前思维每刻至多推理一次，事项和提醒可自动调用 Luna low，后台持续消耗订阅。启蒙加入后新收信思维随之加入。独立试跑仍即时运行。'
  modal('心中 · '+name,`<div id="heartPanel">
    <div class="row"><label class="grow">思维<select id="heartTitle">${options(v.thoughts,thought)}</select></label>
    <label>当前刻度<strong>${v.tick}</strong></label><label>下一刻<strong>${time(v.next)}</strong></label>
    ${button('reload','刷新')}</div>
    <div class="heart-state"><b>${v.enrolled?'已接入刻度':'未接入刻度'}</b>
    <span>${v.last!=null?'最近占用刻度 '+v.last+' · ':''}待送提醒 ${v.pending.length}</span>
    ${button('toggle',v.enrolled?'退出刻度':'接入刻度',v.enrolled?'plain':'pale')}</div>
    ${help(advice)}
    <div class="heart-grid"><section><h3>思绪 · 文件与位置</h3>
    ${v.fixed.map(r=>fold(r.slot+' · '+r.path+(r.slot==='a00'?' · 启蒙首次':' · 每次固定'),pre(r.text))).join('')}
    <div id="heartRows"></div>
    <div class="row"><label class="grow">按原文件选入<select id="heartFiles">${options(v.catalog)}</select></label>${button('add','放入心中')}</div>
    <label>新事件位置<input id="heartEvents" required maxlength="3" pattern="[a-z][0-9]{2}" value="${esc(v.plan?.events??'z99')}"></label>
    ${help('a00 至 z99。同位先保留原有引用，再移入、新增。用 ↑ ↓ 手动重排时，整表按同位显示顺序保存。每次请求前重读原件。')}
    <div id="heartReview" role="status"></div>
    ${fold('当前已保存的内容',v.rows.map(r=>'<h3>'+esc(r.slot+' · '+r.path+('warning' in r?' · '+r.warning:''))+'</h3>'+pre('error' in r?r.error:r.text)).join('')||help('还没有选入文件'))}
    ${v.pending.length?fold('待送提醒',pre(JSON.stringify(v.pending,null,2))):''}
    </section><section>
    <h3>原文件</h3>
    <div class="row"><label class="grow">相对路径<input id="heartPath" list="documents" placeholder="印象/名称.md" autocomplete="off"></label>
    <datalist id="documents">${options(v.catalog)}</datalist>${button('read','读取')}</div>
    <div class="row">${button('once','定时')}${button('range','时段')}${button('cycle','周期')}</div>
    ${area('body','正文或事项 JSON','新建时填写路径和正文。修改已有文件请先读取。',500000,false,'',7)}
    <div class="row">${button('write','写入原文件','pale')}<span class="hint" id="heartSaved"></span></div>
    ${help('写入后立即生效。世界意象每刻恢复统一原文，意象由各灵独立保存。定时错过失效，时段含首尾，触发后移出。周期按起点和间隔持续触发。')}
    <h3>定向提醒</h3><div class="row"><label class="grow">目标思维<select id="heartTarget">${options(v.thoughts,thought)}</select></label></div>
    <div class="row"><input id="heartText" placeholder="提醒内容" aria-label="提醒内容">${button('send','送出')}</div>
    <div role="alert" class="error" id="heartError"></div>
    </section></div></div>`,'保存构思',async()=>{
      if(panel.inert)throw Error('正在读写，请稍后保存')
      if(modified)throw Error('正文尚未写入，请先写入原文件')
      if(!dirty)return
      const events=value('heartEvents'),revision=v.revision
      if(reordered){
        await edit({op:'compose',refs:rows.map(({slot,path})=>({slot,path})),events,revision})
        notify('已保存整份思绪')
      }else{
        const result=await edit({op:'arrange',...changes(v,rows),events,revision})
        if('changes' in result&&result.changes){
          const {added,moved,removed}=result.changes
          notify('已更新思绪 · 放入 '+added.length+' · 移位 '+moved.length+' · 放下 '+removed.length)
        }
      }
    })
  const panel=el('heartPanel')
  async function edit(args:HeartInput){
    panel.inert=true
    try{return await request(args)}
    finally{panel.inert=false}
  }
  const refreshTime=()=>{
    if(!panel.isConnected)return
    const current=Math.floor(Date.now()/v.period)
    const [tick,next]=panel.querySelectorAll('label strong')
    tick.textContent=String(current)
    next.textContent=time((current+1)*v.period)
    setTimeout(refreshTime,Math.min(3000,v.period-Date.now()%v.period))
  }
  refreshTime()
  const value=(key:string)=>el<HTMLInputElement>(key).value
  const body=panel.querySelector<HTMLTextAreaElement>('textarea')!
  const path=el<HTMLInputElement>('heartPath')
  const files=el<HTMLSelectElement>('heartFiles')
  function access(){
    const origin=path.value==='原点.md'
    body.readOnly=origin||path.value.startsWith('经历/')
    panel.querySelector<HTMLButtonElement>('[data-heart=write]')!.disabled=body.readOnly
    el('heartSaved').textContent=body.readOnly?(origin?'原点':'经历')+'只读，可选入心中':''
  }
  path.oninput=access
  const title=el<HTMLSelectElement>('heartTitle')
  let loaded='',version='',dirty=false,modified=false,reordered=false
  const leave=()=>!dirty&&!modified||confirm('尚有未保存内容，放弃这些改动吗？')
  title.onchange=()=>{if(leave())void openHeart(name,title.value).catch(e=>notify(problem(e)));else title.value=thought}
  body.oninput=()=>{modified=true}
  function review(){
    const {add,move,remove}=changes(v,rows)
    const previous=new Set(v.rows.map(r=>r.path)),next=new Set(rows.map(r=>r.path))
    const matters=(paths:Set<string>,other:Set<string>)=>[...paths].filter(p=>p.startsWith('事项/')&&!other.has(p)).map(esc).join('、')
    const lost=matters(previous,next),included=matters(next,previous)
    el('heartReview').innerHTML=(reordered?'将保存整份思绪':'放入 '+add.length+' · 移位 '+move.length+' · 放下 '+remove.length)+
      (value('heartEvents')!==(v.plan?.events??'z99')?' · 新事件位置已改':'')+
      (included?'<div>加入事项检查 · '+included+'</div>':'')+
      (lost?'<div class="heart-loss">保存后停止检查 · '+lost+'。原文件保留。</div>':'')
  }
  el('heartEvents').oninput=()=>{dirty=true;review()}
  // Saving sorts by slot. Only the relative order of equal slots can be changed.
  function arrows(){
    const last=new Map<string,{index:number,down:HTMLButtonElement}>()
    panel.querySelectorAll('.heart-ref').forEach((row,index)=>{
      const up=row.querySelector<HTMLButtonElement>('[data-heart^=up-]')!
      const down=row.querySelector<HTMLButtonElement>('[data-heart^=down-]')!
      const {slot}=rows[index],prev=last.get(slot)
      up.title=down.title='在同一位置内排序'
      up.disabled=down.disabled=true
      if(prev){
        up.disabled=prev.down.disabled=false
        up.dataset.to=String(prev.index)
        prev.down.dataset.to=String(index)
      }
      last.set(slot,{index,down})
    })
  }
  function render(){
    const list=el('heartRows')
    list.innerHTML=rows.map((r,i)=>`<div class="heart-ref"><input aria-label="位置 ${i+1}" pattern="[a-z][0-9]{2}" required maxlength="3" value="${esc(r.slot)}">
    <button class="under" type="button" data-heart="load-${i}" title="${esc(r.path)}">${esc(r.path)}</button>
    ${button('up-'+i,'↑','quiet')}${button('down-'+i,'↓','quiet')}${button('drop-'+i,'移出','quiet')}</div>`).join('')||help('没有额外选入文档，自我正文始终保留')
    list.querySelectorAll('input').forEach((input,i)=>input.oninput=()=>{dirty=true;rows[i].slot=input.value;arrows();review()})
    arrows()
    if(dirty)review()
  }
  render()
  async function action(key:string,to?:string){
    const [op,n]=key.split('-'),i=Number(n)
    if(op==='toggle'){
      if(!v.enrolled&&!confirm(advice+'\n确认接入这段思维？'))return
      await act({op:'experiment',name,thought,on:!v.enrolled})
      v.enrolled=!v.enrolled
      panel.querySelector('.heart-state b')!.textContent=v.enrolled?'已接入刻度':'未接入刻度'
      panel.querySelector('[data-heart=toggle]')!.textContent=v.enrolled?'退出刻度':'接入刻度'
      return
    }
    if(op==='reload'){if(leave())await openHeart(name,thought);return}
    if(op==='send'){
      const result=await request({op:'remind',target:value('heartTarget'),text:value('heartText')})
      el<HTMLInputElement>('heartText').value=''
      if('queued' in result)notify('已排队 · 目标'+result.schedule+' · 最早刻度 '+result.tick)
      return
    }
    if(op==='write'){
      const result=await edit({op:'document',path:path.value,text:body.value,version:loaded===path.value?version:''})
      if(!panel.isConnected||!('version' in result)||!result.version)return
      loaded=path.value;version=result.version;modified=false
      if(!v.catalog.includes(loaded)){v.catalog.push(loaded);files.add(new Option(loaded,loaded))}
      files.value=loaded
      el('heartSaved').textContent='已写入，可从左侧选入'
      return
    }
    if(['load','read','once','range','cycle'].includes(op)){
      if(modified&&!confirm('放弃正文中未写入的修改？'))return
      el('heartSaved').textContent=''
      if(op==='load'||op==='read'){
        const key=op==='load'?rows[i].path:path.value
        const result=await edit({op:'document',path:key})
        if(!panel.isConnected)return
        if('version' in result&&result.version&&'text' in result&&result.text!==undefined){
          loaded=path.value=key;version=result.version;body.value=result.text;modified=false;access()
        }
      }else{
        loaded=version=''
        path.value='事项/'+({once:'定时',range:'时段',cycle:'周期'}[op])+'.json'
        access()
        const current=Math.floor(Date.now()/v.period)
        const rule=op==='once'?{at:current+1}:op==='range'?{from:current+1,until:current+3}:{from:current+1,every:3}
        body.value=JSON.stringify({text:'',...rule},null,2);modified=true
      }
      return
    }
    if(op==='add'&&files.value==='自我.md')throw Error('自我固定在 a01，无需额外选取')
    if(op==='add'&&files.value)rows.push({slot:rows.at(-1)?.slot??'a00',path:files.value})
    if(op==='drop')rows.splice(i,1)
    if(op==='up'||op==='down'){
      const j=Number(to)
      if(rows[j]?.slot!==rows[i].slot)return
      ;[rows[i],rows[j]]=[rows[j],rows[i]]
      reordered=true
    }
    dirty=true;render()
  }
  panel.onclick=e=>{
    const b=(e.target as HTMLElement).closest<HTMLButtonElement>('[data-heart]')
    if(!b||b.disabled)return
    b.disabled=true
    const error=el('heartError')
    error.textContent=''
    action(b.dataset.heart!,b.dataset.to).catch(e=>{error.textContent=problem(e);error.scrollIntoView({block:'nearest'})}).finally(()=>b.disabled=b.dataset.heart==='write'&&body.readOnly)
  }
}
