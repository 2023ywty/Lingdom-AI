import {existsSync,readFileSync,truncateSync,watchFile,unwatchFile,writeFileSync,unlinkSync} from 'node:fs'
import {join} from 'node:path'
import {spawn} from 'node:child_process'
import {setTimeout as wait} from 'node:timers/promises'
import {data,root,access,secret,sign,ticket,url} from './entry.ts'
import {build,buildWeb,webCurrent} from './build.ts'

const args=process.argv.slice(2)
const [mode,extra]=args.filter(x=>x!=='--open')
function show(key:string){
  console.log('灵域 · Core',url)
  const code=ticket(key)
  if(args.includes('--open')&&process.platform==='win32'){
    const handler=join(process.env.SystemRoot||'C:/Windows','System32','rundll32.exe')
    spawn(handler,['url.dll,FileProtocolHandler',url+'#token='+code],{stdio:'ignore',windowsHide:true,detached:true}).unref()
  }else if(process.stdout.isTTY)console.log('本机配对码（两分钟内有效）',code)
}
async function existing(stopping=false){
  const health=await fetch(url+'health',{headers:{connection:'close'},signal:AbortSignal.timeout(2500),redirect:'error'}).catch(e=>{
    if(stopping&&['UND_ERR_SOCKET','ECONNRESET'].includes(e.cause?.code))return null
    if(e.cause?.code!=='ECONNREFUSED')throw Error('固定端口未能响应，未另启服务')
  })
  if(!health)return false
  const info=await health.json().catch(()=>null)
  if(info?.service!=='lingyu-core'||(!stopping&&!existsSync(access)))throw Error('18768 被其他服务占用，请先关闭。未另开端口。')
  return true
}
async function start(){
  if(extra||mode&&!['--check','--stop','--restart'].includes(mode))throw Error('支持 --open、--check、--stop、--restart')
  const running=await existing()
  const key=secret()
  if(running){
    const headers={authorization:'Bearer '+sign(key,'core-access'),connection:'close'}
    const state=await fetch(url+'api/state',{headers,redirect:'error',signal:AbortSignal.timeout(5000)})
    const info=await state.json()
    if(!state.ok||!Array.isArray(info?.value?.records))throw Error('服务身份或运行记录不可用')
    if(!mode||mode==='--check'){
      if(!webCurrent()){
        if(mode==='--check')throw Error('网页构建不完整或已过期，请重新打开灵域启动器')
        buildWeb()
      }
      const page=await fetch(url,{headers:{connection:'close'},redirect:'error',signal:AbortSignal.timeout(2500)})
      if(!page.ok||!(await page.text()).includes('id="map"'))throw Error('网页不可用')
      const debug=await fetch(url+'debug',{redirect:'error',signal:AbortSignal.timeout(2500)})
      if(!debug.ok||!(await debug.text()).includes('id="desk"'))throw Error('调试终端不可用，请重启灵域服务')
      const structure=await fetch(url+'structure',{redirect:'error',signal:AbortSignal.timeout(2500)})
      if(!structure.ok||!(await structure.text()).includes('id="atlas"'))throw Error('结构页不可用，请重启灵域服务')
      const domain=await fetch(url+'domain',{redirect:'error',signal:AbortSignal.timeout(2500)})
      if(!domain.ok||!(await domain.text()).includes('id="atlas"'))throw Error('域的结构入口不可用，请重启灵域服务')
      const theater=await fetch(url+'theater',{redirect:'error',signal:AbortSignal.timeout(2500)})
      if(!theater.ok||!(await theater.text()).includes('id="theater"'))throw Error('小剧场入口不可用，请重启灵域服务')
      const agent=await fetch(url+'agent',{redirect:'error',signal:AbortSignal.timeout(2500)})
      if(!agent.ok||!(await agent.text()).includes('id="agent"'))throw Error('Agent 范式入口不可用，请重启灵域服务')
      if(!mode)return show(key)
      return console.log('已核对网页、Core 身份与运行记录',url)
    }
    if(info.value.theaterBusy)throw Error('请先暂停小剧场，并等场内行动结束')
    if(info.value.active)throw Error('有思维运行中，请在网页停止或等它结束')
    if(info.value.httpCount||info.value.searchCount)throw Error('还有网络通信或搜索正在运行，请先等待或取消')
    if(mode==='--restart'&&info.value.terminalCount)throw Error('仍有终端在运行，请先在网页停止后再重启')
    // New hosts keep the marker until all work and log writes have settled.
    const marker=readFileSync(access,'utf8')
    if(!marker)throw Error('服务正在关闭')
    if(JSON.parse(marker).drain)truncateSync(access)
    else unlinkSync(access)
    let stopped=false
    for(let i=0;i<50;i++){
      await wait(120)
      if(!existsSync(access)&&!await existing(true)){stopped=true;break}
    }
    if(!stopped)throw Error('仍在关闭，请稍后再试')
  }else if(mode==='--check')throw Error('灵域未启动')
  if(mode==='--stop')return console.log('灵域已停止')
  if(!existsSync(data)&&['往来','系统上下文','设计记录/Core/证据'].some(name=>existsSync(join(root,name))))
    throw Error('发现旧目录，未启动空白服务。请先核对数据迁移。')
  build()
  const {serve}=await import('./host.ts')
  const close=await serve(key)
  writeFileSync(access,JSON.stringify({url,service:'lingyu-core',pid:process.pid,drain:true}))
  let stopping=false
  async function stop(){
    if(stopping)return
    stopping=true
    unwatchFile(access)
    await close()
    if(existsSync(access))unlinkSync(access)
  }
  watchFile(access,{interval:250},stat=>{if(stat.size===0)void stop()})
  process.once('SIGINT',stop);process.once('SIGTERM',stop)
  show(key)
}
try{await start()}catch(e:any){console.error(e.message);process.exitCode=1}
