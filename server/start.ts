import {existsSync,watchFile,unwatchFile,writeFileSync,unlinkSync,statSync,readdirSync} from 'node:fs'
import {join} from 'node:path'
import {homedir} from 'node:os'
import {execFileSync,execSync,spawn} from 'node:child_process'
import {setTimeout as wait} from 'node:timers/promises'
import {data,root,access,core,secret,sign,ticket,url} from './entry.ts'
import {binary} from './actions.ts'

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
function build(){
  const run=(command:string)=>execSync(command,{cwd:root,stdio:'inherit',windowsHide:true})
  if(!existsSync(join(root,'node_modules/vite/package.json')))run('npm ci --no-audit --no-fund')
  const stale=(to:string,files:string[])=>!existsSync(to)||files.some(f=>statSync(f).mtimeMs>statSync(to).mtimeMs)
  const sources=(dir:string)=>readdirSync(join(root,dir),{withFileTypes:true}).filter(f=>f.isFile()).map(f=>join(root,dir,f.name))
  if(stale(join(root,'dist/index.html'),[...sources('web'),join(root,'server/materials.ts'),join(root,'package-lock.json')]))run('npm run build')
  if(stale(join(core,binary),[...sources('engine').filter(s=>s.endsWith('.rs')),join(core,'subscription.rs'),join(root,'.agents/skills/select-context/SKILL.md')]))
  {
    const bundled=join(homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/native/powershell/pwsh.exe')
    execFileSync(existsSync(bundled)?bundled:'pwsh.exe',['-NoProfile','-File',join(core,'build-subscription.ps1'),'-ContextSkill'],{cwd:core,stdio:'inherit',windowsHide:true})
  }
}
async function start(){
  if(extra||mode&&!['--check','--stop','--restart'].includes(mode))throw Error('支持 --open、--check、--stop、--restart')
  const running=await existing()
  const key=secret()
  if(running){
    const headers={authorization:'Bearer '+sign(key,'core-access')}
    const state=await fetch(url+'api/state',{headers,redirect:'error',signal:AbortSignal.timeout(5000)})
    if(!state.ok||!(await fetch(url)).ok)throw Error('服务身份或页面不可用')
    if(!mode)return show(key)
    if(mode==='--check')return console.log('已核对网页、Core 身份与运行记录',url)
    if((await state.json()).value.active)throw Error('有思维运行中，请在网页停止或等它结束')
    unlinkSync(access)
    let stopped=false
    for(let i=0;i<50;i++){
      await wait(120)
      if(!await existing(true)){stopped=true;break}
    }
    if(!stopped)throw Error('仍在关闭，请稍后再试')
  }else if(mode==='--check')throw Error('灵域未启动')
  if(mode==='--stop')return console.log('灵域已停止')
  if(!existsSync(data)&&['往来','系统上下文','设计记录/Core/证据'].some(name=>existsSync(join(root,name))))
    throw Error('发现旧目录，未启动空白服务。请先核对数据迁移。')
  build()
  const {serve}=await import('./host.ts')
  const close=await serve(key)
  writeFileSync(access,JSON.stringify({url,service:'lingyu-core',pid:process.pid}))
  let stopping=false
  async function stop(){
    if(stopping)return
    stopping=true
    unwatchFile(access)
    if(existsSync(access))unlinkSync(access)
    await close()
  }
  watchFile(access,{interval:250},()=>{if(!existsSync(access))void stop()})
  process.once('SIGINT',stop);process.once('SIGTERM',stop)
  show(key)
}
try{await start()}catch(e:any){console.error(e.message);process.exitCode=1}
