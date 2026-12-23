import {block,type Block,type Desk,type Template,type Field,type Spec,type Part} from './types.ts'

export function saveTemplate(d:Desk,b:Block,name:string):Template{
  const t={id:crypto.randomUUID(),name,spec:structuredClone(b.spec)}
  d.library.push(t)
  b.link=t.id
  return t
}

export function placeTemplate(t:Template,mode:'link'|'copy'):Block{
  const b=block('think',t.name,0,0)
  b.spec=structuredClone(t.spec)
  if(mode==='link')b.link=t.id
  return b
}

// The source editor recreates all objects. Match each unchanged reference once
// before using its position for any rewritten field.
function positions(before:Part[],after:Part[]){
  if(before===after)return after.map((_,i)=>i)
  const used=new Set<number>()
  const order=after.map(p=>{
    const v=p.value,exact=before.indexOf(p)
    const i=exact>=0?exact:before.findIndex((q,j)=>!used.has(j)&&
      typeof v!=='string'&&typeof q.value!=='string'&&v.from===q.value.from&&v.path===q.value.path)
    if(i>=0)used.add(i)
    return i
  })
  return order.map((j,i)=>j<0&&!used.has(i)?i:j)
}

export function publish(d:Desk,b:Block,before=b.spec.parts):void{
  if(!b.link)return
  const t=d.library.find(item=>item.id===b.link)
  if(!t)return
  const own=d.graphs.find(g=>g.nodes.includes(b))
  const order=positions(before,b.spec.parts)
  function sync(old:Spec,template=false){
    const next=structuredClone(b.spec)
    function bind(value:Field,prev?:Field){
      if(typeof value==='string'||!prev||typeof prev==='string')return value
      if(value.from===prev.from||template&&own?.nodes.some(n=>n.id===prev.from))return value
      return {...prev}
    }
    next.model=bind(next.model,old.model)
    next.effort=bind(next.effort,old.effort)
    next.parts.forEach((p,i)=>{p.value=bind(p.value,old.parts[order[i]]?.value)})
    return next
  }
  t.spec=sync(t.spec,true)
  for(const g of d.graphs)for(const node of g.nodes){
    if(node!==b&&node.link===t.id)node.spec=g===own?structuredClone(b.spec):sync(node.spec)
  }
}

export function detach(b:Block):void{
  delete b.link
}

// The format follows the template. A recorded example belongs to its own node.
export function switchFormat(d:Desk,b:Block){
  const group=b.link?d.graphs.flatMap(g=>g.nodes.filter(n=>n.link===b.link)):[b]
  if(b.spec.schema){
    b.spec.pausedSchema=b.spec.schema
    b.spec.schema=''
    for(const n of group){
      try{
        const v=JSON.parse(n.sample)
        if(typeof v?.正文==='string'){n.sample=v.正文;n.pausedInfo=v.附加信息}
      }catch{/* Leave an unfinished example as plain text. */}
    }
  }else{
    b.spec.schema=b.spec.pausedSchema||JSON.stringify({type:'object',properties:{},required:[],additionalProperties:false},null,2)
    delete b.spec.pausedSchema
    for(const n of group){
      n.sample=JSON.stringify({正文:n.sample,附加信息:n.pausedInfo??null},null,2)
      delete n.pausedInfo
    }
  }
  publish(d,b)
}
