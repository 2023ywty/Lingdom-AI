import assert from 'node:assert/strict'
import test from 'node:test'
import {existsSync,readFileSync,statSync} from 'node:fs'
import {join} from 'node:path'
import {designTools,type ToolBook,type ToolSetup} from '../server/design-tools.ts'
import {binary,core,root} from '../server/entry.ts'
import {modelCatalog,presets} from '../server/store.ts'
import {assemble,begin,step} from '../web/agent/plan.ts'

// Only Core's offline encoder runs. No spirits, files or scenes are created.
const exe=join(core,binary)
const skip=!existsSync(exe)||[join(core,'subscription.rs'),join(root,'engine/tools.rs')].some(f=>existsSync(f)&&statSync(f).mtimeMs>statSync(exe).mtimeMs)
  ?'需编译支持 --preview-tools 的 Core':!existsSync(modelCatalog)?'缺少本地模型目录':false
const store={names:()=>['羽灵','甲'],manual:()=>['羽灵'],receiveModel:()=>presets[0],
  receiveTools:()=>({notify:'off',request_input:'confirm'} as const)}
const scenes={toolScene(id:string){
  assert.equal(id,'现场')
  return {people:['公开','甲·1','甲·1/查阅'],dialogue:undefined,office:false,sandbox:true}
}}
const book=(setup:ToolSetup)=>designTools(store,scenes,setup)
test('工作台 · 场内继承按新环境替换首声明，保留可继承项并更新描述',{skip},async()=>{
  const start=await book({workspace:true,modes:{files:'deferred',terminal:'deferred'}})
  const stage=await book({setting:'native',workspace:true})
  const p=begin('原点','自我','')
  Object.assign(p.steps[0],{call:'ability.load',args:'{"能力":["files","terminal","http_request"]}'})
  p.steps.push({...step('next',0),answer:'完成'}, {...step('wake',1),setup:{setting:'native'},inheritStage:true},
    {...step('wake',0),setup:{setting:'native'},inheritStage:true})
  const [,,wake,unfinished]=assemble(p,s=>s.setting?stage:start)
  assert.deepEqual(wake.request.input[0],stage.initial)
  assert.deepEqual(wake.request.keys.filter(k=>k.startsWith('tool/')),['tool/http_request'])
  assert.deepEqual(wake.request.input[1],stage.members.http_request)
  assert.notDeepEqual(wake.request.input[1],start.members.http_request)
  assert.ok(wake.tools.includes('network.http_request'))
  assert.ok(wake.tools.includes('scene.stage_action'))
  assert.ok(!wake.tools.includes('scene.speak'))
  assert.match(unfinished.warnings.join(),/母行动必须已结束/)
})
function choices(b:ToolBook,tool:string,field='op'){
  const schema=b.members[tool].tools[0].tools[0].parameters as {properties:Record<string,{enum:string[]}>}
  return schema.properties[field].enum
}

test('工作台 · 查时实录的首份声明和随后加载的时钟声明与 Core 逐项一致',{skip},async()=>{
  const {requests}=JSON.parse(readFileSync(join(root,'test/fixtures/clock.json'),'utf8'))
  const b=await book({modes:{terminal:'off',environment:'off',web_search:'off',notify:'off',request_input:'off',http_request:'off'}})
  assert.deepEqual(b.initial,requests[0].input[0])
  assert.deepEqual(b.members.clock_now,requests[1].input[requests[1].keys.indexOf('tool/clock_now')])
  assert.equal(b.access.clock_now,'deferred')
  assert.equal(b.attach,undefined)
})

test('工作台 · 首次接入沿用显式关闭与按需设置，读图和补丁随各自文件组',{skip},async()=>{
  const b=await book({modes:{files:'off',write_file:'deferred'}})
  assert.equal(b.access.files,'off')
  assert.equal(b.access.write_file,'off')
  assert.deepEqual(Object.keys(b.attach!.members).sort(),['apply_patch','write_file'])
  assert.equal(b.attach!.access.apply_patch,'deferred')
  const local=await book({workspace:true})
  assert.equal(local.access.files,'initial')
  assert.equal(local.access.view_image,local.vision?'initial':'off')
  assert.equal(local.attach,undefined)
  await assert.rejects(book({modes:{files:'initial'}}),/工作目录/)
  await assert.rejects(book({workspace:true,modes:{apply_patch:'off'}}),/补丁/)
})

test('工作台 · 默认模板不可寄信，普通灵名单去重，自动收信采用实际渠道设置',{skip},async()=>{
  await assert.rejects(book({modes:{send_letter:'initial'}}),/不能寄信/)
  await assert.rejects(book({setting:'spirit',names:['羽灵']}),/自主行动/)
  const b=await book({setting:'spirit',names:['乙','甲']})
  assert.deepEqual(choices(b,'send_letter','to'),['乙','甲','羽灵'])
  const incoming=await book({setting:'receive'})
  assert.equal(incoming.access.notify,'off')
  assert.equal(incoming.access.request_input,'deferred')
  assert.match(incoming.members.select_context.tools[0].tools[0].description,/来信链接/)
  await assert.rejects(book({setting:'wake',modes:{terminal:'off'}}))
})

test('工作台 · 对话、办公室和场内地址使用各自声明，沙箱工具与本机区分',{skip},async()=>{
  const native=await book({setting:'native'}),speak=await book({setting:'speak'})
  assert.deepEqual(choices(native,'stage_action'),['observe','settings','silence'])
  assert.deepEqual(choices(speak,'stage_action'),['observe','settings'])
  assert.equal(native.access.speak,'off')
  assert.equal(speak.access.speak,'initial')
  for(const b of [native,speak])assert.equal(b.access.send_letter,'off')
  const office=await book({setting:'office'})
  assert.ok(choices(office,'stage_action').includes('act'))
  assert.deepEqual(choices(office,'send_letter','to'),['公开','甲','乙','丙','丁'])
  const ready=await book({setting:'stage',names:['甲','甲']})
  assert.deepEqual(choices(ready,'send_letter','to'),['公开','甲·1','甲·2'])
  const live=await book({setting:'show',show:'现场'})
  assert.deepEqual(choices(live,'send_letter','to'),scenes.toolScene('现场').people)
  assert.deepEqual(choices(live,'terminal'),['start'])
  assert.equal(live.access.files,'initial')
  assert.notDeepEqual(choices(live,'terminal'),choices(ready,'terminal'))
  assert.notDeepEqual(live.members.http_request,ready.members.http_request)
})
