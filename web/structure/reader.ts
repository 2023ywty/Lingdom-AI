import {esc} from '../ui'
import {icon} from '../marks'
import {reading} from '../reading'
import {attr,neighbours} from './views'
import {type Model,base,concept,glyph,steps,title,images} from './model'

function documentText(m:Model,path:string,text:string){
  const refs=m.byPath.get(path)?.links??[]
  // Process links only in escaped text nodes, never as HTML or external navigation.
  const linked=(html:string)=>html.replace(/\[([^\]\n]+)\]\(([^)\n]+)\)/g,(full,label,href)=>{
    const match=refs.find(l=>esc(l.href)===href)
    return match&&m.byPath.has(match.target)?'<button class="ref"'+attr(match.target)+'>'+label+'</button>':full
  })
  const source=text.replace(/^# [^\n]+\r?\n/,'').split(/\r?\n/)
  const rows:string[]=[],plain:string[]=[]
  const flush=()=>{if(plain.length)rows.push(linked(reading(plain.splice(0).join('\n'))))}
  let fenced=false
  for(let i=0;i<source.length;i++){
    const line=source[i]
    if(line.startsWith('```'))fenced=!fenced
    if(fenced||!line.trim().startsWith('|')||!/^\s*\|\s*:?-+/.test(source[i+1]??'')){plain.push(line);continue}
    flush()
    const cells=(s:string,tag:string)=>s.trim().replace(/^\||\|$/g,'').split('|').map((v,n)=>{
      const term=v.trim()
      const link=path===images&&!n&&tag==='td'&&Object.hasOwn(m.terms,term)
      const cell=link?'<button class="term-link" title="查看技术说明" data-term="'+esc(term)+'">'+esc(term)+'</button>':linked(esc(term))
      return '<'+tag+'>'+cell+'</'+tag+'>'
    }).join('')
    rows.push('<div class="table"><table><thead><tr>'+cells(line,'th')+'</tr></thead><tbody>')
    i++
    while(source[i+1]?.trim().startsWith('|')){
      rows.push('<tr>'+cells(source[++i],'td')+'</tr>')
      if(path===images&&source[i+1]===''&&source[i+2]?.startsWith('|')){
        rows.push('<tr aria-hidden="true" class="term-gap"><td colspan="2">&nbsp;</td></tr>')
        i++
      }
    }
    rows.push('</tbody></table></div>')
  }
  flush()
  return rows.join('')
}
const raw=(text:string)=>'<pre>'+esc(text)+'</pre>'
function source(m:Model,key:string){
  const src=m.code[key]
  if(!src?.line)return ''
  const code=src.text.split('\n').map((line,i)=>'<div><i>'+(src.line+i)+'</i><code>'+esc(line)+'</code></div>').join('')
  return '<details class="snippet"><summary>'+icon('terminal',15)+'关键源码 · '+esc(src.path)+' L'+src.line+'</summary><div>'+code+'</div></details>'
}
function intro(m:Model,key:string){
  const [what,where,how]=Object.hasOwn(steps,key)?steps[key]:steps.文档
  return '<h3>'+esc(what)+'</h3><p>'+esc(how)+'</p><p class="where">'+esc(where)+'</p>'+source(m,Object.hasOwn(steps,key)?key:'文档')
}
function list(m:Model,paths:string[]){
  return paths.map(p=>{
    const row=m.byPath.get(p)!
    return '<button class="jump'+(row.virtual?' future':'')+'"'+attr(p)+'>'+icon(row.dir?'folder':'paper',16)+
      '<span>'+esc(p)+'</span>'+(row.virtual?'<small>尚未生成</small>':'')+icon('chevron',14)+'</button>'
  }).join('')
}
export function article(m:Model,path:string,text?:string){
  const step=path.startsWith('@'),key=concept(path),item=m.byPath.get(path)
  const name=step?title(path):item?.dir?base(path):m.label(path)
  const kind=step?'运行结构':item?.virtual?'运行时产生 · 尚未生成':item?.dir?'目录':path.endsWith('.json')?'JSON':path.endsWith('.jsonl')?'JSONL':path.endsWith('.txt')?'文本':'Markdown'
  const head='<div class="kicker">'+icon(glyph(path),17)+esc(kind)+'</div><h2>'+esc(name)+'</h2>'
  const meaning=m.terms[key]
  const def=meaning?'<blockquote>'+esc(meaning)+'</blockquote>':''
  const more=(paths:string[])=>paths.length?'<h3>对应位置</h3>'+list(m,paths):''
  if(step){
    const paths=m.related(key).map(i=>i.path)
    const examples:Record<string,string>={
      触发:'手动启蒙由 POST /api/action 发起。自动收信和刻度唤醒由服务调度，沿用同一个 Core 入口。',
      行动:'服务在「行动」目录保存原点、系统文字和本次设置。每次模型请求、事件、回执都在这里按轮次编号。',
      原点:'原点在创建时定稿，系统单独保存每个灵的原文。启动和每个刻度都会校正。启蒙首次请求带入原点正文。',
      脉络:'从原点出发可看到各个相对链接。点开相邻节点，在右侧选择「以此为中心查看脉络」，可以继续沿引用关系浏览。',
      自我:'自我.md 属于整个灵。独立试跑使用自己的副本，本体各段思维共享同一原件。',
      念头:'念头可以是任意形式的抽象想法，没有专属文件夹或文档。原点的「最初的念头」保留诞生时的文字。',
      记忆:'记忆是灵能够认识到的自己，没有独立的文件夹或文档。',
      认识:'认识目录中的每份 Markdown 都可以独立选入心中。修改原件后，先前留存的请求不会被重新写入。',
      见闻:'见闻目录可以存放感知到的外界信息。搜索或工具回执保留在行动记录中，程序不会把每份回执都写成见闻。',
      关系:'关系目录可以分别维护与不同存在的关联。原点中的初始关系保持独立。',
      造物:'造物目录可分别维护作品和位置。写入文档不会自动把目录接入行动，实际工作目录在行动配置中指定。',
      算力:'算力.md 记录来源和账户。实际消耗以模型回执的用量为准，修改文档不会变更订阅额度。',
      思维:'同一目录内保留多次思考。新唤醒行动可以使用新的 Core 线程，脑海会按本次选取重建。',
      构思:'mind.revise_context 调整行动材料，mind.arrange_thoughts 决定持续重读哪些原件。思绪会保留到此思维下一次行动。',
      心中:'从「心中.json」读出引用，再读取对应的文件正文。文件后续修改不会反写过去的请求。',
      拼装:'在现有 Luna 调用中，系统文字和工具以 developer 输入发送，心中材料按槽位作为 user 输入发送。',
      脑海:'思维目录里的脑海.json 只保留最新一份。要核对过去某一轮，应看对应行动的请求文件。',
      推理:'ModelClientSession.stream 发出模型请求。记录里的请求文件反映发送前的组装，事件里的 wire 才能核对 Core 编码后的输入。',
      思考:'每份思考保留 response_id 与 items。模型用量、持续时间和实际工具执行情况还要查看行动回执与事件。',
      能力:'工具调用出现在模型输出里。是否执行成功要核对事件里的工具回执。需要后续推理时，结果随下一次请求进入模型。',
      交接:'交接取最后一个有回执的轮次。待处理编号在 Core 报告请求已准备时移出，早于模型实际返回。',
      印象:'mind.write_document 写入印象原件。mind.arrange_thoughts 决定以后是否带入。仅在格林童话启用对应调度，普通空目录不代表已产生印象。'
    }
    const extra=Object.hasOwn(examples,key)?'<div class="trace">'+esc(examples[key])+'</div>':''
    return head+def+(key==='念头'||key==='记忆'?'':intro(m,key))+extra+more(paths)+
      (key==='构思'||key==='拼装'||key==='思绪'?more(m.related('心中').map(i=>i.path)):'')+
      '<h3>意象原文</h3>'+list(m,[images])
  }
  if(item?.virtual)return head+def+'<p>当前目录下还没有这份文件。虚线表示运行时可能产生的位置。</p>'+intro(m,key)
  const links=neighbours(m,path)
  const index=links.length?'<button class="focus" data-center="'+esc(path)+'">'+icon('nodes',16)+'以此为中心查看脉络</button>':''
  if(item?.dir){
    const children=m.children(path)
    return head+def+(children.length?list(m,children.map(c=>c.path)):'<p>目录为空</p>')+index+intro(m,key)
  }
  if(text===undefined)return head+'<p>正在读取原件…</p>'
  if(path.endsWith('/脑海.json')&&text.trim()==='null')return head+def+'<p>脑海为空，还没有保存过请求。</p>'+intro(m,key)
  let body=''
  if(path.endsWith('.json')){
    try{body=raw(JSON.stringify(JSON.parse(text),null,2))}catch{body=raw(text)}
  }else if(path.startsWith('经历/'))body=raw(text)
  else body=documentText(m,path,text)
  if(path===images)body='<p>所有灵共用初始意象，每刻校正。各灵独立维护意象.md。</p>'+body
  if(path==='意象/意象.md'&&!text)body='<p>意象.md 为空。</p>'
  return head+body+index+'<details class="tech"><summary>技术说明</summary>'+intro(m,key)+'</details>'
}
