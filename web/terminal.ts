import {Terminal} from '@xterm/xterm'
import '@xterm/xterm/css/xterm.css'
import {terminalAction} from './client'
import {el,esc,help,modal,notify,opt,problem,time} from './ui'
import type {TerminalArgs} from '../server/terminal.ts'

export function openTerminal(directory='',run?:string){
  modal(run?'终端 · 使用本次行动的环境':'终端 · Windows PowerShell',fields('',directory,run))
  el('popup').addEventListener('close',connect('',run).dispose,{once:true})
}

export function dockTerminal(panel:HTMLElement){
  panel.innerHTML=fields('dock-')
  return connect('dock-')
}

function fields(prefix:string,directory='',run?:string){
  return `<div id="${prefix}console">
    <div>
      <label>启动目录<input id="${prefix}cwd" ${run?'readonly':''} value="${esc(directory)}" placeholder="留空使用灵域终端工作区"></label>
      <label>启动命令<textarea id="${prefix}cmd" rows="5" spellcheck="false" placeholder="输入 PowerShell 命令"></textarea></label>
      <label>执行方式<select id="${prefix}tty">${opt('pipe','管道 · 分开读回输出与错误')}${opt('tty','交互终端 · ConPTY')}</select></label>
      <button type="button" class="primary full" id="${prefix}spawn">启动进程</button>
      ${help('直接使用本机权限。所有灵均可查看和操作这些进程，输入输出在本机留存。关闭面板不停止进程，服务退出时清理。')}
    </div>
    <div>
      <select id="${prefix}sessions" aria-label="切换终端"></select>
      <div class="hint" id="${prefix}process"></div>
      <div id="${prefix}screen"></div>
      <div class="row"><input id="${prefix}stdin" aria-label="标准输入" placeholder="输入文字，回车发送一行" autocomplete="off">
      <button type="button" class="pale" id="${prefix}sendLine">发送一行</button>
      <button type="button" class="plain" id="${prefix}sendRaw">原样发送</button></div>
      <div class="line"><span id="${prefix}streamState" class="hint"></span><button type="button" class="plain" id="${prefix}eof">关闭输入</button>
      <button type="button" class="danger" id="${prefix}terminate">停止进程</button></div>
    </div></div>`
}

