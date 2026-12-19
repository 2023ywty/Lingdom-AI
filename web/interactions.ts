import type {Detail,State} from '../server/store.ts'
import type {Message,Entry} from '../server/interactions.ts'
import {btn,esc,help,item,modal,time} from './ui'
import {act} from './client'
import {groupMaterials} from '../server/materials.ts'

export const choices=(options?:string[])=>options?.length?'<div class="row options">'+
  options.map(o=>btn('choose',o,'plain',undefined,o)).join('')+'</div>':''

function delivery(d:Detail,m:Extract<Message,{kind:'input'}>){
  const i=m.target-1,request=d.requests[i]
  if(!request)return d.pause||d.summary.status==='running'?'已排队 · 第 '+m.target+' 次请求':'未进入请求'
  const part=groupMaterials(request)?.get('inbox/'+m.id)
  if(!part)return '第 '+m.target+' 次请求未找到对应材料'
  const encoded=(d.events[i] as {event:unknown[]}[]|undefined)?.some(({event})=>{
    if(event[0]!=='wire'||!Array.isArray(event[4]))return false
    let index=part.start
    for(const {planned,encoded} of event[4]){
      if(part.start<planned[0])break
      if(part.start<planned[1])return false
      index=part.start+encoded[1]-planned[1]
    }
    const item=(event[3] as {input?:typeof request.input}).input?.[index]
    return item?.role==='user'&&item.content?.[0]?.text===part.items[0]?.content?.[0]?.text
  })
  return '第 '+m.target+' 次请求 · '+(encoded?'已捕获编码原文':'已组装，未核实编码')
}
export function messages(d:Detail,open:boolean){
  const actions=open?'<div class="row">'+btn('append','追加文字','plain','add',d.summary.id)+
    btn('post','留通知','under',undefined,d.summary.id)+btn('ask','留问题','under',undefined,d.summary.id)+'</div>':''
  return actions+d.inbox.map(m=>{
    let controls='',label=''
    if(m.kind==='notify'){
      label=m.read?'已读通知':'未读通知'
      if(!m.read)controls=btn('readNote','标为已读','under',undefined,m.id)
    }else if(m.kind==='question'){
      label=m.answer?'已处理问题':open?'待答问题':'未答问题 · 行动已结束'
      if(open&&!m.answer)controls=btn('respond','答复','primary',undefined,m.id)+btn('omit','跳过','plain',undefined,m.id)
    }else label=(m.token?(m.skipped?'跳过':'答复')+'「'+d.inbox.find(q=>q.id===m.token)?.text+'」':'追加文字')+' · '+delivery(d,m)
    const from=m.call?'第 '+m.round+' 次思考':'工作台'
    return '<div class="note interaction"><div class="line"><span title="'+esc(m.call)+'">'+
      esc(from)+'</span><small>'+time(m.at)+'</small></div>'+help(label)+
      '<div class="stream">'+esc(m.text)+'</div>'+controls+'</div>'
  }).join('')
}
export function inbox(state:State){
  const rows=state.records.filter(r=>r.messages||state.running.some(l=>l.id===r.id))
  rows.sort((a,b)=>Number(!!(b.questions+b.unread))-Number(!!(a.questions+a.unread)))
  modal('工作台交互','<div class="list">'+(rows.map(r=>item('openInbox','mail',r.name+' · '+time(r.started),
    r.questions+' 待答 · '+r.unread+' 未读 · '+r.messages+' 条交互',r.id)).join('')||help('暂无交互。行动运行时可在记录中主动追加文字。'))+'</div>')
}
export function interact(op:string,id:string,d:Detail,inspect:(id:string)=>Promise<void>){
  const run=d.summary.id
  const submit=async(entry:Entry)=>{
    await act({op:'interact',id:run,entry})
    await inspect(run)
  }
  if(op==='readNote')return submit({kind:'read',token:id})
  if(op==='omit')return submit({kind:'input',token:id,text:null})
  const q=d.inbox.find(m=>m.id===id)
  if(op==='respond'?q?.kind!=='question':run!==id)throw Error('记录已变化')
  const prompt=q?.kind==='question'?help(q.text)+choices(q.options):''
  const note=op==='post',ask=op==='ask'
  modal(note?'留通知':ask?'留问题':prompt?'答复问题':'追加文字',prompt+
    '<textarea id="incoming" name="text" rows="5" aria-label="交互文字" required></textarea>'+
    help(note?'通知只留在本机工作台。':ask?'问题留在工作台，答复随下一次请求送入模型。':
      '随下一次请求送入模型。若本次思考已结束，将保存到手动续发，不自动增加推理。'),
    '提交',async data=>{
      const text=String(data.get('text'))
      await submit(note?{kind:'notify',text}:ask?{kind:'question',question:text}:
        {kind:'input',token:q?.id,text})
    })
}
