import type {Profile} from '../server/store.ts'
import {area,btn,esc,help,item,modal,sep} from './ui'
import {icon} from './marks'
import {fold,pre,prose} from './mind'
import {act} from './client'

const field=(key:string,label:string,value='',required=false)=>`<label class="grow">${label}<input name="${key}" autocomplete="off" value="${esc(value)}" maxlength="64" ${required?'required':''}></label>`
export function create(done:(name:string)=>Promise<void>){
  modal('新建灵',field('name','名字','',true)+
    '<div class="row">'+field('domain','诞生的域')+field('by','唤醒者','羽')+'</div>'+
    area('idea','最初的念头','',32000,false,'',3)+area('wish','唤醒祈愿','',32000,false,'',2)+
    fold('初始关系',area('relations','关系原文','',32000,false,'',2))+
    help('使用默认灵的初始结构。保存后可再开启启蒙，不会自动调用模型。'),'创建',async data=>{
      const name=String(data.get('name')).trim()
      const fields=Object.fromEntries(data) as Record<string,string>
      await act({op:'create',name,fields})
      await done(name)
    })
}
export function edit(p:Profile,done:(name:string)=>Promise<void>){
  modal('编辑原点','<div class="editor">'+area('text','原点.md','',250000,true,p.origin,18)+
    help('保存到这个灵的原点，已留存的思考和试跑记录保持原样。')+'</div>','保存原点',async data=>{
      await act({op:'edit',name:p.name,previous:p.origin,origin:String(data.get('text'))})
      await done(p.name)
    })
}

export function images(p:Profile){
  const rows=p.images.trim().split(/\r?\n/).slice(4)
  modal('初始意象',rows.map(r=>{
    if(!r.trim())return '<br>'
    const [,word,meaning]=r.split('|')
    return `<div class="term"><b>${esc(word)}</b><span>${esc(meaning)}</span></div>`
  }).join('')+fold('Markdown 原文',pre(p.images)))
}
export function origin(p:Profile){
  const blocks=p.origin.split(/^## (诞生|最初的念头|唤醒祈愿|初始脉络|初始关系)[ \t]*\r?$/gm)
  const headings=blocks.filter((_,i)=>i%2===1)
  const section=(title:string)=>headings.includes(title)?blocks[2*headings.indexOf(title)+2].trim():''
  const {domain,by,method}=p.birth
  const rows=[['诞生的域',domain],['唤醒者',by],['唤醒方式',method]]
  const thoughts=p.minds.reduce((a,m)=>a+m.thoughts.length,0)
  return `<div class="birth">${rows.map(([k,v])=>`<div><small>${k}</small><strong>${esc(v||'—')}</strong></div>`).join('')}</div>
    ${new Set(headings).size!==headings.length?help('原点包含同名章节，以下显示完整原文。')+pre(p.origin):`<h3>最初的念头</h3>${prose(section('最初的念头'))}
    <h3>唤醒祈愿</h3><div class="wish">${icon('lotus',20)}<span>${esc(section('唤醒祈愿')||'（空）')}</span></div>
    ${section('初始关系')?'<h3>初始关系</h3>'+prose(section('初始关系')):''}`}
    ${sep}
    <div class="list">${item('images','box','初始意象','意象与对应含义')}
    ${p.name==='默认'?'':item('heart','clock','心中与刻度','构思 · 文件与位置 · 事项 · 提醒 · 格林童话实验')}
    ${p.birth.domain==='格林童话'?item('impressions','box','梳理印象','格林童话 · 待梳理的行动 · 心中预览 · 自动梳理'):''}
    ${item('minds','pulse','思维',thoughts?'本体 · '+thoughts+' 次思考 · 查看脑海与输出':'本体 · 尚未开始思考')}
    ${item('raw','link','原点全文','查看初始脉络与 Markdown 原文')}</div>`
}
