import test from 'node:test'
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {randomUUIDv7 as uuid} from 'node:crypto'
import {mkdtempDisposableSync,readFileSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import type {WorkerFactory} from '../server/actions.ts'
import {root} from '../server/entry.ts'
import {execution} from '../server/execution.ts'
import {presets,storage} from '../server/store.ts'
import {theater} from '../server/theater/index.ts'

// The second branch only pauses when it sees the real server's pause marker.
const pending=`
  const fs=require('node:fs')
  const timer=setInterval(()=>{
    if(fs.existsSync(process.argv[2]))process.exit(1)
    if(!fs.existsSync(process.argv[1]))return
    clearInterval(timer)
    console.log('paused={"after":1,"reason":"manual","thought":"启蒙"}')
  },10)
`
for(const trigger of ['分支暂停','网页停箱'] as const)test(trigger+'会暂停场内其他行动，重启后仅在原沙箱续发',async()=>{
  using temp=mkdtempDisposableSync(join(tmpdir(),'ly-theater-box-'))
  const box={id:uuid(),name:'临时验收'},calls:string[]=[],ended:string[]=[]
  let running=true
  function mount(){
    const base=storage(temp.path,root)
    let onStop:(id:string)=>void=()=>{}
    Object.assign(base.boxes,{
      binding(id:string){assert.equal(id,box.id);return box},
      requireRunning(id:string){
        assert.equal(id,box.id)
        if(!running)throw Error('沙箱已停止')
      },
      onStop(listener:typeof onStop){onStop=listener;return ()=>{onStop=()=>{}}},
      async act(input:{do:string,id:string}){
        assert.equal(input.id,box.id)
        assert.equal(input.do,'stop')
        running=false
        onStop(box.id)
      },
      async stopOnEnd(id:string,show:string){assert.equal(id,box.id);running=false;ended.push(show)}
    })
    const worker:WorkerFactory=(_,args,branch)=>{
      const id=args[1],dir=join(branch!,'行动','唤醒-'+id)
      const round=calls.includes(id)?'02':'01'
      calls.push(id)
      writeFileSync(join(dir,'请求-'+round+'.json'),'{"thought":"启蒙","input":[],"keys":[]}',{flag:'wx'})
      writeFileSync(join(dir,'回执-'+round+'.json'),'{"items":[]}',{flag:'wx'})
      const code=round==='02'?'':trigger==='分支暂停'&&calls.length===1
        ?`console.log('paused={"after":1,"reason":"budget","thought":"启蒙"}')`:pending
      return spawn(process.execPath,['-e',code,join(dir,'暂停-0.json'),join(dir,'停止.json')],{windowsHide:true,timeout:6000})
    }
    return {base,stage:theater(base,'',worker)}
  }
  let {base,stage}=mount()
  try{
    const script=stage.act({op:'theater',do:'save',script:{title:'测试',scene:'',system:'',seconds:60,model:presets[0],skipIdle:false,retries:0}})
    const id=stage.act({op:'theater',do:'prepare',script,sandbox:box.id,seats:['甲','乙'].map(name=>({name,fields:{}}))})
    const show=()=>stage.view(id).show!
    async function settled(){
      for(let n=0;n<250&&stage.busy();n++)await wait(20)
      assert.equal(stage.busy(),false,JSON.stringify(show().runs))
    }
    assert.deepEqual(show().sandbox,box)
    stage.act({op:'theater',do:'open',id})
    assert.equal(calls.length,2)
    if(trigger==='网页停箱')await base.boxes.act({op:'sandbox',do:'stop',id:box.id})
    await settled()
    assert.equal(show().phase,'paused')
    assert.deepEqual(show().runs.map(r=>r.status),['paused','paused'])
    assert.deepEqual(ended,[])
    const original=calls.slice()
    await stage.close()
    running=false
    stage=mount().stage
    assert.deepEqual(show().sandbox,box)
    assert.equal(show().phase,'paused')
    assert.throws(()=>stage.act({op:'theater',do:'resume',id}),/沙箱/)
    assert.deepEqual(calls,original)
    running=true
    stage.act({op:'theater',do:'resume',id})
    await settled()
    assert.deepEqual(calls,[...original,...original])
    assert.deepEqual(show().runs.map(r=>[r.status,r.round]),[['done',2],['done',2]])
    assert.equal(show().phase,'ended')
    assert.deepEqual(ended,[id])
  }finally{await stage.close()}
})

test('执行失败或行动绑定缺失时，终端请求不会转交主机',async()=>{
  using temp=mkdtempDisposableSync(join(tmpdir(),'ly-theater-box-'))
  const base=storage(temp.path,root),target={id:uuid(),show:uuid()}
  const branch=storage(join(temp.path,'分支'),root,undefined,true,{...base,target})
  branch.create('甲',{})
  const run=branch.stageRun('甲','启蒙',presets[0],'',[],{context:''})
  const dir=join(branch.root,'行动','唤醒-'+run.id)
  writeFileSync(join(dir,'请求-01.json'),'{"tools":{"visible":["terminal"]}}')
  const live={...run,round:1,next:2,text:'',stopping:false}
  const routed:unknown[]=[]
  let host=0
  base.terminal.execute=async()=>{host++;throw Error('禁止调用主机')}
  base.boxes.tool=async(input,source)=>{
    routed.push({id:input.id,...source})
    throw Error('模拟容器已离线')
  }
  const tools=execution(branch,live,()=>'',()=>assert.fail(),()=>assert.fail(),()=>assert.fail())
  const command={call:'c1',tool:'terminal',args:{op:'start',command:'echo check'}} as const
  const request=()=>new Promise(resolve=>tools.invoke(command,resolve))
  try{
    assert.deepEqual(await request(),{tool:'terminal',call:'c1',result:{error:'模拟容器已离线'}})
    const file=join(dir,'行动.json'),saved=JSON.parse(readFileSync(file,'utf8'))
    delete saved.stage.sandbox
    writeFileSync(file,JSON.stringify(saved))
    assert.match(JSON.stringify(await request()),/沙箱不一致/)
    assert.deepEqual(routed,[{...target,run:run.id,actor:'甲',call:'c1'}])
    assert.equal(host,0)
  }finally{tools.close()}
})
