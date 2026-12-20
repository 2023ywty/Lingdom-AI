import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {existsSync,linkSync,mkdirSync,mkdtempDisposableSync,readFileSync,readdirSync,symlinkSync} from 'node:fs'
import {join} from 'node:path'
import {root,runtime} from '../server/entry.ts'
import {initializeMind} from '../server/defaults.ts'
import {heartSpace,trialSnapshot} from '../server/heart.ts'
import {presets,put,storage} from '../server/store.ts'

function failed(t:test.TestContext,thought:string){
  mkdirSync(runtime,{recursive:true})
  const tmp=mkdtempDisposableSync(join(runtime,'retry-heart-'))
  t.after(()=>tmp.remove())
  const store=storage(tmp.path,root,undefined,true)
  const input={mode:'trial' as const,name:'默认',origin:store.profile('默认').origin,system:'测试',...presets[0]}
  const id=store.prepare(input)
  const action=(id:string)=>join(tmp.path,'行动','启蒙-'+id)
  const dir=action(id),mind=join(dir,'思维',thought)
  initializeMind(dir,thought)
  const space=()=>heartSpace(dir,thought,put)
  for(const [path,text] of Object.entries({
    '自我.md':'试跑自我','意象/意象.md':'试跑意象','印象/一/雨.md':'雨天','认识/路.md':'石桥',
    '算力.md':'独立文档','事项/约定.json':JSON.stringify({at:20,text:'出发'})
  }))space().apply({op:'document',path,text},0)
  space().apply({op:'compose',refs:[
    {slot:'b10',path:'认识/路.md'},{slot:'b10',path:'印象/一/雨.md'},{slot:'c00',path:'事项/约定.json'}
  ],events:'b11'},0)
  space().queue({id:randomUUID(),text:'不重复投递',tick:2})
  const parts=space().frame(0).rows.map(({slot,path,text},i)=>({
    key:'心中/'+slot+'/'+i+'/'+path,source:path,items:[{type:'message',content:[{text}]}]
  }))
  const base=input.system
  const brain=JSON.stringify({...presets[0],base,parts},null,2)+'\n'
  put(join(mind,'脑海.json'),brain)
  put(join(dir,'请求-01.json'),JSON.stringify({thought:'启蒙',base,keys:[],input:[]}))
  put(join(dir,'回执-01.json'),JSON.stringify({items:[],response_id:'第一轮'}))
  put(join(dir,'请求-02.json'),JSON.stringify({thought,base,keys:parts.map(p=>p.key),
    parts:parts.map(({key,source})=>({key,source,count:1})),input:parts.flatMap(p=>p.items)}))
  store.finish(id,'failed')
  assert.equal(store.detail(id).retryable,true)
  return {store,id,dir,mind,action,space,brain,tmp}
}

test('末轮完成但未存回执时，详情、列表和重试入口均阻止再次推理',t=>{
  const {store,id,dir}=failed(t,'启蒙')
  const line=(...event:unknown[])=>JSON.stringify({event})
  put(join(dir,'事件-01.jsonl'),line('completed')+'\n')
  const latest=join(dir,'事件-02.jsonl')
  put(latest,[line('text','completed'),line('wire_failed'),line('failed'),''].join('\n'))
  assert.ok(store.detail(id).retryable)
  for(const marker of ['completed','wire_done','receipt_saved','tool_begin','tool_end']){
    put(latest,[line('created'),line(marker),line('failed'),''].join('\n'))
    const d=store.detail(id)
    assert.ok(d.summary.resultPending)
    assert.match(store.state().records[0].error!,/缺少回执/)
    assert.equal(d.retryable,false)
    assert.equal(d.retrySteps,undefined)
    assert.throws(()=>store.retry(id),/无法恢复/)
    assert.equal(store.state().records.length,1)
  }
})

for(const title of ['启蒙','分支'])test('试跑重试保留'+title+'脑海、思绪和独立文档',t=>{
  const {store,id,dir,action,space,brain}=failed(t,title==='启蒙'?title:randomUUID())
  const copy=store.retry(id)
  const target=action(copy.id)
  assert.equal(store.detail(copy.id).retryRound,2)
  assert.equal(readFileSync(join(target,'思维/启蒙/脑海.json'),'utf8'),brain)
  assert.equal(existsSync(join(target,'回执-01.json')),false)
  const current=()=>store.scope({...copy,round:2,text:'',stopping:false}).heart
  const delivery={tick:4,events:[],messages:[]}
  assert.deepEqual(current().frame(0,delivery),space().frame(0,delivery))
  assert.deepEqual(current().inspect(0).pending,[])
  assert.deepEqual(current().view(0).catalog.sort(),space().view(0).catalog.sort())
  for(const path of ['算力.md','意象/意象.md']){
    assert.equal(readFileSync(join(target,path),'utf8'),readFileSync(join(dir,path),'utf8'))
  }
  current().apply({op:'document',path:'印象/一/雨.md',text:'晴天'},0)
  assert.equal(current().frame(0).rows[2].text,'晴天')
  assert.equal(space().frame(0).rows[2].text,'雨天')
  assert.equal(store.detail(id).summary.status,'failed')
})

test('试跑重试拒绝无效思维、越界引用和过期脑海，不创建残留行动',t=>{
  const {store,id,dir,mind,brain}=failed(t,'启蒙')
  for(const title of ['../启蒙','梳理印象','启蒙/..','其他'])
    assert.throws(()=>trialSnapshot(dir,title,brain),/思维名称无效/)
  assert.throws(()=>trialSnapshot(dir,'启蒙',brain+' '),/脑海已变化/)
  for(const path of ['印象/../自我.md','../别的灵/自我.md','思维/启蒙/脑海.json','印象\\雨.md']){
    put(join(mind,'心中.json'),JSON.stringify({plan:{events:'z99',refs:[{slot:'b01',path}]},pending:[]}))
    assert.throws(()=>store.retry(id),/文档目录内/)
  }
  assert.deepEqual(readdirSync(join(store.root,'行动')),['启蒙-'+id])
})

for(const kind of ['硬链接','目录链接'])test('试跑重试拒绝'+kind,t=>{
  const {store,id,dir,tmp}=failed(t,'启蒙')
  if(kind==='硬链接'){
    const outside=join(tmp.path,'外部.md')
    put(outside,'外部')
    linkSync(outside,join(dir,'印象/外部.md'))
  }else{
    const outside=join(tmp.path,'外部')
    mkdirSync(outside)
    symlinkSync(outside,join(dir,'印象/外部'),'junction')
  }
  assert.throws(()=>store.retry(id),/链接/)
})
