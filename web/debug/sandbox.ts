import type {BoxEvent,BoxInfo,BoxOps,BoxScope,BoxText,GuestTool} from '../../server/sandbox/contract.ts'
import {request} from '../client'
import {icon,type Icon} from '../marks'
import {el,esc,help,json,modal,n,notify,opt,problem,time} from '../ui'
import './sandbox.css'

const call=<K extends keyof BoxOps>(op:K,fields:BoxOps[K][0])=>request<BoxOps[K][1]>('action',{op:'sandbox',do:op,...fields})
const status={running:'运行中',stopped:'已停止',offline:'引擎离线',missing:'容器缺失'}
const events={create:'创建',start:'启动',stop:'停止',exec:'执行',write:'写入',read:'读取',files:'文件',changes:'查看变更',
  write_file:'写入文件',apply_patch:'应用补丁',view_image:'查看图片',terminal:'终端',environment:'环境',http_request:'HTTP 请求',web_search:'联网搜索'}
const size=(b:number)=>b<1024?n(b)+' B':b<1048576?n(b/1024)+' KB':n(b/1048576)+' MB'
const button=(op:string,label:string,glyph:Icon,style='plain',extra='')=>
  `<button type="button" data-box="${op}" class="${style}" ${extra}>${icon(glyph,15)}${label}</button>`
const views=['files','changes','history'] as const
type View=typeof views[number]
const root=document.createElement('fieldset')
root.id='sandbox'
const get=<T extends HTMLElement=HTMLElement>(key:string)=>root.querySelector<T>('#box'+key)!
const action=(key:string)=>root.querySelector<HTMLButtonElement>('[data-box="'+key+'"]')!
let box:BoxInfo|undefined,folder='',view:View='files',file:BoxText|undefined
let sequence=0
let tools:{scope?:BoxScope,busy?:boolean}={}
const running=()=>box?.status==='running'
const edited=()=>!!file&&(!file.version||file.text.replaceAll('\r\n','\n')!==get<HTMLTextAreaElement>('Text').value)
const canClose=()=>!edited()||window.confirm('放弃当前文件未保存的内容？')

function init(){
  // The first legend remains interactive when the rest of the fieldset is busy.
  root.innerHTML=`<legend class="head" style="width:100%">
    <h2>沙箱</h2><select id="boxSelect" aria-label="选择沙箱" hidden></select>
    <span id="boxStatus"></span><span class="grow"></span>
    ${button('refresh','刷新','cycle','quiet')}${button('start','启动','play','pale','hidden')}
    ${button('stop','停止','stop','plain','hidden title="停止容器，保留工作区"')}${button('create','新建沙箱','add','primary','disabled')}
  </legend>
  <div id="boxNote" role="status"></div>
  <div id="boxEmpty" hidden></div>
  <div id="boxWork" hidden>
    <section id="boxExplorer">
      <div class="bx-toolbar">${button('files','文件','folder','quiet')}${button('changes','变更','tree','quiet')}${button('history','历史','clock','quiet')}</div>
      <div class="bx-toolbar" id="boxFolder">
        <button type="button" data-box="up" class="round" title="上级目录" aria-label="上级目录">${icon('back',16)}</button>
        <button type="button" data-box="dir" class="bx-truncate grow" id="boxCrumb"></button>
        ${button('new','新建','add','under','aria-label="新建文件"')}
      </div>
      <div id="boxList" data-scroll></div>
    </section>
    <section id="boxRight">
      <div id="boxEdit" hidden>
        <div class="bx-toolbar">
          <span id="boxTitle" class="bx-truncate grow"></span>
          <input id="boxPath" class="grow" aria-label="新文件路径" placeholder="相对路径，例如 实验/hello.js" autocomplete="off" spellcheck="false">
          <span id="boxDirty"></span>${button('save','保存','tick','pale','title="保存（Ctrl+S）"')}
          ${button('close','','close','round','aria-label="关闭文件"')}
        </div>
        <textarea spellcheck="false" id="boxText" aria-label="文件内容" wrap="off"></textarea>
      </div>
      <div id="boxConsole">
        <div class="bx-toolbar">${icon('terminal',16)}<b>沙箱命令</b><span class="grow">bash · /workspace</span>
          ${button('tools','调用工具','settings','pale')}${button('clear','清空输出','minus','quiet')}</div>
        <div id="boxOutput" role="log" data-scroll></div>
        <div id="boxPrompt">
          <textarea id="boxCommand" aria-label="沙箱命令" rows="2" spellcheck="false" placeholder="输入命令，Ctrl + Enter 执行"></textarea>
          ${button('exec','执行','play','primary','title="独立执行，最长 60 秒（Ctrl+Enter）"')}
        </div>
      </div>
      <div id="boxRest" hidden></div>
    </section>
  </div>
  <div id="boxMeta"></div>`
  root.onclick=e=>{
    const b=(e.target as Element).closest<HTMLButtonElement>('[data-box]')
    if(b&&!b.disabled)void run(b.dataset.box!,b.dataset.path)
  }
  get<HTMLSelectElement>('Select').onchange=e=>{
    const pick=e.target as HTMLSelectElement
    if(!canClose())pick.value=box?.id??''
    else void run('select',pick.value)
  }
  get('Text').oninput=updateEditor
  get('Command').onkeydown=e=>{
    if(e.ctrlKey&&e.key==='Enter'&&!e.isComposing){e.preventDefault();void run('exec')}
  }
  root.onkeydown=e=>{
    if(e.ctrlKey&&e.key.toLowerCase()==='s'){
      e.preventDefault()
      if(file&&!action('save').disabled)void run('save')
    }
  }
  window.addEventListener('beforeunload',e=>{if(edited()){e.preventDefault();e.returnValue=true}})
}