function connect(prefix:string,run?:string){
  const screen=el(prefix+'screen')
  const sessions=el<HTMLSelectElement>(prefix+'sessions'),input=el<HTMLInputElement>(prefix+'stdin')
  const term=new Terminal({rows:24,cols:80,fontSize:13,fontFamily:'Consolas, monospace',scrollback:6000,
    theme:{background:'#061017',foreground:'#d2ece8',cursor:'#99ebd7'},disableStdin:true})
  term.open(screen)
  const controller=new AbortController()
  let selected='',offset=0,timer=0,revision=0,typing=false,lost=0
  const call=(args:TerminalArgs,directory?:string)=>terminalAction({op:'terminal',...(run?{id:run}:{directory}),args},controller.signal)
  // The dock may be resized or hidden without closing the running process.
  const resize=prefix?new ResizeObserver(()=>{
    const row=screen.querySelector('.xterm-rows>div')?.getBoundingClientRect().height
    if(row&&screen.clientHeight)term.resize(80,Math.max(2,Math.floor(screen.clientHeight/row)))
  }):null
  resize?.observe(screen)
  let visible=true
  function enable(active:boolean){
    if(active===visible)return
    visible=active
    if(active)void refresh()
    else{clearTimeout(timer);revision++}
  }
  const dispose=()=>{enable(false);controller.abort();resize?.disconnect();term.dispose()}
  const showError=(e:unknown)=>{if(visible&&screen.isConnected)notify(problem(e))}
  function select(id:string){
    typing=false;term.options.disableStdin=true
    selected=id;offset=lost=0;term.reset();input.value=''
    el(prefix+'streamState').textContent=''
    for(const name of ['terminate','sendLine','sendRaw','stdin','eof'])el<HTMLButtonElement>(prefix+name).disabled=true
    void refresh()
  }
  async function refresh(){
    if(!visible)return
    const rev=++revision
    clearTimeout(timer)
    let delay=1200
    try{
      const list=await call({op:'list'})
      if(!('sessions' in list)||rev!==revision||!screen.isConnected)return
      const current=selected?list.sessions.find(x=>x.id===selected):prefix?undefined:list.sessions[0]
      const prompt=prefix||!current?opt('','选择全局进程 · '+list.sessions.length+' 个'):''
      const options=prompt+list.sessions.map(p=>opt(p.id,(p.running?'运行中':p.error?'异常':'已退出')+' · '+(p.source?.name??'网页')+' · '+(p.tty?'TTY':'管道')+' · '+p.command.slice(0,62))).join('')
      if(sessions.dataset.options!==options){sessions.innerHTML=options;sessions.dataset.options=options}
      for(const id of ['terminate','sendLine','sendRaw','stdin','eof']){
        el<HTMLButtonElement>(prefix+id).disabled=!current?.running||current.stopping||id!=='terminate'&&current.closed||id==='eof'&&current.tty
      }
      typing=!!current?.running&&current.tty&&!current.stopping
      term.options.disableStdin=!typing
      if(!current){
        sessions.value='';sessions.title=''
        el(prefix+'process').textContent=selected?'原进程已不可用':list.sessions.length?'选择一个进程查看输出':'还没有进程'
        return
      }
      if(current.id!==selected){selected=current.id;offset=lost=0;term.reset();input.value=''}
      sessions.value=selected
      sessions.title=current.command
      el(prefix+'process').textContent=[time(current.started),current.directory,current.id].join(' · ')
      const page=await call({op:'read',id:selected,offset,limit:16384,waitMs:0})
      if(!('output' in page)||rev!==revision||!screen.isConnected)return
      lost+=page.lost
      offset=page.next
      term.options.convertEol=!current.tty
      for(const c of page.output)term.write(c.stream==='stderr'?'\x1b[31m'+c.text+'\x1b[0m':c.text)
      el(prefix+'streamState').textContent=(page.error||(!page.running?(page.forced?'已强制停止':'退出码 '+page.code):typing?'运行中 · 可直接在终端键入':page.closed?'输入已关闭':'运行中'))+
        (lost?' · 已略过 '+lost+' 字符':'')+(page.drained===false?' · 输出未读完':'')
      delay=page.more?10:page.running?300:1400
    }catch(e){showError(e)}
    finally{if(rev===revision&&screen.isConnected)timer=window.setTimeout(refresh,delay)}
  }
  const start=el<HTMLButtonElement>(prefix+'spawn')
  start.onclick=async()=>{
    start.disabled=sessions.disabled=true
    try{
      const result=await call({op:'start',command:el<HTMLTextAreaElement>(prefix+'cmd').value,
        tty:el<HTMLSelectElement>(prefix+'tty').value==='tty',waitMs:0},el<HTMLInputElement>(prefix+'cwd').value.trim())
      if('id' in result&&screen.isConnected)select(result.id)
    }catch(e){showError(e)}finally{start.disabled=sessions.disabled=false}
  }
  sessions.onchange=()=>select(sessions.value)
  let queue=Promise.resolve()
  function control(op:'write'|'close'|'stop',text=''){
    const id=selected
    if(!id||!visible)return
    queue=queue.then(async()=>{
      await call(op==='write'?{op,id,text,waitMs:0}:{op,id,waitMs:0})
      if(screen.isConnected&&id===selected)void refresh()
    }).catch(showError)
  }
  term.onData(text=>{if(typing&&term.textarea===document.activeElement)control('write',text)})
  function send(suffix:string){control('write',input.value+suffix);input.value=''}
  input.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();send('\n')}}
  el(prefix+'sendLine').onclick=()=>send('\n')
  el(prefix+'sendRaw').onclick=()=>send('')
  el(prefix+'eof').onclick=()=>control('close')
  el(prefix+'terminate').onclick=()=>control('stop')
  select('')
  return {enable,dispose}
}
