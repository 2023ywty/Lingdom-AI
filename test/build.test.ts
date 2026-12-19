import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync,mkdtempDisposableSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {runtime} from '../server/entry.ts'
import {webReady} from '../server/build.ts'

test('启动器检查四个网页入口、样式和延迟加载的地图资源',()=>{
  mkdirSync(runtime,{recursive:true})
  using fixture=mkdtempDisposableSync(join(runtime,'build-'))
  const dist=fixture.path
  const write=(name:string,text='x')=>writeFileSync(join(dist,name),text)
  mkdirSync(join(dist,'.vite'))
  write('index.html')
  assert.equal(webReady(dist),false)
  write('.vite/manifest.json',JSON.stringify({'index.html':{file:'index.js',css:['main.css']},'debug.html':{file:'debug.js'},'structure.html':{file:'structure.js'},'theater.html':{file:'theater.js'},map:{file:'map.js'}}))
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
  assert.equal(webReady(dist),true)
  write('main.css','')
  assert.equal(webReady(dist),false)
  write('.vite/manifest.json','{')
  assert.equal(webReady(dist),false)
})