const samples:Record<GuestTool,[object,string]>={
  files:[{op:'list',path:'.'},'可切换 list、stat、read、search、watch。搜索需添加 query，读取返回文件版本。'],
  view_image:[{path:'实验/example.png',detail:'high'},'填写实际图片相对路径。支持 PNG、JPEG、WebP 和 GIF。'],
  write_file:[{path:'实验/hello.txt',text:'Hello'},'真实写入共享文件。新建省略 version，覆盖时填写 read 返回的 version。'],
  apply_patch:[{patch:'*** Begin Patch\n*** Add File: 实验/patch.txt\n+Hello\n*** End Patch'},'直接应用补丁，可能修改、移动或删除共享文件。'],
  environment:[{op:'status'},'支持 status、devices、variables、wait。用 {"op":"change","directory":"/workspace/实验"} 切换目录，仅当前网页的沙箱工具使用。'],
  terminal:[{op:'start',command:'pwd && ls'},'非交互 Bash，最长 60 秒。命令可改变共享文件和进程。'],
  http_request:[{url:'http://127.0.0.1:8000/',method:'GET'},'HTTP 和 HTTPS 只可访问沙箱内服务。请求会真实发送，可能改变服务数据。']
}
function manualTool({id,name}:BoxInfo){
  const session=tools
  if(session.busy)throw Error('上一条工具调用尚未返回')
  const drafts=new Map<string,string>()
  modal('沙箱工具 · '+name,`<div id="boxTools">
    <label>工具<select id="boxTool">${Object.keys(samples).map(k=>opt(k,events[k]+' · '+k)).join('')}</select></label>
    <div id="boxScope" class="hint"></div>
    <label>参数 · JSON<textarea id="boxArgs" rows="6" required spellcheck="false"></textarea></label>
    <div id="boxRisk"></div>
    <div id="boxResult" role="status"></div></div>`,'执行工具',async()=>{
    const args=JSON.parse(input.value)
    if(!args||typeof args!=='object'||Array.isArray(args))throw Error('参数需要是 JSON 对象')
    session.busy=select.disabled=input.disabled=true
    out.textContent='正在调用，关闭窗口不会撤回操作…'
    try{
      const result=await call('tool',{id,tool,args,scope:session.scope})
      if(tool==='environment'&&args.op==='change'&&result.scope){session.scope=result.scope;scope()}
      out.innerHTML=tool==='view_image'&&typeof result.url==='string'&&result.url.startsWith('data:image/')?
        '<img alt="沙箱图片" src="'+esc(result.url)+'">'+json({...result,url:undefined}):json(result)
      if(session===tools&&root.isConnected&&['write_file','apply_patch','terminal','http_request'].includes(tool))void run('refresh')
    }catch(e){out.textContent='';throw e}
    finally{session.busy=select.disabled=input.disabled=false}
    return false
  })
  const select=el<HTMLSelectElement>('boxTool'),input=el<HTMLTextAreaElement>('boxArgs'),out=el('boxResult'),where=el('boxScope')
  const scope=()=>{where.textContent=session.scope?.directory??'/workspace'}
  let tool:GuestTool='files'
  function choose(){
    tool=select.value as GuestTool
    input.value=drafts.get(tool)??JSON.stringify(samples[tool][0],null,2)
    el('boxRisk').textContent=samples[tool][1]
    out.replaceChildren()
    select.form!.querySelector('.error')!.textContent=''
  }
  select.onchange=()=>{drafts.set(tool,input.value);choose()}
  scope()
  choose()
}
function updateEditor(){
  get('Edit').hidden=!file
  get('Path').hidden=!!file?.version
  get('Title').hidden=!file?.version
  get('Title').textContent=get('Title').title=file?.path??''
  get('Dirty').textContent=edited()?'未保存':''
  action('save').disabled=!running()||!edited()
  get<HTMLTextAreaElement>('Text').readOnly=!running()
}
function openFile(next?:BoxText){
  file=next
  get<HTMLTextAreaElement>('Text').value=next?.text??''
  get<HTMLTextAreaElement>('Text').scrollTop=0
  const path=get<HTMLInputElement>('Path')
  path.value=folder?folder+'/':''
  updateEditor()
  for(const b of root.querySelectorAll<HTMLElement>('[data-box=file]'))b.setAttribute('aria-pressed',String(b.dataset.path===file?.path))
}
function note(message='',error=false){
  get('Note').classList.toggle('error',error)
  get('Note').textContent=message
}
function line(op:string,path:string,label:string,info:string,glyph:Icon){
  return `<button data-box="${op}" class="bx-line" data-path="${esc(path)}" title="${esc(path)}" aria-pressed="${op==='file'&&path===file?.path}">
    ${icon(glyph,16)}<span class="bx-truncate grow">${esc(label)}</span><small>${info}</small></button>`
}
function origin({actor,show,run,call}:BoxEvent){
  if(!actor&&!show)return ''
  const href=show&&(run?'/agent?'+new URLSearchParams({show,run}):'/theater?id='+encodeURIComponent(show))
  const title=[show,run,call].filter(Boolean).join(' · ')
  return `<div class="bx-actor" title="${esc(title)}"><span class="grow">${esc(actor)}</span>
    ${href?`<a href="${esc(href)}" target="_blank" rel="noopener">${run?'核对行动':'查看场次'} ${icon('open',13)}</a>`:''}</div>`
}
async function browse(target:View,path=folder){
  if(!box)return
  const id=box.id
  let html='',empty=''
  if(target==='files'){
    const files=await call('files',{id,path})
    folder=path
    get('Crumb').title='/workspace'+(path?'/'+path:'')+' · 返回根目录'
    get('Crumb').textContent=path?'/'+path:' /workspace'
    action('up').disabled=!folder
    html=files.map(f=>line(f.dir?'dir':'file',f.path,f.path.split('/').at(-1)!,f.dir?icon('chevron',13):size(f.bytes),f.dir?'folder':'paper')).join('')
    empty='此目录为空'
  }else if(target==='changes'){
    const changes=await call('changes',{id})
    html=changes.map(c=>c.kind==='deleted'?`<div class="bx-line"><s class="grow">${esc(c.path)}</s><small>删除</small></div>`:
      line('file',c.path,c.path,c.kind==='added'?'新增':'修改','paper')).join('')
    empty='相对创建时没有文件变化'
  }else{
    const history=await call('history',{id})
    html=history.sort((a,b)=>b.at-a.at).map(row=>`<div class="bx-log">
      <div class="row"><b class="grow" title="${esc(row.do)}">${esc(events[row.do]??row.do)}${row.operation?' · '+esc(row.operation):''}</b><small>${time(row.at)}:${String(new Date(row.at).getSeconds()).padStart(2,'0')}</small></div>
      ${origin(row)}
      ${row.directory&&row.directory!=='/workspace'?'<small>'+esc(row.directory)+'</small>':''}
      <span class="bx-cmd">${esc([row.path,row.command].filter(Boolean).join('\n'))}</span>${row.exit!=null?'<small>退出 '+esc(row.exit)+' · 总用时 '+esc(n(row.ms))+' ms</small>':''}
      ${row.error?'<div class="error">'+esc(row.error)+'</div>':''}
      ${row.receipt?button('receipt','查看回执','paper','under','data-path="'+esc(row.receipt)+'"'):''}</div>`).join('')
    empty='还没有操作记录'
  }
  const list=get('List'),reset=target!==view
  for(const v of views){action(v).disabled=!running()&&v!=='history';action(v).setAttribute('aria-pressed',String(v===target))}
  view=target
  get('Folder').hidden=target!=='files'
  list.innerHTML=html||`<div class="bx-hint">${empty}</div>`
  if(reset)list.scrollTop=0
}

