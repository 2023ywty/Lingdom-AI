import test from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {mkdirSync,mkdtempDisposableSync,writeFileSync,renameSync,readdirSync,symlinkSync} from 'node:fs'
import {root,runtime} from '../server/entry.ts'
import {outline,readPart,links,excerpts} from '../server/structure.ts'
import {storage} from '../server/store.ts'
import {theater} from '../server/theater/index.ts'
import {query} from '../server/host.ts'

test('结构页只读默认灵的真实目录，包含空目录和原点链接，初始化文件为空',()=>{
  mkdirSync(runtime,{recursive:true})
  using fixture=mkdtempDisposableSync(join(runtime,'atlas-'))
  const store=storage(fixture.path,root)
  const before=readdirSync(join(root,'灵/默认'),{recursive:true})
  const data=store.structure('默认')
  const nodes=data.items.map(i=>i.path)
  assert.ok(nodes.includes('思维/启蒙/思考'))
  assert.ok(nodes.includes('思维/启蒙/脑海.json'))
  assert.equal(JSON.parse(store.part('默认','思维/启蒙/脑海.json')),null)
  assert.equal(store.part('默认','意象/意象.md'),'')
  for(const word of ['记忆','念头'])assert.ok(!nodes.includes(word)&&!nodes.includes(word+'.md'))
  for(const word of ['关系','能力','造物'])assert.ok(data.items.some(i=>i.dir&&i.path===word)&&!nodes.includes(word+'.md'))
  assert.ok(!nodes.some(p=>p.includes('.gitkeep')))
  const refs=data.items.find(i=>i.path==='原点.md')!.links
  assert.ok(refs.some(l=>l.target==='意象/初始意象.md'))
  assert.ok(refs.every(l=>nodes.includes(l.target)))
  const doc=query(store,undefined,'/api/structure','默认','',[],'意象/初始意象.md')
  assert.match(String(doc),/脑海/)
  assert.throws(()=>store.structure('..'))
  assert.deepEqual(readdirSync(join(root,'灵/默认'),{recursive:true}),before)
  for(const [key,item] of Object.entries(excerpts(root)))assert.ok(item.line&&item.text,key)
})

test('从同名的不同场次分支只读查看原件，不能混用角色和场次，也不跟随替换过的目录',async()=>{
  using fixture=mkdtempDisposableSync(join(runtime,'atlas-stage-'))
  const store=storage(fixture.path,root)
  const stage=theater(store,'')
  try{
    const first=stage.act({op:'theater',do:'office'})
    const next=stage.act({op:'theater',do:'office'})
    const [{cast}]=stage.branches().filter(s=>s.id===first)
    const white=cast[0],other=cast[1]
    const home=join(fixture.path,'小剧场','场次',first,'分支',white.id)
    const before=readdirSync(home,{recursive:true})
    const data=stage.structure(first,white.id,white.name)
    assert.ok(typeof data==='object'&&data.items.some(i=>i.path==='原点.md'))
    assert.ok(String(stage.structure(first,white.id,white.name,'原点.md')).includes(white.name))
    assert.deepEqual(readdirSync(home,{recursive:true}),before)
    assert.equal(stage.busy(),false)
    assert.throws(()=>stage.structure(next,white.id,white.name))
    assert.throws(()=>stage.structure(first,white.id,other.name))
    assert.throws(()=>stage.structure(first,white.id,white.name,'../原点.md'))
    assert.throws(()=>stage.structure('..',white.id,white.name))
    assert.throws(()=>stage.structure(first,'..',white.name))
    const actual=join(home,'灵')
    const moved=join(home,'离线原件')
    renameSync(actual,moved)
    symlinkSync(moved,actual,'junction')
    assert.throws(()=>stage.structure(first,white.id,white.name,'原点.md'),/分支目录无效/)
  }finally{await stage.close()}
})

test('仅允许选中灵的 Markdown 与 JSON，跳过链接目录、外部路径和占位文件',()=>{
  mkdirSync(runtime,{recursive:true})
  using fixture=mkdtempDisposableSync(join(runtime,'atlas-'))
  const home=join(fixture.path,'甲'),other=join(fixture.path,'乙')
  for(const dir of [home,other]){
    mkdirSync(dir)
    writeFileSync(join(dir,'原点.md'),dir)
  }
  symlinkSync(other,join(home,'外部'),'junction')
  writeFileSync(join(home,'.private.md'),'x')
  assert.deepEqual(outline(home).map(i=>i.path),['原点.md'])
  assert.equal(readPart(home,'原点.md'),home)
  for(const path of ['../乙/原点.md','外部/原点.md','.private.md','原点.md:xxx.json','/原点.md','..\\乙\\原点.md','原点.txt'])
    assert.throws(()=>readPart(home,path),path)
  assert.deepEqual(links('意象/一.md','[甲](../原点.md) [乙](../../乙/原点.md) [外](https://example.com)').map(l=>l.target),['原点.md'])
})
