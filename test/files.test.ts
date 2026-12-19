import {test} from 'node:test'
import assert from 'node:assert/strict'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {linkSync,readFileSync,readdirSync,symlinkSync,mkdtempDisposableSync,mkdirSync,writeFileSync,renameSync} from 'node:fs'
import {files,type FileArgs} from '../server/files.ts'
import {project,writeText} from '../server/project.ts'
import {root,data,core} from '../server/entry.ts'

const ask=(dir:string,a:FileArgs)=>files(project(dir),a,new AbortController().signal)

test('项目读写、分页、过期版本和查找',async()=>{
  using temp=mkdtempDisposableSync(join(tmpdir(),'ly-fs-'))
  const dir=temp.path,p=project(dir),path='资料/来信.md',file=join(dir,path)
  mkdirSync(join(dir,'资料'))
  const text='文'.repeat(16383)+'🌿\n水稻'
  const created=writeText(p,{path,text})
  assert.ok(created.created)
  assert.throws(()=>writeText(p,{path,text:'x'}),/版本/)
  const first=await ask(dir,{op:'read',path})
  assert.ok('text' in first&&first.offset)
  await assert.rejects(ask(dir,{op:'read',path,offset:16384}),/字符中间/)
  const next=await ask(dir,{op:'read',path,offset:first.offset})
  assert.ok('text' in next)
  assert.equal(first.text!+next.text,text)
  assert.equal(first.version,created.version)
  assert.deepEqual(await ask(dir,{op:'list'}),{path:'.',entries:[{name:'资料',kind:'directory'}],offset:undefined})
  assert.match(JSON.stringify(await ask(dir,{op:'stat',path})),/file/)
  assert.match(JSON.stringify(await ask(dir,{op:'search',query:'水稻'})),/"line":2/)
  assert.match(JSON.stringify(await ask(dir,{op:'search',query:'来信'})),/来信\.md/)
  const updated=writeText(p,{path,text:'改动',version:first.version})
  assert.equal(updated.previous,created.version)
  assert.equal(readFileSync(file,'utf8'),'改动')
  writeFileSync(file,'外部修改')
  assert.throws(()=>writeText(p,{path,text:'覆盖',version:updated.version}),/版本/)
  assert.equal(readFileSync(file,'utf8'),'外部修改')
  assert.deepEqual(readdirSync(join(dir,'资料')),['来信.md'])
})

test('拒绝目录外文件、别名、设备、链接、二进制与已替换的项目',async()=>{
  using temp=mkdtempDisposableSync(join(tmpdir(),'ly-boundary-'))
  const dir=join(temp.path,'项目'),out=join(temp.path,'外部')
  mkdirSync(dir);mkdirSync(out)
  const p=project(dir)
  for(const d of [root,data,core,'.',join(root,'..')])assert.throws(()=>project(d))
  writeFileSync(join(out,'x'),'留存')
  symlinkSync(out,join(dir,'ref'),'junction')
  linkSync(join(out,'x'),join(dir,'alias'))
  writeFileSync(join(dir,'binary'),Buffer.from([0,0xff]))
  for(const path of ['../外部/x','..\\外部\\x','a:stream','con.txt','ref/x','alias','binary',join(out,'x')]){
    await assert.rejects(ask(dir,{op:'read',path}))
    assert.throws(()=>writeText(p,{path,text:'x'}))
  }
  assert.doesNotMatch(JSON.stringify(await ask(dir,{op:'search',query:'留存'})),/留存/)
  assert.equal(readFileSync(join(out,'x'),'utf8'),'留存')
  renameSync(dir,dir+'-old');mkdirSync(dir)
  assert.throws(()=>writeText(p,{path:'x',text:'x'}),/替换/)
})

test('一次监听收到变化、到时、撤销和剩余预算',async()=>{
  using temp=mkdtempDisposableSync(join(tmpdir(),'ly-watch-'))
  const dir=temp.path,p=project(dir),a={op:'watch' as const,ms:2000}
  const pending=ask(dir,a)
  writeFileSync(join(dir,'change.txt'),'1')
  assert.match(JSON.stringify(await pending),/change\.txt/)
  assert.match(JSON.stringify(await ask(dir,{...a,ms:25})),/timeout/)
  const controller=new AbortController()
  await assert.rejects(files(p,a,controller.signal,Date.now()+1),/监听时长/)
  const second=files(p,a,controller.signal)
  controller.abort()
  await assert.rejects(second,/abort/i)
})

test('搜索让出执行权期间目录被换掉，不返回替换目录的数据',async()=>{
  using tmp=mkdtempDisposableSync(join(tmpdir(),'ly-swap-'))
  const dir=join(tmp.path,'project')
  mkdirSync(dir)
  writeFileSync(join(dir,'text'),'original')
  const p=project(dir)
  const result=files(p,{op:'search',query:'replacement'},new AbortController().signal)
  renameSync(dir,dir+'-old')
  mkdirSync(dir)
  writeFileSync(join(dir,'text'),'replacement')
  await assert.rejects(result,/替换/)
})
