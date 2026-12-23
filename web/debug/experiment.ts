import type {Detail,HostTool,State,Usage} from '../../server/store.ts'
import {isLaunch,runType} from '../mind'
import {detail} from '../client'
import {model,seconds,status} from '../records'
import {reading} from '../reading'
import {lastOutput} from '../response'
import {blank,btn,el,esc,n,opt,problem,time} from '../ui'
import './experiment.css'

const chosen=new Map<string,string[]>()
const titles=['参照','对照']
const pair=(html:string[])=>'<div class="exp-pair">'+html.map(s=>'<div>'+s+'</div>').join('')+'</div>'
const choices=(state:State,name:string)=>state.records.filter(r=>r.name===name&&r.mode!=='letter')

export function compareWithPrevious(state:State,name:string,id:string,reference?:string){
  const rows=choices(state,name)
  const other=rows.find(r=>r.id===reference&&r.id!==id)??rows.slice(rows.findIndex(r=>r.id===id)+1).find(isLaunch)??rows.find(r=>r.id!==id&&isLaunch(r))??rows.find(r=>r.id!==id)
  if(other)chosen.set(name,[other.id,id])
}
export function experiment(state:State,name:string){
  const rows=choices(state,name)
  const all=state.records.filter(r=>r.name===name)
  if(rows.length<2)return blank('cycle','需要两条启蒙、试跑或刻度唤醒记录','当前有 '+rows.length+' 条。收信记录不参与对比。',state.manual.includes(name)?'':btn('launch','进入启蒙','plain','stars'))
  const previous=chosen.get(name)
  const initial=rows.filter(isLaunch)
  const defaults=initial.length>=2?initial:rows
  const ids=previous?.every(id=>rows.some(r=>r.id===id))?previous:[defaults[1].id,defaults[0].id]
  const selects=ids.map((id,i)=>'<label><b>'+titles[i]+'</b><select aria-label="'+titles[i]+'行动">'+rows.map(r=>
    opt(r.id,'#'+(all.length-all.indexOf(r))+'　'+runType(r)+'　'+time(r.started)+'　'+model(r.model)+' · '+(r.effort||'—')+'　'+status[r.status],r.id===id)).join('')+'</select></label>')
  return '<div id="experiment"><div class="exp-head">'+pair(selects)+'<button type="button" class="under" aria-label="交换两次行动" title="交换两次行动">⇄</button></div>'+
    '<div id="expResult"></div></div>'
}

// Mark the changed span between common edges, including insertions and deletions.
function textPair(title:string,left?:string|null,right?:string|null){
  const raw=[left,right].map(s=>s==null?'未记录':s===''?'（空）':esc(s))
  if(left==null||right==null||left===right){
    return '<details><summary>'+title+' · '+(left==null||right==null?'记录不全':'相同')+'</summary>'+pair(raw.map(s=>'<pre>'+s+'</pre>'))+'</details>'
  }
  const a=Array.from(left),b=Array.from(right)
  let start=0,end=0
  while(start<a.length&&a[start]===b[start])start++
  while(end<Math.min(a.length,b.length)-start&&a.at(-end-1)===b.at(-end-1))end++
  const excerpts=[a,b].map(chars=>{
    const stop=chars.length-end
    const show=(i:number,j:number)=>esc(chars.slice(i,j).join(''))
    return '<pre>'+(start>48?'…':'')+show(Math.max(0,start-48),start)+'<mark>'+
      (stop===start?'∅':show(start,Math.min(start+240,stop))+(stop-start>240?'…':''))+'</mark>'+
      show(stop,stop+48)+(end>48?'…':'')+'</pre>'
  })
  return '<details open><summary>'+title+' · 从第 '+n(start+1)+' 个字符起有变化</summary>'+pair(excerpts)+
    '<details><summary>查看两份原文</summary>'+pair(raw.map(s=>'<pre>'+s+'</pre>'))+'</details></details>'
}

