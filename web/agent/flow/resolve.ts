import type {Block,Field,Graph,RecordItem,Ref} from './types.ts'

type Obj=Record<string,any>
const object=(v:unknown):v is Obj=>v!==null&&typeof v==='object'&&!Array.isArray(v)
const safe=(k:string)=>!!k&&!['__proto__','constructor','prototype'].includes(k)
function parse(text:string){
  try{return JSON.parse(text)}catch{return undefined}
}
function output(text:string,structured:boolean){
  if(!structured)return {正文:text}
  const v=parse(text)
  if(object(v)&&('正文' in v||'附加信息' in v))return v
}
function extract(text:string,structured:boolean,path:string){
  let value:unknown=output(text,structured)
  for(const k of path.split('.')){
    if(!value||typeof value!=='object'||!Object.hasOwn(value,k))return
    if(Array.isArray(value)&&!/^\d+$/.test(k))return
    value=(value as Obj)[k]
  }
  return value
}
export function references({spec}:Block):Ref[]{
  return [spec.model,spec.effort,...spec.parts.map(p=>p.value)].filter((v):v is Ref=>typeof v!=='string')
}
export function paths(b:Block){
  const names=new Set(['正文'])
  function add(v:unknown,prefix:string,schema:boolean,level=0){
    if(level>16||!v||typeof v!=='object')return
    for(const [k,child] of Object.entries(v)){
      if(!safe(k)||k.includes('.'))continue
      const path=prefix?prefix+'.'+k:k
      names.add(path)
      add(schema?(child as Obj)?.properties:child,path,schema,level+1)
    }
  }
  const schema=parse(b.spec.schema)
  if(object(schema)){
    names.add('附加信息')
    add(schema.properties,'附加信息',true)
  }
  add(output(b.sample,!!b.spec.schema.trim()),'',false)
  return [...names]
}
export function format(b:Block){
  const schema=parse(b.spec.schema)
  if(!object(schema)||schema.type!=='object'||!object(schema.properties))return null
  return {type:'json_schema',name:'thought',strict:true,schema:{
    type:'object',additionalProperties:false,required:['正文','附加信息'],
    properties:{正文:{type:'string'},附加信息:{anyOf:[schema,{type:'null'}]}}
  }}
}

export function addSchemaField(schema:string,key:string,type:string){
  const s=parse(schema)
  if(!object(s)||s.type!=='object'||!object(s.properties))throw Error('请先检查附加信息的 Schema')
  if(!safe(key)||key.includes('.')||Object.hasOwn(s.properties,key))throw Error('请输入不同的字段名，不含点号')
  if(s.required!==undefined&&!Array.isArray(s.required))throw Error('Schema 中的 required 需要是数组')
  s.properties[key]={type}
  s.required??=[]
  if(!s.required.includes(key))s.required.push(key)
  return s
}

// Only check the shapes used by the offline editor. No provider-specific validation.
export function validate(b:Block){
  if(!b.spec.schema.trim())return []
  const definition=format(b)
  if(!definition)return ['附加信息的 Schema 需要 type 为 object，并包含 properties 对象。']
  if(!b.sample.trim())return []
  const issues:string[]=[]
  function check(rule:Obj,value:unknown,key:string){
    if(!object(rule)||key.split('.').length>18)return
    const actual=value===null?'null':Array.isArray(value)?'array':typeof value
    if(Array.isArray(rule.anyOf)){
      const matching=rule.anyOf.filter((choice:Obj)=>choice?.type===actual)
      if(matching.length===1&&rule.anyOf.every((v:Obj)=>['object','null'].includes(v?.type))){
        check(matching[0],value,key)
        return
      }
      const before=issues.length
      for(const choice of rule.anyOf){
        check(choice,value,key)
        if(issues.length===before)return
        issues.length=before
      }
      issues.push(key+' 不符合可选格式')
      return
    }
    const types=[rule.type].flat()
    if(rule.type&&!types.includes(actual)&&!(types.includes('integer')&&Number.isInteger(value))){
      issues.push(key+' 应为 '+types.join(' 或 '));return
    }
    if(Array.isArray(rule.enum)&&!rule.enum.includes(value))issues.push(key+' 不在可选值中')
    if(Array.isArray(value)&&rule.items)value.forEach((x,i)=>check(rule.items,x,key+'.'+i))
    if(!object(value)||!object(rule.properties))return
    if(Array.isArray(rule.required))for(const k of rule.required)if(!Object.hasOwn(value,k))issues.push(key+' 缺少 '+k)
    for(const [k,v] of Object.entries(value)){
      if(Object.hasOwn(rule.properties,k))check(rule.properties[k],v,key+'.'+k)
      else if(rule.additionalProperties===false)issues.push(key+' 含未声明字段 '+k)
    }
  }
  const sample=parse(b.sample)
  if(!object(sample))return ['模拟返回需要是包含正文和附加信息的 JSON 对象。']
  check(definition.schema,sample,'模拟返回')
  return issues
}

export function resolve(g:Graph,b:Block,history?:RecordItem[]){
  const nodes=new Map(g.nodes.map(n=>[n.id,n]))
  const issues=new Set<string>(),fallback:string[]=[]
  // Only the execution graph determines continuity. Follow it backwards through non-thinking nodes.
  function previous(id:string){
    const seen=new Set([id]),queue=[id]
    for(const to of queue)for(const [src,dst] of g.edges){
      if(dst!==to||seen.has(src))continue
      seen.add(src)
      if(nodes.get(src)?.kind==='think')return nodes.get(src)
      queue.push(src)
    }
  }
  function pick(f:Field,key?:'model'|'effort',node=b,seen=new Set<string>()):string{
    if(typeof f==='string')return f
    const source=nodes.get(f.from)
    const missing=(why:string)=>{issues.add((source?.name||f.label||'未指定来源')+' · '+f.path+' '+why);return ''}
    if(!source)return missing('找不到来源节点')
    const self=source.id===node.id
    const record=history?history.findLast(r=>r.id===f.from):self?undefined:source
    if(!record)return missing(self?'本节点首轮没有上一次返回。请改为直接填写，或引用先前已完成的节点。':'还没有完成的返回')
    if(!f.path.split('.').every(safe))return missing('路径无效')
    const v=extract(record.sample,!!source.spec.schema.trim(),f.path)
    if(key&&(v==null||v==='')){
      seen.add(node.id)
      const prior=previous(node.id)
      const last=history?.findLast(r=>nodes.get(r.id)?.kind==='think')
      const value=history?last?.[key]:prior&&!seen.has(prior.id)?pick(prior.spec[key],key,prior,seen):''
      if(!value)return missing('没有可延续的'+(key==='model'?'模型':'思考强度'))
      if(node===b)fallback.push((key==='model'?'模型':'思考强度')+'沿用 '+value)
      return value
    }
    if(key&&typeof v!=='string')return missing('应为文本')
    if(v===undefined)return missing('没有可提取的值')
    return typeof v==='string'?v:JSON.stringify(v)
  }
  const model=pick(b.spec.model,'model'),effort=pick(b.spec.effort,'effort')
  const parts=b.spec.parts.map(({role,value})=>({role,text:pick(value)}))
  return {model,effort,parts,issues:[...issues],fallback}
}
