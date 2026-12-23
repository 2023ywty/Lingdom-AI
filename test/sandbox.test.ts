import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {existsSync,linkSync,mkdirSync,mkdtempDisposableSync,readFileSync,renameSync,symlinkSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {dirname,join} from 'node:path'
import {seed} from '../server/sandbox/source.ts'
import type {BoxChange} from '../server/sandbox/contract.ts'

// Exercise the guest protocol in a fresh working directory, without Docker or a model.
function guest(cwd:string,request:object){
  const proc=spawnSync(process.execPath,[join(import.meta.dirname,'../server/sandbox/guest.mjs')],{
    cwd,input:JSON.stringify(request),encoding:'utf8',timeout:5000,windowsHide:true
  })
  if(proc.error)throw proc.error
  assert.ok(proc.stdout,proc.stderr)
  const result=JSON.parse(proc.stdout)
  if(result.error)throw Error(result.error)
  assert.equal(proc.status,0,proc.stderr)
  return result.value
}

test('沙箱副本带入工作树与设计记录，排除主机私有数据、凭据和外部链接',()=>{
  using temp=mkdtempDisposableSync(join(tmpdir(),'ly-seed-'))
  const root=join(temp.path,'工程')
  function add(path:string,text=''){
    const file=join(root,path)
    mkdirSync(dirname(file),{recursive:true})
    writeFileSync(file,text)
  }
  for(const path of ['README.md','package.json','package-lock.json','tsconfig.json','.agents/skills/select-context/SKILL.md',
    'server/index.ts','web/index.html','test/demo.ts','域/默认/域.md','灵/默认/原点.md','设计记录/域的结构.md'])add(path)
  const text='本次尚未提交的改动'
  add('engine/step.rs',text)
  const examples=['clock.json','dialogue.json']
  for(const name of examples)add('test/fixtures/'+name,'{}')
  const secret='仅限主机'
  for(const path of ['.runtime/配对.md','.git/历史.md','灵/甲/自我.md','设计记录/Core/证据/实录.md',
    'server/.env','server/access.json','server/core.key','test/fixtures/private.json','web/node_modules/foo/index.ts'])add(path,secret)
  linkSync(join(root,'server/core.key'),join(root,'web/alias.ts'))
  const {files,baseline,bytes}=seed(root)
  const path='灵域/engine/step.rs'
  assert.ok(files.some(f=>f.path==='设计记录/域的结构.md'))
  assert.equal(files.find(f=>f.path===path)?.data,Buffer.from(text).toString('base64'))
  assert.equal(baseline.find(f=>f.path===path)?.hash,createHash('sha256').update(text).digest('hex'))
  assert.deepEqual(files.map(f=>f.path).filter(p=>p.startsWith('灵域/test/fixtures/')).sort(),
    examples.map(name=>'灵域/test/fixtures/'+name))
  assert.equal(bytes,Buffer.byteLength(text)+examples.length*Buffer.byteLength('{}'))
  const work=join(temp.path,'副本')
  mkdirSync(work)
  assert.equal(guest(work,{do:'seed',files}),files.length)
  const changes=():BoxChange[]=>guest(work,{do:'changes',baseline})
  assert.deepEqual(changes(),[])
  writeFileSync(join(work,path),'变化')
  renameSync(join(work,'灵域/README.md'),join(work,'造物/新.md'))
  assert.deepEqual(changes().map(c=>[c.path,c.kind]).sort(),[
    ['灵域/README.md','deleted'],[path,'changed'],['造物/新.md','added']
  ].sort())
  assert.equal(readFileSync(join(root,'engine/step.rs'),'utf8'),text)
  symlinkSync(join(root,'.runtime'),join(root,'server/ref'),'junction')
  assert.throws(()=>seed(root),/链接/)
})

test('两次独立访问读到同一份源码，写入保留 UTF-8 和换行，旧版本不能覆盖',()=>{
  using dir=mkdtempDisposableSync(join(tmpdir(),'ly-guest-'))
  const path='实验/甲 乙/草稿.md',text='第一行🌱\r\n第二行'
  const create={do:'write',path,text}
  const first=guest(dir.path,create)
  assert.deepEqual(guest(dir.path,{do:'read',path}),first)
  assert.equal(first.text,text)
  assert.ok(first.version)
  assert.deepEqual(guest(dir.path,{do:'files',path:'实验/甲 乙'}),[{path,dir:false,bytes:Buffer.byteLength(text)}])
  assert.throws(()=>guest(dir.path,{...create,text:'覆盖'}),/版本|已存在/)
  const second=guest(dir.path,{...create,version:first.version,text:'乙已更新'})
  assert.notEqual(second.version,first.version)
  assert.throws(()=>guest(dir.path,{...create,version:first.version}),/版本/)
  assert.equal(readFileSync(join(dir.path,path),'utf8'),'乙已更新')
})

test('沙箱文件操作拒绝越界、目录链接与二进制文本读取',()=>{
  using dir=mkdtempDisposableSync(join(tmpdir(),'ly-guest-'))
  const cwd=join(dir.path,'工作区'),outside=join(dir.path,'场外')
  mkdirSync(cwd);mkdirSync(outside)
  writeFileSync(join(outside,'x'),'原文')
  symlinkSync(outside,join(cwd,'ref'),'junction')
  for(const path of ['../场外','ref',outside]){
    assert.throws(()=>guest(cwd,{do:'files',path}))
    assert.throws(()=>guest(cwd,{do:'read',path:path+'/x'}))
    assert.throws(()=>guest(cwd,{do:'write',path:path+'/y',text:'写入'}))
  }
  assert.equal(existsSync(join(outside,'y')),false)
  writeFileSync(join(cwd,'binary'),Buffer.from([0,1,0xff]))
  assert.throws(()=>guest(cwd,{do:'read',path:'binary'}))
})
