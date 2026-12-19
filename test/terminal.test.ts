import assert from 'node:assert/strict'
import {stripVTControlCharacters} from 'node:util'
import {test} from 'node:test'
import {join} from 'node:path'
import {mkdtempDisposableSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {setTimeout as delay} from 'node:timers/promises'
import {terminals,type TerminalArgs} from '../server/terminal.ts'
import {project} from '../server/project.ts'

function fixture(){
  const dir=mkdtempDisposableSync(join(tmpdir(),'ly-term-'))
  const api=terminals(dir.path)
  async function call(args:TerminalArgs){
    const result=await api.execute(args,new AbortController().signal,project(dir.path))
    if('sessions' in result)throw Error('需要进程回执')
    return {...result,text:result.output.map(c=>c.text).join('')}
  }
  return {call,api,path:dir.path,async [Symbol.asyncDispose](){await api.close()
    // Windows may release the working directory shortly after the last process handle.
    for(let i=0;;i++){
      try{dir[Symbol.dispose]();break}
      catch(e:any){if(i>=8||!['EBUSY','EPERM'].includes(e.code))throw e;await delay(80)}
    }}}
}
for(const tty of [false,true])test('真实输入与中文、退出码 · '+(tty?'ConPTY':'管道'),async()=>{
  await using t=fixture()
  const start=await t.call({op:'start',command:'Write-Output "ready"; $s=[Console]::ReadLine(); [Console]::Error.WriteLine("E"); Write-Output ("got:"+$s); exit 7',tty,waitMs:400})
  assert.ok(start.running,start.error)
  const r=await t.call({op:'write',id:start.id,text:'本机交互\n',offset:0,waitMs:4500})
  assert.match(r.text,/got:本机交互/)
  assert.equal(r.running,false)
  assert.equal(r.code,7)
  assert.equal(r.drained,true)
  if(!tty)assert.ok(r.output.some(x=>x.stream==='stderr'&&x.text.includes('E')))
  assert.match(readFileSync(join(t.path,'终端',start.id+'.jsonl'),'utf8'),/本机交互/)
})
test('等待中的 read 遇到新输出立即返回，进程仍可继续输入',async()=>{
  await using t=fixture()
  const {id}=await t.call({op:'start',command:'[Console]::WriteLine("READY"); [Console]::ReadLine()',waitMs:0})
  const page=await t.api.execute({op:'read',id,waitMs:30000},AbortSignal.timeout(6000))
  assert.ok('output' in page&&page.running)
  assert.match(page.output.map(c=>c.text).join(''),/READY/)
  const done=await t.call({op:'write',id,text:'OK\n',offset:page.next,waitMs:5000})
  assert.match(done.text,/OK/)
  assert.equal(done.code,0)
})
test('管道 EOF、分页、输出溢出以及无效控制',async()=>{
  await using t=fixture()
  await assert.rejects(t.call({op:'start',command:'Get-Location',offset:2}),/起始位置/)
  assert.equal(t.api.running(),0)
  const start=await t.call({op:'start',command:'$s=[Console]::In.ReadToEnd(); [Console]::Write(("a"*300000)+$s+"END")',waitMs:0})
  await t.call({op:'write',id:start.id,text:'数据',waitMs:0})
  const r=await t.call({op:'close',id:start.id,waitMs:5000,limit:7,offset:0})
  assert.equal(r.code,0,r.error)
  assert.ok(r.more&&r.lost>0)
  assert.equal(r.text,'aaaaaaa')
  const tail=await t.call({op:'read',id:r.id,offset:300000})
  assert.equal(tail.text,'数据END')
  assert.equal(tail.next,300005)
  await assert.rejects(t.call({op:'read',id:r.id,offset:-1}),/分页/)
  await assert.rejects(t.call({op:'stop',id:'unknown'}),/找不到/)
  await assert.rejects(t.call({op:'write',id:r.id,text:'x'}),/结束/)
})
for(const action of ['stop','shutdown','exit'])test('进程树释放 · '+action,async()=>{
  await using t=fixture()
  const command='$child=Start-Process -FilePath "$PSHOME\\powershell.exe" -ArgumentList "-NoProfile","-Command","Start-Sleep -Seconds 60" -WindowStyle Hidden -PassThru; Write-Output $child.Id'+(action==='exit'?'':'\nStart-Sleep -Seconds 60')
  let r=await t.call({op:'start',command,waitMs:700,tty:action==='shutdown'})
  for(let i=0;i<25&&r.running&&!/\d+/.test(stripVTControlCharacters(r.text));i++){
    await delay(80);r=await t.call({op:'read',id:r.id})
  }
  const pid=Number(stripVTControlCharacters(r.text).trim())
  assert.ok(pid>0,r.error||r.text)
  if(action!=='exit')process.kill(pid,0)
  if(action==='stop')await t.call({op:'stop',id:r.id})
  if(action==='shutdown')await t.api.close()
  for(let i=0;i<30;i++){
    try{process.kill(pid,0)}catch{break}
    await delay(100)
  }
  assert.throws(()=>process.kill(pid,0),{code:'ESRCH'})
  assert.equal(t.api.running(),0)
})
