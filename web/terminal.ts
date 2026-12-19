import {Terminal} from '@xterm/xterm'
import '@xterm/xterm/css/xterm.css'
import {terminalAction} from './client'
import {el,esc,help,modal,notify,opt,problem,time} from './ui'
import type {TerminalArgs} from '../server/terminal.ts'

export function openTerminal(directory='',run?:string){
  modal(run?'终端 · 使用本次行动的环境':'终端 · Windows PowerShell',`<div id="console">
    <div>
      <label>启动目录<input id="cwd" ${run?'readonly':''} value="${esc(directory)}" placeholder="留空使用灵域终端工作区"></label>
      <label>启动命令<textarea id="cmd" rows="5" spellcheck="false" placeholder="输入 PowerShell 命令"></textarea></label>
      <label>执行方式<select id="tty">${opt('pipe','管道 · 分开读回输出与错误')}${opt('tty','交互终端 · ConPTY')}</select></label>
      <button type="button" class="primary full" id="spawn">启动进程</button>
      ${help('直接使用本机权限。所有灵均可查看和操作这些进程，输入输出在本机留存。关闭面板不停止进程，服务退出时清理。')}
    </div>
    <div>
      <select id="sessions" aria-label="切换终端"></select>
      <div class="hint" id="process"></div>
      <div id="screen"></div>
      <div class="row"><input id="stdin" aria-label="标准输入" placeholder="输入文字，回车发送一行" autocomplete="off">
      <button type="button" class="pale" id="sendLine">发送一行</button>
      <button type="button" class="plain" id="sendRaw">原样发送</button></div>
      <div class="line"><span id="streamState" class="hint"></span><button type="button" class="plain" id="eof">关闭输入</button>
      <button type="button" class="danger" id="terminate">停止进程</button></div>
    </div></div>`)
  const popup=el<HTMLDialogElement>('popup'),screen=el('screen')
  const sessions=el<HTMLSelectElement>('sessions'),input=el<HTMLInputElement>('stdin')
  const term=new Terminal({rows:24,cols:80,fontSize:13,fontFamily:'Consolas, monospace',scrollback:6000,
    theme:{background:'#061017',foreground:'#d2ece8',cursor:'#99ebd7'},disableStdin:true})
  term.open(screen)
  const controller=new AbortController()
  let selected='',offset=0,timer=0,revision=0,typing=false,lost=0
  const call=(args:TerminalArgs,directory?:string)=>terminalAction({op:'terminal',...(run?{id:run}:{directory}),args},controller.signal)
  popup.addEventListener('close',()=>{controller.abort();clearTimeout(timer);term.dispose()},{once:true})
  const showError=(e:unknown)=>{if(screen.isConnected)notify(problem(e))}
  function select(id:string){
    typing=false;term.options.disableStdin=true
    selected=id;offset=lost=0;term.reset();input.value=''
    for(const name of ['terminate','sendLine','sendRaw','stdin','eof'])el<HTMLButtonElement>(name).disabled=true
    void refresh()
  }
  async function refresh(){
    const rev=++revision
    clearTimeout(timer)
    let delay=1200
    try{
      const list=await call({op:'list'})
      if(!('sessions' in list)||rev!==revision||!screen.isConnected)return
      const current=list.sessions.find(x=>x.id===selected)??list.sessions[0]
      const options=list.sessions.map(p=>opt(p.id,(p.running?'运行中':p.error?'异常':'已退出')+' · '+(p.source?.name??'网页')+' · '+(p.tty?'TTY':'管道')+' · '+p.command.slice(0,62))).join('')
      if(sessions.dataset.options!==options){sessions.innerHTML=options;sessions.dataset.options=options}
      for(const id of ['terminate','sendLine','sendRaw','stdin','eof']){
        el<HTMLButtonElement>(id).disabled=!current?.running||current.stopping||id!=='terminate'&&current.closed||id==='eof'&&current.tty
      }
      typing=!!current?.running&&current.tty&&!current.stopping
      term.options.disableStdin=!typing
      if(!current){el('process').textContent='还没有进程';return}
      if(current.id!==selected){selected=current.id;offset=lost=0;term.reset();input.value=''}
      sessions.value=selected
      sessions.title=current.command
      el('process').textContent=[time(current.started),current.directory,current.id].join(' · ')
      const page=await call({op:'read',id:selected,offset,limit:16384,waitMs:0})
      if(!('output' in page)||rev!==revision||!screen.isConnected)return
      lost+=page.lost
      offset=page.next
      term.options.convertEol=!current.tty
      for(const c of page.output)term.write(c.stream==='stderr'?'\x1b[31m'+c.text+'\x1b[0m':c.text)
      el('streamState').textContent=(page.error||(!page.running?(page.forced?'已强制停止':'退出码 '+page.code):typing?'运行中 · 可直接在终端键入':page.closed?'输入已关闭':'运行中'))+
        (lost?' · 已略过 '+lost+' 字符':'')+(page.drained===false?' · 输出未读完':'')
      delay=page.more?10:page.running?300:1400
    }catch(e){showError(e)}
    finally{if(rev===revision&&screen.isConnected)timer=window.setTimeout(refresh,delay)}
  }
  const start=el<HTMLButtonElement>('spawn')
  start.onclick=async()=>{
    start.disabled=true
    try{
      const result=await call({op:'start',command:el<HTMLTextAreaElement>('cmd').value,
        tty:el<HTMLSelectElement>('tty').value==='tty',waitMs:0},el<HTMLInputElement>('cwd').value.trim())
      if('id' in result&&screen.isConnected)select(result.id)
    }catch(e){showError(e)}finally{start.disabled=false}
  }
  sessions.onchange=()=>select(sessions.value)
  let queue=Promise.resolve()
  function control(op:'write'|'close'|'stop',text=''){
    const id=selected
    queue=queue.then(async()=>{
      await call(op==='write'?{op,id,text,waitMs:0}:{op,id,waitMs:0})
      if(screen.isConnected&&id===selected)void refresh()
    }).catch(showError)
  }
  term.onData(text=>{if(typing&&term.textarea===document.activeElement)control('write',text)})
  function send(suffix:string){control('write',input.value+suffix);input.value=''}
  input.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();send('\n')}}
  el('sendLine').onclick=()=>send('\n')
  el('sendRaw').onclick=()=>send('')
  el('eof').onclick=()=>control('close')
  el('terminate').onclick=()=>control('stop')
  void refresh()
}
