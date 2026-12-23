// Explicit Docker smoke test. Only the temporary test store's new container is removed.
import assert from 'node:assert/strict'
import {mkdtempDisposableSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {root} from '../server/entry.ts'
import {sandbox} from '../server/sandbox/index.ts'
import {docker} from '../server/sandbox/docker.ts'

using tmp=mkdtempDisposableSync(join(tmpdir(),'lingyu-box-'))
const service=sandbox(tmp.path,root)
const {id}=await service.act({op:'sandbox',do:'create',name:'沙箱验收'})
const {cid}=JSON.parse(readFileSync(join(tmp.path,'沙箱',id,'环境.json'),'utf8'))
assert.match(cid,/^[0-9a-f]{64}$/)
try{
  const {Config,HostConfig,Mounts}=JSON.parse(await docker(['inspect',cid]))[0]
  assert.equal(Config.Labels['lingyu.sandbox'],id)
  assert.equal(Config.User,'node')
  assert.equal(HostConfig.NetworkMode,'none')
  assert.equal(HostConfig.ReadonlyRootfs,true)
  assert.equal(HostConfig.Privileged,false)
  assert.deepEqual(Mounts.map(m=>[m.Type,m.Destination]),[['volume','/workspace']])
  const box={op:'sandbox',id} as const
  const path='实验/共用.txt'
  const a=await service.act({...box,do:'write',path,text:'第一次'})
  const b=await service.act({...box,do:'exec',command:'cat 实验/共用.txt && echo 更新 > 实验/共用.txt && node --test 灵域/test/theater-usage.test.ts'})
  assert.equal(b.exit,0,b.stderr)
  assert.match(b.stdout,/第一次/)
  await assert.rejects(service.act({...box,do:'write',path,text:'覆盖',version:a.version}),/版本/)
  assert.deepEqual(await service.act({...box,do:'changes'}),[{kind:'added',path,bytes:7}])
  service.requireRunning(id)
  const actor={actor:'甲',show:'联调',run:'action',call:'tool'}
  const guest=(tool:import('../server/sandbox/contract.ts').GuestTool,args:Record<string,unknown>,scope?:import('../server/sandbox/contract.ts').BoxScope)=>
    service.tool({do:'tool',tool,id,args,scope},actor,new AbortController().signal)
  assert.equal((await guest('files',{op:'read',path})).text,'更新\n')
  const {scope}=await guest('environment',{op:'change',directory:'/workspace/实验',variables:[{name:'LY_TEST',value:'branch'}]})
  assert.equal((await guest('terminal',{op:'start',command:'pwd; echo "$LY_TEST"'},scope)).stdout,'/workspace/实验\nbranch\n')
  assert.equal((await guest('environment',{op:'status'})).project,'/workspace')
  const hand=await service.act({...box,do:'tool',tool:'terminal',args:{op:'start',command:'pwd'},scope})
  assert.equal(hand.stdout,'/workspace/实验\n')
  const manual=(await service.act({...box,do:'history'}))[0]
  assert.equal(manual.actor,'手动')
  assert.equal(manual.directory,scope.directory)
  await assert.rejects(guest('environment',{op:'change',directory:'C:/'}),/workspace/)
  await assert.rejects(guest('files',{op:'read',path:'../etc/passwd'}),/相对路径/)
  await assert.rejects(guest('terminal',{op:'list'}),/start/)
  const version=(await guest('files',{op:'read',path})).version
  const competing=await Promise.allSettled(['A','B'].map(text=>guest('write_file',{path,text,version})))
  assert.equal(competing.filter(r=>r.status==='fulfilled').length,1)
  await guest('apply_patch',{patch:'*** Begin Patch\n*** Add File: 甲.txt\n+旧\n*** End Patch'},scope)
  await guest('apply_patch',{patch:'*** Begin Patch\n*** Update File: 甲.txt\n*** Move to: 乙.txt\n@@\n-旧\n+新\n*** End Patch'},scope)
  assert.equal((await service.act({...box,do:'read',path:'实验/乙.txt'})).text,'新\n')
  await guest('apply_patch',{patch:'*** Begin Patch\n*** Delete File: 乙.txt\n*** End Patch'},scope)
  await assert.rejects(guest('files',{op:'read',path:'乙.txt'},scope),/不存在/)
  const command='python3 -m http.server 8100 --bind 127.0.0.1 >/tmp/web.log 2>&1 </dev/null &'
  assert.equal((await guest('terminal',{op:'start',command},scope)).exit,0)
  const page=await guest('http_request',{url:'http://127.0.0.1:8100/'+encodeURIComponent('共用.txt')})
  assert.equal(page.status,200)
  assert.match(page.body,/^[AB]$/)
  const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
  await guest('terminal',{op:'start',command:'echo '+png+' | base64 -d > pixel.png'})
  assert.equal((await guest('view_image',{path:'pixel.png'})).width,1)
  await guest('terminal',{op:'start',command:'echo 更新 > 实验/共用.txt'})
  await service.close()
  const again=sandbox(tmp.path,root)
  await assert.rejects(again.act({...box,do:'exec',command:'pwd'}),/未运行/)
  const log=await again.act({...box,do:'history'})
  const {receipt}=log.find(row=>row.receipt&&!row.actor)
  assert.throws(()=>again.requireRunning(id),/沙箱/)
  assert.equal((await again.act({...box,do:'receipt',receipt})).stdout,b.stdout)
  await again.act({...box,do:'start'})
  assert.equal((await again.act({...box,do:'read',path})).text,'更新\n')
  await again.close()
  console.log('Docker 隔离、跨调用共享、版本冲突、四类补丁、图片、环境切换、Bash、HTTP 回环、停机与恢复通过')
}finally{
  await docker(['rm','-f','-v',cid])
}
