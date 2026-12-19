import type {EnvironmentCommand} from '../server/actions.ts'
import type {EnvironmentArgs} from '../server/environment.ts'
import {inspectEnvironment} from './client'
import {el,esc,help,json,modal,problem} from './ui'

type Target=Omit<EnvironmentCommand,'op'|'args'>
const row=(label:string,value:unknown)=>`<div class="env-row"><small>${esc(label)}</small><span>${esc(value)}</span></div>`
const size=(bytes:number|null)=>bytes===null?'未知':(bytes/1073741824).toFixed(1)+' GiB'
export function openEnvironment(target:Target,refresh:()=>Promise<void>){
  const writable=!!target.after
  modal(target.preview?'执行环境 · 启蒙预览':target.id?'执行环境 · 行动':'本机环境',`<div id="envPanel">
    <div><div id="envOverview">读取中…</div>
    <button type="button" class="plain" id="probeDevices">查询设备</button>
    <div id="envDevices"></div></div>
    <div>
    <label>项目绝对目录<input id="envPath" placeholder="填写待检查的目录"></label>
    <div class="line"><label>等待毫秒<input type="number" id="envMs" min="0" max="30000" value="5000"></label>
    <button class="plain" type="button" id="envWait">检查就绪</button></div>
    <div id="envReady"></div>
    <label>环境变量名<input id="envNames" placeholder="多个名称用逗号分隔，留空列出名称"></label>
    <div class="line"><button type="button" id="envRead" class="plain">读取</button>
    <button type="button" id="envAll" class="under">读取全部值</button></div>
    ${help('显示服务当前继承值与行动覆盖值。全部值可能包含密钥，仅在点击后读取。')}
    <div id="envValues"></div>
    ${writable?`<label>后续终端变量<textarea rows="3" id="envEdits" placeholder="每行一个 名称=值，单写名称恢复继承"></textarea></label>
    ${help('修改当前暂停行动。填写新目录将切换文件工具和后续终端，已运行进程不变。不会自动续发。')}
    <button type="button" class="primary" id="envSave" disabled>应用到本次行动</button>`:
    help(target.preview?'修改启蒙中的工作目录与工具设置可更新预览。':target.id?'显示当前机器与该行动保存的设置。在暂停点可以修改。':'在启蒙和行动记录中查看对应权限。')}
    <div id="envError" class="error" role="alert"></div>
    </div></div>`)
  const controller=new AbortController(),popup=el<HTMLDialogElement>('popup')
  popup.addEventListener('close',()=>controller.abort(),{once:true})
  const request=(args:EnvironmentArgs)=>inspectEnvironment({...target,op:'environment',args},controller.signal)
  const path=el<HTMLInputElement>('envPath'),overview=el('envOverview'),err=el('envError')
  const values=el('envValues'),device=el('envDevices'),ready=el('envReady')
  let current=''
  function bind(id:string,run:()=>Promise<void>){
    const button=el<HTMLButtonElement>(id)
    button.onclick=async()=>{
      err.textContent='';button.disabled=true
      try{await run()}catch(e){err.textContent=problem(e)}
      finally{button.disabled=false}
    }
  }
  void request({op:'status'}).then(r=>{
    if(!overview.isConnected||r.op!=='status')return
    current=r.project??''
    if(!path.value)path.value=current
    target.revision=r.revision
    const mode={initial:'起始加载',deferred:'按需加载',off:'关闭'}
    overview.innerHTML=row('系统',[r.os.version,r.os.release,r.os.arch].join(' · '))+row('运行时','Node '+r.node)+
      row('项目',current||'未接入')+row('终端起点',r.terminalDirectory)+row('命令行',r.shellAvailable?r.shell:'未找到 · '+r.shell)+
      row('运行身份',r.terminalUser)+row('变量覆盖',r.overridden.join('、')||'无')+
      (r.projectError?help(r.projectError):'')+(r.toolAccess?`<details><summary>工具权限</summary>${
        Object.entries(r.toolAccess).map(([name,m])=>row(name,mode[m]+(r.confirmTools?.some(t=>t===(name==='view_image'?'files':name==='apply_patch'?'write_file':name))?' · 逐次确认':''))).join('')}
        ${r.onAttach?help('首次接入后 · 读取 '+mode[r.onAttach.files]+' · 写入 '+mode[r.onAttach.write_file]):''}</details>`:'')
    if(writable)el<HTMLButtonElement>('envSave').disabled=false
  }).catch(e=>{overview.textContent=problem(e)})
  bind('probeDevices',async()=>{
    device.textContent='查询设备中…'
    const r=await request({op:'devices'})
    if(r.op!=='devices')return
    device.innerHTML=row('处理器',r.cpu.model)+row('逻辑处理器',r.cpu.logical)+row('可用内存',size(r.memory.freeBytes)+' / '+size(r.memory.totalBytes))+
      (r.disks??[]).map(d=>row(d.drive+' 可用',size(d.freeBytes)+' / '+size(d.totalBytes))).join('')+
      (r.display??[]).map(label=>row('显示设备',label)).join('')+esc([r.diskError,r.displayError,r.probeError].filter(Boolean).join(' · '))
  })
  bind('envWait',async()=>{
    ready.textContent='检查中…'
    try{
      const r=await request({op:'wait',directory:path.value.trim(),ms:el<HTMLInputElement>('envMs').valueAsNumber})
      if(r.op!=='wait')return
      ready.innerHTML=help((r.ready?'目录已就绪':'未就绪')+' · '+r.elapsed+' 毫秒')
    }catch(e){ready.textContent='';throw e}
  })
  for(const id of ['envRead','envAll'])bind(id,async()=>{
    const names=el<HTMLInputElement>('envNames').value.split(/[,，]/).map(s=>s.trim()).filter(Boolean)
    const r=await request({op:'variables',...(id==='envAll'?{all:true}:names.length?{names}:{})})
    if(r.op!=='variables')return
    values.innerHTML=r.names?json(r.names):json(r.variables)
  })
  if(writable)bind('envSave',async()=>{
    const variables=el<HTMLTextAreaElement>('envEdits').value.split(/\r?\n/).filter(x=>x.trim()).map(line=>{
      const split=line.indexOf('=')
      return split<0?{name:line.trim()}:{name:line.slice(0,split).trim(),value:line.slice(split+1)}
    })
    const directory=path.value.trim()
    if(!directory&&!variables.length)throw Error('填写项目目录或环境变量')
    // Editing only variables must not silently rebind a replaced directory.
    await request({op:'change',directory:variables.length&&directory===current?undefined:directory||undefined,variables})
    if(overview.isConnected){popup.close();await refresh()}
  })
}
