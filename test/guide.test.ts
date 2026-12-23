import {test} from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,readFileSync} from 'node:fs'

const file=(path:string)=>new URL('../'+path,import.meta.url)
const read=(path:string)=>readFileSync(file(path),'utf8')
const guide=read('server/README.md')
const names=(text:string,pattern:RegExp)=>Array.from(text.matchAll(pattern),m=>m[1]).sort()

test('使用说明中的请求路径与操作表覆盖本机服务',()=>{
  const routes=names(read('server/host.ts'),/['"](\/(?:health|api\/[a-z0-9_-]+))['"]/g)
  const doc=names(guide,/^\| (?:GET|POST) (\/[^? ]+)/gm)
  assert.ok(routes.length)
  assert.deepEqual(doc,[...new Set(routes)])
  const actions=read('server/actions.ts')
  const ops=names(actions,/case\s+['"]([a-z_]+)['"]:/g)
  assert.ok(ops.length)
  assert.deepEqual(ops,names(actions,/\bop:\s*['"]([a-z_]+)['"]/g))
  assert.deepEqual(ops,names(guide.split('### 操作与字段')[1],/^\| `([a-z_]+)` \|/gm))
})

test('小剧场操作表覆盖场次和剧场命令',()=>{
  const table=guide.split('| do | 其余字段 | 结果 |')[1].split(/\r?\n\r?\n/)[0]
  const commands=names(table,/^\| ([a-z、]+) \|/gm).flatMap(v=>v.split('、')).sort()
  const impl=read('server/theater/index.ts')+read('server/theater/session.ts').split('switch(input.do)')[1]
  assert.deepEqual(commands,names(impl,/(?:case |cmd\.do===)'([a-z]+)'/g))
})

test('说明里的模型工具与构思技能覆盖本机声明',()=>{
  const selector=read('engine/select_context.rs')
  const modules=names(read('engine/tools.rs'),/\b([a-z_]+)::TOOL\b/g)
  const tools=modules.map(m=>{
    const name=read('engine/'+m+'.rs').match(/const NAME: &str = "([a-z_]+)";/)?.[1]
    assert.ok(name,m+' 缺少工具名称')
    return name
  }).sort()
  assert.deepEqual(tools,names(guide.split('## 运行')[0],/^\| `([a-z_]+)` \|/gm))
  const {native,groups,ops}=JSON.parse(read('engine/abilities.json'))
  assert.deepEqual(Object.values(native).flat().sort(),tools)
  const all=[...tools,...Object.keys(ops)]
  assert.equal(new Set(all).size,all.length)
  for(const [name,op] of Object.entries<any>(ops)){
    assert.ok(groups[op.group]&&op.title&&op.description&&op.parameters,name)
    assert.ok(guide.split('## 运行')[0].includes('`'+op.group+'.'+name+'`'),name+' 缺少操作说明')
  }
  const values=selector.match(/"enum"\s*:\s*(\[[^\]]+\])/)?.[1]
  assert.ok(values)
  const skill=read('.agents/skills/select-context/SKILL.md')
  for(const op of JSON.parse(values))assert.ok(skill.includes('`'+op+'`'),op+' 缺少操作说明')
})

test('使用说明的本地链接和章节入口可打开',()=>{
  for(const [,href] of guide.replace(/`[^`\n]*`/g,"").matchAll(/\]\(([^)]+)\)/g)){
    if(/^https?:/.test(href))continue
    const [path,anchor]=href.split('#')
    const target=new URL(path||'README.md',file('server/README.md'))
    assert.ok(existsSync(target),href)
    if(anchor)assert.ok(readFileSync(target,'utf8').split(/\r?\n/).some(line=>line.replace(/^#+ /,'')===anchor),href)
  }
})