function resetOutput(){
  get('Output').innerHTML=`<div class="bx-hint">命令从 /workspace 独立运行 · 最长 60 秒<br>文件在停止后保留，进程随容器停止。</div>`
}
const target=()=>new URLSearchParams(location.search).get('box')||undefined
async function reload(want=box?.id??target()){
  const s=await call('list',{}),prev=box
  box=want?s.boxes.find(x=>x.id===want):s.boxes[0]
  if(prev?.id!==box?.id||!running())tools={}
  if(box&&root.isConnected&&target()&&target()!==box.id)
    history.replaceState(null,'',location.pathname+'?box='+encodeURIComponent(box.id)+'#sandbox')
  const select=get<HTMLSelectElement>('Select')
  select.innerHTML=(box?'':'<option value="" disabled selected>未找到指定沙箱</option>')+
    s.boxes.map(b=>opt(b.id,b.name+' · '+b.id.slice(0,8),b===box)).join('')
  select.hidden=!s.boxes.length
  get('Work').hidden=!box
  get('Empty').hidden=!!box
  action('create').disabled=!!s.error||!s.installed
  action('stop').hidden=!running()
  action('start').hidden=box?.status!=='stopped'
  get('Status').innerHTML=box?`<i class="dot ${running()?'live':''}"></i> ${status[box.status]}`:''
  get('Meta').textContent=[s.engine,s.image,box?'初始副本 '+n(box.files)+' 份文件 · '+size(box.bytes):'',box?'创建于 '+time(box.created):''].filter(Boolean).join('　/　')
  if(s.error)note(s.error,true)
  else if(!s.installed)note('缺少开发镜像。请在本机运行 docker --context desktop-linux pull '+s.image+' 后刷新。',true)
  if(!box){
    if(want){get('Empty').textContent='未找到指定沙箱 '+want+'，请核对场次设置。';return}
    get('Empty').innerHTML=`<div>${icon('box',42)}<h2>共享工作区</h2>
      <p>从当前灵域创建独立副本，编辑文件、执行程序、核对变化。</p>
      <div class="bx-roots">${['灵域','设计记录','实验','造物'].map(k=>'<span>'+icon('folder',16)+k+'</span>').join('')}</div>
      <small>Linux · 容器关闭外网 · 创建时不调用模型</small></div>`
    return
  }
  if(prev?.id!==box.id){
    openFile()
    resetOutput()
    folder=''
    get<HTMLTextAreaElement>('Command').value=''
  }
  get('Console').hidden=!running()
  get('Rest').hidden=running()
  get('Rest').innerHTML=`${icon('box',34)}<h2>${status[box.status]}</h2><span>${box.status==='stopped'?'文件已保留，启动后可继续操作。':box.status==='missing'?'未找到对应的本机容器。':'请检查 Docker Desktop 后刷新。'}</span>`
  updateEditor()
  await sync(!running()?'history':prev?.id!==box.id||prev?.status!=='running'?'files':view)
}
async function sync(tab:View){
  get('List').replaceChildren()
  try{await browse(tab)}
  catch(e){
    if(tab!=='files'||!folder)throw e
    await browse('files','')
    note(problem(e),true)
  }
  if(running()&&file?.version&&!edited()){
    try{
      const latest=await call('read',{id:box!.id,path:file.path})
      if(latest.version!==file.version)openFile(latest)
    }catch(e){note('保留打开时的文件内容。'+problem(e),true)}
  }
}

