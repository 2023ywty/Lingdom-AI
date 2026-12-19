import {pictureFields} from './pictures'
import type {Profile,State,ToolAccess} from '../server/store.ts'
import {area,btn,esc,help,item,modal,opt,sep} from './ui'
import {icon} from './marks'
import {fold,model,pre,prose} from './records'
import {timerView} from './clock'
import {act} from './client'

const field=(key:string,label:string,value='',required=false)=>`<label class="grow">${label}<input name="${key}" autocomplete="off" value="${esc(value)}" maxlength="64" ${required?'required':''}></label>`
export function create(done:(name:string)=>Promise<void>){
  modal('新建灵',field('name','名字','',true)+
    '<div class="row">'+field('domain','诞生的域')+field('by','唤醒者','羽')+'</div>'+
    area('idea','最初的念头','',32000,false,'',3)+area('wish','唤醒祈愿','',32000,false,'',2)+
    fold('初始关系',area('relations','关系原文','',32000,false,'',2))+
    help('使用默认灵的初始结构。保存后可再开启初念，不会自动调用模型。'),'创建',async data=>{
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
  const rows=p.images.split(/\r?\n/).filter(line=>line.startsWith('|')).slice(2)
  modal('初始意象',rows.map(r=>{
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
    ${item('minds','pulse','思维',thoughts?'本体 · '+thoughts+' 次思考 · 查看心思与输出':'本体 · 尚未开始思考')}
    ${item('raw','link','原点全文','查看初始脉络与 Markdown 原文')}</div>`
}
export type Draft={images?:import('../server/images.ts').Upload[],loading?:boolean,directory?:string,steps?:number,confirmTools?:(keyof ToolAccess)[],toolAccess?:Partial<ToolAccess>,timeout?:number,system:string,preset:number,mode:'trial'|'first'}
export const stepBudget=(steps=10)=>'<label>本段最多推理次数<select id="steps" name="steps">'+
  Array.from({length:10},(_,i)=>opt(String(i+1),i===0?'1 次 · 单步':(i+1)+' 次 · 自动续发',steps===i+1)).join('')+'</select></label>'
export function launch(p:Profile,state:State,draft:Draft){
  const choice=(name:keyof ToolAccess,title:string,initial:string)=>{
    const mode=draft.toolAccess?.[name]??initial
    return '<label>'+title+' · '+name+'<select data-tool="'+name+'">'+
      opt('initial','起始加载',mode==='initial')+opt('deferred','按需加载',mode==='deferred')+opt('off','关闭',mode==='off')+'</select></label>'+
      '<label class="confirm-tool"><input type="checkbox" data-confirm="'+name+'" '+(draft.confirmTools?.includes(name)?'checked ':'')+(mode==='off'?'disabled':'')+'>每次执行前确认</label>'
  }
  const fresh=p.name!=='默认'&&!p.minds.some(m=>m.title==='初念'&&m.heart)
  if(!fresh)draft.mode='trial'
  const modes=fresh?`<label>运行方式<select id="mode">${opt('trial','独立试跑',draft.mode==='trial')}${opt('first','写入本体的初念',draft.mode==='first')}</select></label>`:''
  return `<div class="line"><strong>被唤醒 · 本次</strong><div>${btn('systems','系统上下文','under','settings')}${btn('clear','清空','under')}</div></div>
    <textarea aria-label="系统上下文" id="system" spellcheck="false" rows="6" placeholder="留空时不添加系统文本">${esc(draft.system)}</textarea>
    <div class="hint" id="charCount">${draft.system.length} 字符 · 每次请求使用同一份文本</div>
    <label>模型与思考强度<select id="preset">${state.presets.map((x,i)=>opt(String(i),model(x.model)+' · '+x.effort,i===draft.preset)).join('')}</select></label>
    ${fold('本机模型目录 · 窗口与输入能力',state.capabilities.map(m=>help([m.model,m.window??'容量未知',m.inputs?.join(' / '),m.lite==null?'':m.lite?'Lite':'Responses',m.efforts.join(' / ')].filter(Boolean).join(' · '))).join('')||help('无本机目录，仅显示预设'))}
    <label>单次推理超时（秒）<input type="number" min="1" max="90" step="1" id="timeout" value="${draft.timeout??90}"></label>
    ${stepBudget(draft.steps)}${help('本段最多运行 90 秒。用完次数且仍需续发时，保存心思并暂停。超时不自动重试。')}
    ${modes}<div class="hint" id="modeHint"></div>
    ${pictureFields}
    <div class="line"><strong>执行环境</strong>${btn('environment','查看环境','under','box')}</div>
    <label>工作目录（可选）<input id="directory" autocomplete="off" placeholder="本机项目的绝对路径" value="${esc(draft.directory)}"></label>
    <div>
      <div class="line" id="projectControls" ${draft.directory?'':'hidden'}><strong>项目文件</strong>${btn('patch','文件补丁','under')}${btn('project','操作文件','under','open')}</div>
      <details id="filePolicy" ${draft.directory?'open':''}><summary>项目接入后的文件权限</summary>
      ${help('初始或中途接入后默认读写。独立试跑也会改动真实文件，读取的内容可能发送给模型。补丁含新增、修改、移动和删除。')}
      ${choice('files','读取、看图、搜索与监听','initial')+choice('write_file','写入与补丁','initial')}</details>
    </div>
    <div class="line"><strong>本机终端</strong>${btn('terminal','管理进程','under','terminal')}</div>
    ${choice('terminal','命令与交互','initial')}
    ${help('按当前 Windows 用户权限执行，可访问目录外文件、网络和其他终端，独立于文件工具开关。进程跨行动保留，关闭面板不会停止。')}
    ${fold('本次工具设置',help('构思始终可用。按需加载时，模型可通过构思查看目录、加载工具。关闭后本次行动不能使用。')+
      choice('environment','执行环境','deferred')+help('可查询本机设备和环境变量（含密钥），接入或切换项目，修改后续终端环境。接入后默认读写。')+
      choice('http_request','网络通信','deferred')+help('直接请求公网、本机和局域网。请求与响应含凭据明文保存在本机。')+
      choice('web_search','网络搜索','deferred')+help('使用本机订阅。仅附带调用时主动填写的文字。')+
      choice('request_input','请求输入','deferred')+help('即时答复计入本段 90 秒。异步问题可以稍后回答，答复随下一次请求发送。')+
      choice('notify','工作台通知','deferred')+help('仅在灵域网页显示，不等待答复。')+
      choice('clock_now','服务器时间','deferred')+btn('clock','读取服务器时间','under')+
      choice('clock_wait','等待','deferred')+'<div id="manualTimer">'+timerView(state.timer)+'</div>'+
      help('试用计时不调用模型。模型等待计入本段时限，可在运行记录中提前结束。')+
      (p.name==='默认'?help('默认模板不能寄信。'):choice('send_letter','寄信','initial')))}

    ${p.name==='默认'?'':help('允许寄信时，独立试跑也会真实投递。自动收信会使用本机订阅。')}${sep}
    <div class="line"><strong>初念中的材料</strong>${btn('raw','查看原点','under','eye')}</div>
    <pre>[原点](原点.md)</pre>
    ${fold('构思 · 工具说明',pre(state.skill))}
    ${p.name==='默认'?'':fold('寄信 · send_letter',help('收件灵、短讯和 Markdown 正文。当前灵为寄信人。'))}
    ${help('单步包含一次推理和本轮工具处理。没有工具调用时结束，输入重复时停止。')}`
}
