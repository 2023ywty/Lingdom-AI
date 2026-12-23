import {execFileSync,spawn} from 'node:child_process'
import {readFileSync} from 'node:fs'

export const image='node:26-bookworm'
const label='lingyu.sandbox'
const guest=readFileSync(new URL('./guest.mjs',import.meta.url),'utf8')

// Always use the local Linux engine. Only the guest Bash sees the user's command.
export function docker(args:string[],body?:unknown,signal?:AbortSignal,ms=15_000,maxMiB=8){
  return new Promise<string>((resolve,reject)=>{
    const child=spawn('docker',['--context','desktop-linux',...args],{windowsHide:true,
      signal:signal?AbortSignal.any([signal,AbortSignal.timeout(ms)]):AbortSignal.timeout(ms)})
    const out:Buffer[]=[],errors:Buffer[]=[]
    let length=0
    const collect=(dest:Buffer[])=>(chunk:Buffer)=>{
      length+=chunk.length
      if(length<=maxMiB*1024*1024)dest.push(chunk)
      else child.kill()
    }
    child.stdout.on('data',collect(out))
    child.stderr.on('data',collect(errors))
    child.on('error',e=>reject(Error(e.name==='AbortError'?'已取消或 Docker 响应超时，请刷新核对状态':e.message)))
    child.stdin.on('error',()=>{}) // Early exits report the CLI diagnostic through stderr.
    child.on('close',code=>{
      if(length>maxMiB*1024*1024)return reject(Error('沙箱返回内容超过 '+maxMiB+' MiB，请缩小读取范围'))
      if(code!==0)return reject(Error(Buffer.concat(errors).toString().trim().slice(0,1000)||'Docker 命令中断'))
      resolve(Buffer.concat(out).toString().trim())
    })
    child.stdin.end(body===undefined?undefined:JSON.stringify(body))
  })
}
export async function inventory(){
  const lines=await docker(['ps','--all','--no-trunc','--filter','label='+label,'--format','{{.ID}} {{.State}}'])
  const states=new Map<string,string>()
  for(const line of lines.split(/\r?\n/))if(line){
    const [id,state]=line.split(' ')
    states.set(id,state)
  }
  return states
}
export async function provision(id:string){
  const cid=await docker(['run','-d','--init','--pull=never','--name','lingyu-'+id,'--label',label+'='+id,
    '--network','none','--read-only','--cap-drop','ALL','--security-opt','no-new-privileges',
    '--memory','2g','--pids-limit','512','--user','node','--workdir','/workspace',
    '--mount','type=volume,destination=/workspace','--tmpfs','/tmp:rw,nosuid,nodev,size=256m,mode=1777',
    '--env','HOME=/tmp','--env','LANG=C.UTF-8',...['HTTP_PROXY','HTTPS_PROXY','ALL_PROXY','NO_PROXY','FTP_PROXY']
      .flatMap(k=>['--env',k+'=','--env',k.toLowerCase()+'=']),
    image,'sleep','infinity'],undefined,undefined,45000)
  if(!/^[a-f0-9]{64}$/.test(cid))throw Error('没有取得沙箱容器标识')
  return cid
}
// Only the synchronous open/resume/step transition needs a synchronous preflight.
export function running(cid:string,id:string){
  try{
    const result=execFileSync('docker',['--context','desktop-linux','inspect','--type','container','--format',
      '{{.State.Running}} {{index .Config.Labels "lingyu.sandbox"}} {{.HostConfig.NetworkMode}}',cid],
      {encoding:'utf8',windowsHide:true,timeout:4000,stdio:['ignore','pipe','pipe']})
    return result.trim()==='true '+id+' none'
  }catch{return false}
}
export async function inside(cid:string,request:{do:string,tool?:string},signal?:AbortSignal){
  const raw=await docker(['exec','-i',cid,'/usr/bin/timeout','-k','2','68','/usr/local/bin/node',
    '--input-type=module','-e',guest],request,signal,75000,request.do==='snapshot'||request.tool==='view_image'?20:8)
  let reply
  try{reply=JSON.parse(raw)}catch{throw Error('沙箱没有返回有效结果')}
  if(reply.error)throw Error(reply.error)
  return reply.value
}