async function handle(op:string,path:string){
  if(op==='refresh'||op==='select')return reload(path||box?.id)
  if(op==='create'){
    if(!canClose())return
    modal('新建沙箱','<label>沙箱名称<input name="name" maxlength="80" required autocomplete="off" placeholder="例如 双灵探索"></label>'+
      help('复制当前工程和设计记录到独立的 Linux 容器。可在小剧场准备场次时选用，灵共享文件和进程。容器关闭外网，停止后保留工作区。创建时不调用模型。'),
      '创建并启动',async data=>{
        const name=String(data.get('name')).trim()
        if(!name)throw Error('请输入沙箱名称')
        await run('provision',name)
      })
    return
  }
  if(op==='provision'){
    const info=await call('create',{name:path})
    return reload(info.id)
  }
  if(!box)return
  const id=box.id
  if(op==='start'||op==='stop'){
    await call(op,{id})
    return reload()
  }
  if(op==='history')return browse('history')
  if(op==='receipt'){
    const result=await call('receipt',{id,receipt:path})
    return modal('沙箱命令 · '+time(result.at),'<pre>'+esc('$ '+result.command)+'</pre>'+
      (result.stdout?'<pre>'+esc(result.stdout)+'</pre>':'')+(result.stderr?'<pre class="error">'+esc(result.stderr)+'</pre>':'')+
      help('退出 '+result.exit+' · '+n(result.ms)+' ms'+(result.truncated?' · 输出已截断':'')))
  }
  if(op==='close'){if(canClose())openFile();return}
  if(!running())return
  if(op==='tools')return manualTool(box)
  if(op==='files'||op==='changes')return browse(op)
  if(op==='dir'||op==='up'){
    await browse('files',op==='up'?folder.split('/').slice(0,-1).join('/'):path)
    get('List').scrollTop=0
  }
  if(op==='file'||op==='new'){
    if(!canClose())return
    openFile(op==='file'?await call('read',{id,path}):{path:'',text:'',version:''})
  }
  if(op==='save'&&file){
    const path=file.path||get<HTMLInputElement>('Path').value
    if(!path.trim())throw Error('请填写文件路径')
    let text=get<HTMLTextAreaElement>('Text').value
    if(file.text.includes('\r\n')&&!file.text.replaceAll('\r\n','').includes('\n'))text=text.replaceAll('\n','\r\n')
    file=await call('write',{id,path,text,version:file.version||undefined})
    updateEditor()
    notify('已保存 '+file.path)
    if(view==='files')folder=file.path.split('/').slice(0,-1).join('/')
    await browse(view)
  }
  if(op==='clear')resetOutput()
  if(op==='exec'){
    const input=get<HTMLTextAreaElement>('Command'),command=input.value
    if(!command.trim())throw Error('请输入命令')
    const log=get('Output')
    log.querySelector('.bx-hint')?.remove()
    const entry=document.createElement('div')
    const token=sequence
    entry.innerHTML='<b>$ '+esc(command)+'</b>'
    log.append(entry)
    while(log.children.length>20)log.firstElementChild?.remove()
    log.scrollTop=log.scrollHeight
    try{
      const out=await call('exec',{id,command})
      if(token!==sequence)return
      entry.insertAdjacentHTML('beforeend',`${esc(out.stdout)}<span class="error">${esc(out.stderr)}</span><small class="${out.exit===0?'':'error'}">退出 ${esc(out.exit)} · ${esc(n(out.ms))} ms${out.truncated?' · 输出已截断':''}</small>`)
    }catch(e){
      if(token!==sequence)return
      entry.insertAdjacentHTML('beforeend','<span class="error">'+esc(problem(e))+'</span>')
    }
    action('stop').disabled=true
    log.scrollTop=log.scrollHeight
    await sync(view)
  }
}
async function run(op:string,path=''){
  const stop=action('stop')
  if(root.disabled&&(op!=='stop'||stop.disabled))return
  const token=++sequence
  const loading={refresh:'检查引擎',select:'读取沙箱',provision:'创建副本',exec:'执行命令',start:'启动容器',stop:'停止容器',save:'保存文件'}
  const title=loading[op]
  root.disabled=true
  stop.disabled=op!=='exec'
  const locked=root.querySelectorAll<HTMLElement>('legend select,legend button:not([data-box=stop])')
  for(const node of locked)node.inert=true
  note()
  const waiting=window.setTimeout(()=>{if(token===sequence&&!get('Note').textContent)note((title||'读取工作区')+'…')},300)
  try{await handle(op,path)}
  catch(e){
    if(op==='provision')throw e
    note(problem(e),true)
  }finally{
    clearTimeout(waiting)
    if(token===sequence){
      root.disabled=stop.disabled=false
      for(const node of locked)node.inert=false
      if(!get('Note').classList.contains('error'))note()
      if(op==='new')get('Path').focus()
    }
  }
}

// Keep editor drafts and command results in this tab, even across workbench switches.
export function openSandbox(sheet:HTMLElement){
  if(!root.hasChildNodes())init()
  sheet.replaceChildren(root)
  const id=target()
  void run('refresh',id&&id!==box?.id&&canClose()?id:'')
}
