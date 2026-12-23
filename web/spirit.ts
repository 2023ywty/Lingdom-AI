import type {Profile} from '../server/store.ts'
import {area,btn,esc,help,item,modal,sep} from './ui'
import {icon} from './marks'
import {fold,pre,prose} from './mind'
import {act} from './client'

const field=(key:string,label:string,value='',required=false)=>`<label class="grow">${label}<input name="${key}" autocomplete="off" value="${esc(value)}" maxlength="64" ${required?'required':''}></label>`
export function create(done:(name:string)=>Promise<void>){
  modal('新建灵',field('name','名字','',true)+
    '<div class="row">'+field('domain','诞生的域')+field('by','唤醒者','羽')+'</div>'+
    area('idea','追加念头','',32000,false,'',3)+area('wish','来自唤醒者的祈愿','',32000,false,'',2)+
    fold('初始关系',area('relations','关系原文','',32000,false,'',2))+
    help('念头与祈愿分别空一行追加到默认原文后。创建后原点不可编辑。创建不调用模型。格林童话域默认接入梳理印象，启蒙的刻度接入在「心中与刻度」单独设置。'),'创建',async data=>{
      const name=String(data.get('name')).trim()
      const fields=Object.fromEntries(data) as Record<string,string>
      await act({op:'create',name,fields})
      await done(name)
    })
}
export function images(p:Profile){
  const lines=p.images.trim().split(/\r?\n/)
  const table=lines.findIndex(line=>line.startsWith('|'))
  const intro=lines.slice(1,table).join('\n').trim()
  modal('世界意象',(intro?prose(intro):'')+lines.slice(table+2).map(r=>{
    if(!r.trim())return '<br>'
    const [,word,meaning]=r.split('|')
    return `<div class="term"><b>${esc(word)}</b><span>${esc(meaning)}</span></div>`
  }).join('')+fold('Markdown 原文',pre(p.images)))
}
export function origin(p:Profile,debug=false){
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
    <div class="list">${item('images','box','世界意象','意象与对应含义')}
    ${!debug||p.name==='默认'?'':item('heart','clock','心中与刻度','构思 · 文件与位置 · 事项 · 提醒 · 自动唤醒')}
    ${debug&&p.birth.domain==='格林童话'?item('impressions','box','梳理印象','格林童话 · 待梳理的行动 · 心中预览 · 自动梳理'):''}
    ${item('minds','pulse','思维',thoughts?'本体 · '+thoughts+' 次思考 · 查看脑海与输出':'本体 · 尚未开始思考')}
    ${item('raw','link','原点全文','查看初始脉络与 Markdown 原文')}</div>`
}
