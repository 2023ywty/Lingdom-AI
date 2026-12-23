import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync,mkdtempDisposableSync,utimesSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {runtime} from '../server/entry.ts'
import {webCurrent,webReady} from '../server/build.ts'

test('启动器检查五个网页入口、样式和延迟加载的地图资源',()=>{
  mkdirSync(runtime,{recursive:true})
  using fixture=mkdtempDisposableSync(join(runtime,'build-'))
  const dist=fixture.path
  const write=(name:string,text='x')=>writeFileSync(join(dist,name),text)
  mkdirSync(join(dist,'.vite'))
  write('index.html')
  assert.equal(webReady(dist),false)
  write('.vite/manifest.json',JSON.stringify({'index.html':{file:'index.js',css:['main.css']},'debug.html':{file:'debug.js'},'structure.html':{file:'structure.js'},'theater.html':{file:'theater.js'},'agent.html':{file:'agent.js'},map:{file:'map.js'}}))
  write('index.js')
  write('main.css')
  assert.equal(webReady(dist),false)
  write('map.js')
  write('debug.js')
  assert.equal(webReady(dist),false)
  write('debug.html')
  assert.equal(webReady(dist),false)
  write('structure.html')
  write('structure.js')
  assert.equal(webReady(dist),false)
  write('theater.html')
  write('theater.js')
  assert.equal(webReady(dist),false)
  write('agent.html')
  assert.equal(webReady(dist),false)
  write('agent.js')
  assert.equal(webReady(dist),true)
  write('main.css','')
  assert.equal(webReady(dist),false)
  write('.vite/manifest.json','{')
  assert.equal(webReady(dist),false)
})

test('已有网页资源完整时，嵌套工作台和共用模块的更新仍会使构建过期',()=>{
  mkdirSync(runtime,{recursive:true})
  using fixture=mkdtempDisposableSync(join(runtime,'web-current-'))
  const base=fixture.path
  const write=(name:string,text='x')=>writeFileSync(join(base,name),text)
  for(const dir of ['web/agent/flow','server/theater','engine','dist/.vite'])mkdirSync(join(base,dir),{recursive:true})
  assert.equal(webCurrent(base),false)
  const pages=['index.html','debug.html','structure.html','theater.html','agent.html']
  for(const page of pages)write('dist/'+page)
  write('dist/app.js')
  write('dist/.vite/manifest.json',JSON.stringify(Object.fromEntries(pages.map(page=>[page,{file:'app.js'}]))))
  assert.equal(webCurrent(base),false)
  for(const file of ['web/agent/flow/walk.ts','web/agent/flow/style.css','server/materials.ts','server/usage.ts',
    'server/theater/dialogue.ts','server/theater/office-desks.ts','engine/abilities.json','package.json','package-lock.json'])write(file)
  const built=Date.now()/1000+60
  const stamp=(file:string,time:number)=>utimesSync(join(base,file),time,time)
  stamp('dist/index.html',built)
  assert.ok(webCurrent(base))
  for(const file of ['web/agent/flow/walk.ts','web/agent/flow/style.css','web/agent/flow','server/theater/dialogue.ts',
    'server/theater/office-desks.ts','engine/abilities.json','package-lock.json']){
    stamp(file,built+30)
    assert.equal(webCurrent(base),false,file)
    stamp(file,built-30)
    assert.ok(webCurrent(base),file)
  }
  write('dist/app.js','')
  assert.equal(webCurrent(base),false)
})
