import test from 'node:test'
import assert from 'node:assert/strict'
import {hash,randomUUIDv7 as uuid} from 'node:crypto'
import {existsSync,mkdtempDisposableSync,readdirSync,readFileSync,renameSync,statSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {binary,core,root} from '../server/entry.ts'
import {groupMaterials} from '../server/materials.ts'
import {modelCatalog,presets,storage} from '../server/store.ts'
import type {OpeningSeat} from '../server/theater/contract.ts'
import {branchRoot} from '../server/theater/ensemble.ts'
import {theater} from '../server/theater/index.ts'

// Run the compiled offline assembler when present. This test never builds Core or initializes a client.
const exe=join(core,binary)
const skip=!existsSync(exe)||[join(core,'subscription.rs'),join(root,'engine/initial.rs')].some(f=>existsSync(f)&&statSync(f).mtimeMs>statSync(exe).mtimeMs)
  ?'需编译支持 --preview-opening 的 Core':!existsSync(modelCatalog)?'缺少本地模型目录':false

function snapshot(dir:string){
  return readdirSync(dir,{recursive:true}).sort().map(path=>{
    const file=join(dir,path),info=statSync(file,{bigint:true})
    return info.isDirectory()?[path]:[path,info.mtimeNs,hash('sha256',readFileSync(file))]
  })
}
function request(seat:OpeningSeat){
  assert.ok(seat.request,seat.error)
  return seat.request
}
function setup(path:string){
  const base=storage(path,root),box={id:uuid(),name:'离线共享副本'}
  base.boxes.binding=id=>{assert.equal(id,box.id);return box}
  base.boxes.requireRunning=()=>assert.fail('预览不能依赖运行中的 Docker')
  const stage=theater(base,core,()=>assert.fail('预览不能启动推理进程'))
  const system='PREVIEW-SYSTEM',scene='PREVIEW-SCENE'
  const script=stage.act({op:'theater',do:'save',script:{title:'离线首请求',scene,system,model:presets[0],seconds:60,retries:0,skipIdle:false}})
  const seats=['甲','乙'].map(name=>({name,entry:name+'-ENTRY',fields:{idea:name+'-ORIGIN'}}))
  const id=stage.act({op:'theater',do:'prepare',script,seats,sandbox:box.id})
  const dir=join(path,'小剧场','场次',id),cast=stage.view(id).show!.cast
  for(const c of cast){
    const branch=storage(branchRoot(dir,c.id),root,undefined,true)
    const heart=()=>branch.space(c.name,'启蒙')
    heart().apply({op:'document',path:'自我.md',text:c.name+'-SELF'},0)
    heart().apply({op:'document',path:'认识/选择.md',text:c.name+'-CHOSEN'},0)
    heart().apply({op:'arrange',add:[{slot:'d05',path:'认识/选择.md'}]},0)
  }
  return {base,stage,script,id,box,cast,dir,system,scene}
}

test('双席首请求包含真实工具声明和各自资料，重复预览不消耗下一次模型选择或改写现场',{skip},async()=>{
  using temp=mkdtempDisposableSync(join(tmpdir(),'ly-opening-'))
  const {stage,id,cast,box,dir,system,scene}=setup(temp.path)
  try{
    const tool={op:'theater',do:'tool',id,actor:cast[0].id} as const
    stage.act({...tool,args:{op:'settings',scope:'next',...presets[1]}})
    const before=snapshot(dir)
    for(let i=0;i<2;i++){
      const preview=await stage.preview(id)
      assert.equal(preview.id,id)
      assert.ok(preview.at>0)
      assert.equal(preview.seats.length,2)
      for(const [index,seat] of preview.seats.entries()){
        const {name,id:actor,address,entry}=cast[index],r=request(seat)
        assert.deepEqual([seat.name,seat.actor,seat.address],[name,actor,address])
        assert.equal(seat.parent,undefined)
        assert.deepEqual({model:r.model,effort:r.effort},presets[1-index])
        assert.equal(r.base,system)
        assert.equal(r.thought,'启蒙')
        assert.equal(r.tick,0)
        assert.equal(r.timeout_seconds,90)
        assert.ok(!('thread_id' in r)&&!('at' in r))
        assert.ok(r.parts&&r.tools)
        assert.deepEqual(r.keys,r.parts.map(p=>p.key))
        assert.equal(r.parts.reduce((n,p)=>n+p.count,0),r.input.length)
        assert.deepEqual(r.parts.filter(p=>p.key.startsWith('心中/')).map(p=>p.source),['原点.md','自我.md','认识/选择.md'])
        for(const tool of ['files','write_file','terminal','stage_action','send_letter','read_letters','inspect_context']){
          assert.ok(r.tools.visible.includes(tool),tool)
          assert.ok(JSON.stringify(r.input[0]).includes('"name":"'+tool+'"'),tool)
        }
        const all=JSON.stringify(r.input)
        for(const label of ['ORIGIN','SELF','CHOSEN','ENTRY']){
          assert.ok(all.includes(name+'-'+label),label)
          assert.ok(!all.includes(cast[1-index].name+'-'+label),label)
        }
        const context=JSON.parse(r.input.at(-1)!.content![0].text!)
        assert.deepEqual([context.场景,context.本灵,context.入场],[scene,address,entry])
        assert.deepEqual(context.收件地址,['公开',...cast.map(c=>c.address)])
        assert.equal(context.工作区.共享沙箱,box.name)
        assert.equal(context.工作区.目录,'/workspace')
      }
      assert.deepEqual(snapshot(dir),before)
      const state=stage.view(id).show!
      assert.equal(state.phase,'ready')
      assert.equal(stage.busy(),false)
      assert.deepEqual(state.runs,[])
    }
    assert.deepEqual(JSON.parse(stage.act({...tool,args:{op:'observe'}})).settings.next,presets[1])
  }finally{await stage.close()}
})

test('一席心中引用失效时，另一席依然可以完整预览',{skip},async()=>{
  using temp=mkdtempDisposableSync(join(tmpdir(),'ly-opening-'))
  const {stage,id,cast,dir}=setup(temp.path)
  try{
    const file=join(branchRoot(dir,cast[0].id),'灵',cast[0].name,'认识','选择.md')
    renameSync(file,file+'.bak')
    const before=snapshot(dir)
    const {seats:[a,b]}=await stage.preview(id)
    assert.ok(a.error)
    assert.equal(a.request,undefined)
    assert.match(JSON.stringify(request(b).input),/乙-CHOSEN/)
    assert.deepEqual(snapshot(dir),before)
    renameSync(file+'.bak',file)
    assert.match(JSON.stringify(request((await stage.preview(id)).seats[0]).input),/甲-CHOSEN/)
  }finally{await stage.close()}
})

test('从版本入场继承母请求和输出，换用本场声明，另一席不带该前缀',{skip},async()=>{
  using temp=mkdtempDisposableSync(join(tmpdir(),'ly-opening-'))
  const {base,stage,id,script,box}=setup(temp.path)
  try{
    // Keep the exact Core encoding of the input. Only the completed assistant reply is synthetic.
    const old=request((await stage.preview(id)).seats[0]),name='甲'
    base.create(name,{idea:'甲-ORIGIN'})
    const version=base.prepare({mode:'first',name,system:old.base,origin:base.profile(name).origin,...presets[0]})
    const folder=join(temp.path,'行动','启蒙-'+version)
    const reply={type:'message',role:'assistant',content:[{type:'output_text',text:'PREVIOUS-OUTPUT'}]}
    const parts=Array.from(groupMaterials(old)!,([key,{source,items}])=>({key,source,items}))
    writeFileSync(join(temp.path,'灵',name,'思维/启蒙/脑海.json'),JSON.stringify({base:old.base,parts}))
    writeFileSync(join(folder,'请求-01.json'),JSON.stringify({...old,at:Date.now(),thread_id:uuid()}))
    writeFileSync(join(folder,'回执-01.json'),JSON.stringify({items:[reply],end_turn:true}))
    base.finish(version,'done')
    const next=stage.act({op:'theater',do:'prepare',script,sandbox:box.id,seats:[
      {name,version,entry:'NEW-ENTRY'},{name:'丙',fields:{}}
    ]})
    const dir=join(temp.path,'小剧场','场次',next),before=snapshot(dir)
    const {seats:[a,b]}=await stage.preview(next)
    const r=request(a)
    assert.equal(a.parent?.id,version)
    assert.equal(a.parent?.round,1)
    assert.ok(r.keys.includes('parent/'+version))
    assert.match(JSON.stringify(r.input[0]),/丙·2/)
    assert.doesNotMatch(JSON.stringify(r.input[0]),/乙·2/)
    const serialized=JSON.stringify(r.input)
    assert.match(serialized,/甲-ENTRY.*PREVIOUS-OUTPUT.*NEW-ENTRY/)
    assert.equal(b.parent,undefined)
    assert.doesNotMatch(JSON.stringify(request(b).input),/甲-ENTRY|PREVIOUS-OUTPUT|NEW-ENTRY/)
    assert.deepEqual(snapshot(dir),before)
  }finally{await stage.close()}
})

test('落幕后禁止重新预览入场请求',async()=>{
  using temp=mkdtempDisposableSync(join(tmpdir(),'ly-opening-'))
  const {stage,id,dir}=setup(temp.path)
  try{
    stage.act({op:'theater',do:'end',id})
    const before=snapshot(dir)
    await assert.rejects(async()=>stage.preview(id),/开幕|落幕|准备/)
    assert.deepEqual(snapshot(dir),before)
    assert.equal(stage.view(id).show!.phase,'ended')
  }finally{await stage.close()}
})
test('双灵预览仅对话场提供专用发言工具',{skip},async()=>{
  using temp=mkdtempDisposableSync(join(tmpdir(),'ly-dialogue-'))
  const {stage,box}=setup(temp.path)
  try{
    const script=stage.act({op:'theater',do:'save',script:{title:'手动',dialogue:true,scene:'',system:'',model:presets[0],seconds:60,retries:0,skipIdle:false}})
    const seats=['甲','乙'].map(name=>({name,fields:{}}))
    const cmd={op:'theater',do:'prepare',script,seats,sandbox:box.id} as const
    assert.throws(()=>stage.act({...cmd,seats:seats.slice(1)}),/两位/)
    const id=stage.act(cmd)
    for(const [i,seat] of (await stage.preview(id)).seats.entries()){
      const r=request(seat)
      assert.equal(r.tick,i)
      assert.ok(r.tools?.visible.includes('speak'),JSON.stringify(r.tools?.visible))
      assert.ok(!r.tools?.visible.includes('send_letter'))
      assert.ok(JSON.stringify(r.input[0]).includes('"name":"speak"'))
    }
  }finally{await stage.close()}
})
