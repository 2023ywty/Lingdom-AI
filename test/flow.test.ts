import test from 'node:test'
import assert from 'node:assert/strict'
import {block,type Graph} from '../web/agent/flow/types.ts'
import {addSchemaField,format,paths,references,resolve,validate} from '../web/agent/flow/resolve.ts'

const sample=(正文:string,附加信息:object|null)=>JSON.stringify({正文,附加信息})
function fixture(){
  const a=block('think','甲',0,0),b=block('think','乙',0,1),c=block('think','丙',0,2)
  const g:Graph={nodes:[a,b,c],edges:[[a.id,b.id],[b.id,c.id]]}
  const ref=(path:string)=>({path,from:a.id,label:a.name})
  a.spec.model='gpt-6-luna'
  a.spec.effort='low'
  a.spec.schema=JSON.stringify({type:'object',properties:{}})
  a.sample=sample('原文',{焦点:'索引',强度:'high',材料:['甲','乙']})
  b.spec.model='gpt-6.2-sol'
  b.spec.effort='medium'
  c.spec.model=ref('附加信息.模型')
  c.spec.effort=ref('附加信息.强度')
  c.spec.parts=[{role:'developer',value:'前言'},{role:'user',value:ref('正文')}]
  return {a,b,c,g,ref}
}

test('空白思考不补任何参数或材料，非结构化返回按正文引用',()=>{
  const {a,b,g,ref}=fixture()
  const empty=block('think','',0,0)
  assert.deepEqual(resolve(g,empty),{model:'',effort:'',parts:[],fallback:[],issues:[]})
  assert.equal(format(empty),null)
  a.spec.schema=''
  a.sample='未包装的文本'
  b.spec.parts=[{role:'user',value:ref('正文')}]
  assert.equal(resolve(g,b).parts[0].text,a.sample)
})

test('静态预览分离执行与引用，缺失参数单独沿用，支持嵌套字段和数组',()=>{
  const {a,c,g,ref}=fixture()
  c.spec.parts.push({role:'user',value:ref('附加信息.材料.1')})
  assert.ok(paths(a).includes('附加信息.材料.1'))
  assert.equal(references(c).length,4)
  const result=resolve(g,c)
  assert.deepEqual(result.issues,[])
  assert.deepEqual(result.parts.map(p=>p.text),['前言','原文','乙'])
  assert.equal(result.model,'gpt-6.2-sol')
  assert.equal(result.effort,'high')
  assert.equal(result.fallback.length,1)
})

test('推演只读取最近已完成的返回，不回捞旧字段，不读取尚未执行的样本',()=>{
  const {a,b,c,g}=fixture()
  const x={id:a.id,sample:a.sample,model:'A',effort:'low'}
  const y={id:b.id,sample:'',model:'B',effort:'medium'}
  assert.ok(resolve(g,c,[y]).issues.length)
  const result=resolve(g,c,[x,{...x,sample:sample('新正文',null)},y])
  assert.deepEqual([result.model,result.effort,result.parts[1].text],['B','medium','新正文'])
  assert.equal(result.fallback.length,2)
  assert.deepEqual(result.issues,[])
})

test('引用本节点上一次返回时，预览与首轮均不把当前样本当成历史',()=>{
  const {a,b,g,ref}=fixture()
  a.spec.model=ref('附加信息.焦点')
  a.spec.effort=ref('附加信息.强度')
  a.spec.parts=[{role:'user',value:ref('正文')}]
  const other={id:b.id,sample:b.sample,model:'B',effort:'medium'}
  for(const history of [undefined,[],[other]]){
    const result=resolve(g,a,history)
    assert.deepEqual([result.model,result.effort,result.parts[0].text],['','',''])
    assert.equal(result.issues.length,3)
    assert.ok(result.issues.every(issue=>issue.includes('首轮没有上一次返回')))
    assert.deepEqual(result.fallback,[])
  }
  const prior={...other,id:a.id,sample:sample('上一轮',{焦点:'A',强度:'low'})}
  const result=resolve(g,a,[prior,other])
  assert.deepEqual([result.model,result.effort,result.parts[0].text],['A','low','上一轮'])
  assert.deepEqual(result.issues,[])
})

test('添加附加信息字段只将新字段列为必填，保留已有必填和可选字段',()=>{
  const properties={可选:{type:'string'},项:{type:'boolean'}}
  for(const required of [undefined,[],['项'],['新增']]){
    const s=addSchemaField(JSON.stringify({type:'object',properties,required}),'新增','number')
    assert.deepEqual(s.required,required?.includes('项')?['项','新增']:['新增'])
    assert.deepEqual(s.properties,{...properties,新增:{type:'number'}})
  }
  assert.throws(()=>addSchemaField(JSON.stringify({type:'object',properties,required:'项'}),'新增','number'),/required/)
})

test('格式预览保留自由正文和可空附加信息，按 Schema 提供路径并校验样本',()=>{
  const {a}=fixture()
  const schema={type:'object',properties:{焦点:{type:'string'}},required:['焦点'],additionalProperties:false}
  a.spec.schema=JSON.stringify(schema)
  assert.equal(format(a)?.strict,true)
  assert.deepEqual(format(a)?.schema.properties.附加信息.anyOf,[schema,{type:'null'}])
  for(const valid of [null,{焦点:'索引'}]){
    a.sample=sample('可用',valid)
    assert.deepEqual(validate(a),[])
    assert.ok(paths(a).includes('附加信息.焦点'))
  }
  for(const invalid of ['{','{}',sample('正文',{}),sample('正文',{焦点:3}),sample('正文',{焦点:'索引',额外:1})]){
    a.sample=invalid
    assert.ok(validate(a).length)
  }
  a.spec.schema='{'
  assert.equal(format(a),null)
  assert.ok(validate(a).length)
})

test('断开来源保留引用位置，循环与原型路径无法取得值',()=>{
  const {a,b,c,g,ref}=fixture()
  const keep=structuredClone(c.spec)
  assert.equal(resolve({...g,nodes:[b,c]},c).model,'')
  assert.deepEqual(c.spec,keep)
  c.spec.parts=[{role:'user',value:ref('附加信息.constructor.name')}]
  assert.equal(resolve(g,c).parts[0].text,'')
  assert.ok(resolve(g,c).issues.length)
  b.spec.model=ref('附加信息.模型')
  g.edges=[[c.id,b.id],[b.id,c.id]]
  a.sample=sample('',null)
  assert.equal(resolve(g,c).model,'')
  assert.ok(resolve(g,c).issues.length)
})