function compareRuns(runs:Detail[],state:State){
  const rows=runs.map(d=>d.summary)
  const links=rows.map(r=>{
    const reuse=r.system!=null&&state.presets.some(m=>m.model===r.model&&m.effort===r.effort)
    return '<div class="exp-actions"><span>'+esc(status[r.status])+' · '+runType(r)+'</span>'+
      btn('detail','详情','under','open',r.id)+(reuse?btn('reuseRecord','复用设置','under','cycle',r.id,'title="将设置载入启蒙，使用当前原点，不复制附图"'):'')+'</div>'
  })
  const usage=(d:Detail,key:keyof Usage)=>d.summary.total==null||d.receipts.some(r=>r.usage?.[key]==null)?undefined:
    d.receipts.reduce((total,r)=>total+r.usage![key],0)
  const stats=runs.map(d=>{
    const r=d.summary
    return '<strong>'+n(r.total??undefined)+' Token</strong>　'+r.rounds+' 次思考　回执累计 '+seconds(r.elapsed)+
      '<div class="exp-sub">输入 '+n(usage(d,'input_tokens'))+'　其中缓存 '+n(usage(d,'cached_input_tokens'))+'　输出 '+n(usage(d,'output_tokens'))+'</div>'
  })
  const settings:string[]=[],same:string[]=[],missing:string[]=[]
  const field=(label:string,values:(string|number|undefined)[])=>{
    const known=values.every(v=>v!=null)
    const target=!known?missing:values[0]===values[1]?same:settings
    target.push(pair(values.map(v=>'<span class="exp-key">'+esc(label)+'</span>'+esc(v??'未记录'))))
  }
  field('模型',rows.map(r=>r.model?model(r.model):undefined))
  field('思考强度',rows.map(r=>r.effort))
  field('首段次数上限',rows.map(r=>r.steps))
  field('推理超时（秒）',rows.map(r=>r.timeout))
  field('工作目录',rows.map(r=>r.project?.directory??(r.toolAccess?'未接入':undefined)))
  field('逐次确认',rows.map(r=>r.confirmTools?(r.confirmTools.slice().sort().join('、')||'无'):undefined))
  if(runs.some(d=>d.images.length)){
    field('首轮附图',runs.map(d=>d.images.filter(i=>i.send).length))
    field('候选图片',runs.map(d=>d.images.filter(i=>!i.send).length))
    const sameImages=runs[0].images.length===runs[1].images.length&&runs[0].images.every((image,i)=>image.url===runs[1].images[i].url&&image.send===runs[1].images[i].send&&image.detail===runs[1].images[i].detail)
    if(!sameImages)settings.push(pair(['附图内容、顺序或发送设置不同','附图内容、顺序或发送设置不同']))
  }
  const tools=new Set(rows.flatMap(r=>Object.keys(r.toolAccess??{}) as HostTool[]))
  const modes={initial:'起始加载',deferred:'按需加载',off:'关闭'}
  for(const key of tools){
    field(key,rows.map(r=>{
      const mode=r.toolAccess?.[key]
      return mode&&modes[mode]
    }))
  }
  for(const key of ['files','write_file'] as const){
    if(rows.some(r=>r.onAttach))field('接入后 '+key,rows.map(r=>r.onAttach?modes[r.onAttach[key]]:undefined))
  }
  const result=rows.map(r=>(r.error?'<p class="error">'+esc(r.error)+'</p>':'')+
    (r.final?reading(r.final)+'<details><summary>输出原文</summary><pre>'+esc(r.final)+'</pre></details>':'<span class="exp-sub">'+esc(lastOutput(r))+'</span>'))
  return pair(links)+pair(stats)+
    '<details class="exp-settings" '+(settings.length?'open':'')+'><summary>行动设置 · '+(settings.length?settings.length+' 项不同':missing.length?'可比项无差异':'已记录项相同')+'</summary>'+
    settings.join('')+(missing.length?'<details><summary>记录不全 · '+missing.length+' 项</summary>'+missing.join('')+'</details>':'')+
    (same.length?'<details><summary>相同设置 · '+same.length+' 项</summary>'+same.join('')+'</details>':'')+'</details>'+
    textPair('系统上下文',rows[0].system,rows[1].system)+textPair('原点',runs[0].origin,runs[1].origin)+
    '<div class="exp-title">最后输出</div>'+pair(result)
}

export function bindExperiment(state:State,name:string,restore?:()=>void){
  const root=el('experiment')
  if(!root)return
  const fields=Array.from(root.querySelectorAll('select')),result=el('expResult')
  let revision=0
  async function update(){
    const ticket=++revision,ids=fields.map(f=>f.value)
    chosen.set(name,ids)
    result.textContent='读取行动记录…'
    try{
      const runs=await Promise.all(ids.map(detail))
      if(root.isConnected&&ticket===revision){result.innerHTML=compareRuns(runs,state);restore?.();restore=undefined}
    }catch(error){if(ticket===revision)result.textContent=problem(error)}
  }
  fields.forEach((field,i)=>field.onchange=()=>{
    if(fields[1-i].value===field.value)fields[1-i].value=chosen.get(name)![i]
    void update()
  })
  root.querySelector('button')!.onclick=()=>{
    const left=fields[0].value
    fields[0].value=fields[1].value;fields[1].value=left
    void update()
  }
  void update()
}
