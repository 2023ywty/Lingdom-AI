import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chmodSync,mkdtempDisposableSync,writeFileSync,existsSync,readFileSync,symlinkSync,mkdirSync,readdirSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {project} from '../server/project.ts'
import {planPatch,commitPatch} from '../server/patch.ts'

const plan=(directory:string,body:string)=>planPatch(project(directory),{patch:'*** Begin Patch\n'+body+'\n*** End Patch'},new AbortController().signal)
const read=(dir:string,path:string)=>readFileSync(join(dir,path),'utf8')

test('Core 预览与实际多文件差异一致，保留中文和换行，旧预览不能重放',async()=>{
  using tmp=mkdtempDisposableSync(join(tmpdir(),'ly-patch-'))
  const dir=tmp.path
  for(const file of ['a','b','c'])writeFileSync(join(dir,file),'甲\r\n乙\r\n')
  const patch=await plan(dir,'*** Update File: a\n@@\n-乙\n+丙\n*** Add File: 新/一\n+内容\n*** Delete File: b\n*** Update File: c\n*** Move to: 新/二\n@@\n-甲\n+丁')
  assert.equal(patch.preview.changes.length,4)
  assert.deepEqual(readdirSync(dir),['a','b','c'])
  assert.match(patch.preview.changes[0].diff,/\+丙/)
  assert.throws(()=>commitPatch(patch,'old'),/重新预览/)
  assert.equal(read(dir,'a'),'甲\r\n乙\r\n')
  const receipt=commitPatch(patch,patch.preview.version)
  assert.equal(receipt.changes.length,4)
  assert.equal(read(dir,'a'),'甲\r\n丙\r\n')
  assert.equal(read(dir,'新/一'),'内容\n')
  assert.equal(read(dir,'新/二'),'丁\r\n乙\r\n')
  assert.equal(existsSync(join(dir,'b')),false)
  assert.equal(existsSync(join(dir,'c')),false)
  assert.throws(()=>commitPatch(patch,patch.preview.version))
})

test('上下文失败、重复路径、越界和确认期间改动，都保留原项目',async()=>{
  using tmp=mkdtempDisposableSync(join(tmpdir(),'ly-patch-'))
  const dir=join(tmp.path,'workspace')
  mkdirSync(dir)
  writeFileSync(join(dir,'a'),'原行\n')
  symlinkSync(tmp.path,join(dir,'out'),'junction')
  const add='*** Add File: new\n+x\n'
  for(const fail of ['*** Update File: a\n@@\n-错误\n+y','*** Add File: a\n+y','*** Delete File: ../a',
    '*** Add File: out/x\n+坏','*** Add File: NEW\n+y','*** Update File: a\n*** Move to: ../b\n@@\n-原行\n+新行']){
    await assert.rejects(plan(dir,add+fail))
    assert.equal(existsSync(join(dir,'new')),false)
    assert.equal(read(dir,'a'),'原行\n')
  }
  const patch=await plan(dir,add+'*** Delete File: a')
  writeFileSync(join(dir,'a'),'外部改动')
  assert.throws(()=>commitPatch(patch,patch.preview.version),/已变化/)
  assert.equal(read(dir,'a'),'外部改动')
  assert.equal(existsSync(join(dir,'new')),false)
})

test('提交时最后一个文件被设为只读，恢复先前写入并移除新建目录',async()=>{
  using tmp=mkdtempDisposableSync(join(tmpdir(),'ly-patch-'))
  const dir=tmp.path
  writeFileSync(join(dir,'a'),'before\n')
  const c=join(dir,'c')
  writeFileSync(c,'last\n')
  const patch=await plan(dir,'*** Update File: a\n@@\n-before\n+after\n*** Add File: sub/b\n+b\n*** Update File: c\n@@\n-last\n+new\n')
  chmodSync(c,0o444)
  try{assert.throws(()=>commitPatch(patch,patch.preview.version),/先前改动已撤回/)}
  finally{chmodSync(c,0o666)}
  assert.deepEqual(readdirSync(dir),['a','c'])
  assert.equal(read(dir,'c'),'last\n')
  assert.equal(read(dir,'a'),'before\n')
})

test('文件和父目录发生冲突时预览即拒绝，不依赖提交后撤回',async()=>{
  using tmp=mkdtempDisposableSync(join(tmpdir(),'ly-reserve-'))
  const a='*** Add File: sub/B\n+b',b='*** Add File: sub/b/c\n+c'
  for(const body of [a+'\n'+b,b+'\n'+a])await assert.rejects(plan(tmp.path,body),/父目录/)
  assert.deepEqual(readdirSync(tmp.path),[])
})

test('预览未改变的文件也要在批准时核对原始版本',async()=>{
  using tmp=mkdtempDisposableSync(join(tmpdir(),'ly-noop-'))
  const path=join(tmp.path,'a')
  writeFileSync(path,'a\n')
  const patch=await plan(tmp.path,'*** Update File: a\n@@\n-a\n+a\n*** Add File: b\n+b')
  writeFileSync(path,'外部改变')
  assert.throws(()=>commitPatch(patch,patch.preview.version),/变化/)
  assert.deepEqual(readdirSync(tmp.path),['a'])
})
