import test from 'node:test'
import assert from 'node:assert/strict'
import {block,type Desk} from '../web/agent/flow/types.ts'
import {saveTemplate,placeTemplate,publish,detach} from '../web/agent/flow/library.ts'

function setup(){
  const a=block('think','甲',20,50)
  const d:Desk={graphs:[{nodes:[a],edges:[]},{nodes:[],edges:[]}],library:[],current:0}
  const source={from:'other-id',label:'先前的思考',path:'正文'}
  a.spec={model:'gpt-6-luna',effort:'low',schema:'{}',parts:[{role:'user',value:source}]}
  a.sample='原节点的模拟返回'
  const t=saveTemplate(d,a,'提取内容')
  const b=placeTemplate(t,'link'),c=placeTemplate(t,'copy')
  d.graphs[1].nodes.push(b,c)
  return {a,b,c,t,d}
}

test('复用保留外部引用位置，跨图同步配置，副本和模拟返回独立',()=>{
  const {a,b,c,t,d}=setup()
  assert.equal(new Set([a.id,b.id,c.id,t.id]).size,4)
  assert.equal(a.link,t.id)
  assert.equal(b.link,t.id)
  assert.equal(c.link,undefined)
  assert.deepEqual(b.spec.parts[0].value,{from:'other-id',label:'先前的思考',path:'正文'})
  assert.ok(!('sample' in t))
  assert.equal(b.sample,'')
  assert.equal(c.sample,'')
  b.name='乙'
  b.sample='第二张图'
  b.spec.parts[0].value='新内容'
  assert.notDeepEqual(b.spec,t.spec)
  publish(d,b)
  assert.deepEqual(a.spec,b.spec)
  assert.deepEqual(t.spec,b.spec)
  assert.notDeepEqual(c.spec,b.spec)
  assert.equal(a.name,'甲')
  assert.equal(a.sample,'原节点的模拟返回')
  assert.equal(t.name,'提取内容')
  a.spec.effort='high'
  publish(d,a)
  assert.equal(b.spec.effort,'high')
  assert.equal(c.spec.effort,'low')
  assert.equal(b.sample,'第二张图')
})

test('另存为新原件、解除关联后都不会串改原有引用',()=>{
  const {a,b,c,t,d}=setup()
  const fresh=saveTemplate(d,b,'提取内容')
  assert.notEqual(t.id,fresh.id)
  b.spec.parts.length=0
  publish(d,b)
  assert.equal(fresh.spec.parts.length,0)
  assert.equal(a.spec.parts.length,1)
  assert.equal(t.spec.parts.length,1)
  detach(a)
  a.spec.parts.length=0
  c.spec.model=''
  publish(d,a)
  publish(d,c)
  assert.equal(a.link,undefined)
  assert.equal(t.spec.parts.length,1)
  assert.equal(t.spec.model,'gpt-6-luna')
})

test('跨图改绑独立保留来源及提取路径，仍同步模型、材料顺序和删除',()=>{
  const {a,b,t,d}=setup()
  const ref={from:'other-id',label:'先前的思考',path:'正文'}
  const local={from:'local',label:'本图',path:'附加信息.名称'}
  a.spec.effort={...ref}
  a.spec.parts.push({role:'user',value:'固定文字'})
  publish(d,a)
  b.spec.effort={...local}
  b.spec.parts[0].value={...local}
  b.spec.model='新模型'
  publish(d,b)
  for(const source of [a,t]){
    assert.deepEqual(source.spec.effort,ref)
    assert.deepEqual(source.spec.parts[0].value,ref)
    assert.equal(source.spec.model,'新模型')
  }
  const before=a.spec.parts.slice()
  a.spec.parts.reverse()
  publish(d,a,before)
  assert.deepEqual(b.spec.parts[1].value,local)
  assert.deepEqual(b.spec.effort,local)
  const after=b.spec.parts.slice()
  b.spec.parts.shift()
  publish(d,b,after)
  assert.deepEqual(a.spec.parts,[{role:'user',value:ref}])
  assert.deepEqual(placeTemplate(t,'link').spec,a.spec)
  const old=b.spec.parts
  b.spec.parts=[{role:'user',value:'新材料'},...structuredClone(old)]
  publish(d,b,old)
  assert.deepEqual(a.spec.parts,[{role:'user',value:'新材料'},{role:'user',value:ref}])
  assert.deepEqual(t.spec.parts,a.spec.parts)
  assert.deepEqual(b.spec.parts[1].value,local)
})
