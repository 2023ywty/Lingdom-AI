import {esc,opt} from '../../ui'
import {icon,type Icon} from '../../marks'
import type {Block,Graph,Field,RecordItem,Part} from './types'
import {resolve,format,validate} from './resolve'
import {readRaw} from './walk'
import {symbols,title} from './canvas'
export const roles={system:'系统正文',user:'用户消息',developer:'开发者消息',assistant:'助手消息',raw:'原始条目 · JSON'}
export const tabs={edit:'上下文',output:'模拟返回',preview:'请求预览'}
export type Tab=keyof typeof tabs
export const pretty=(v:unknown)=>JSON.stringify(v,null,2)
export const button=(op:string,text:string,mark?:Icon,cls='',disabled=false)=>'<button type="button" class="'+cls+'" data-f="'+esc(op)+'" '+(disabled?'disabled':'')+'>'+(mark?icon(mark,16):'')+esc(text)+'</button>'
const small=(op:string,tip:string,mark:Icon,disabled=false)=>'<button class="sq" data-f="'+op+'" aria-label="'+tip+'" title="'+tip+'" '+(disabled?'disabled':'')+'>'+icon(mark,16)+'</button>'
const area=(k:string,s:string,label:string,rows=3,other='')=>'<textarea spellcheck="false" data-bind="'+k+'" aria-label="'+label+'" rows="'+rows+'" placeholder="'+esc(label)+'" '+other+'>'+esc(s)+'</textarea>'
export const warnings=(issues:string[],style='bad')=>issues.map(t=>'<p class="'+style+'">'+esc(t)+'</p>').join('')
export function compose(g:Graph,n:Block,history?:RecordItem[]){
  const r=resolve(g,n,history),input:unknown[]=[],base:string[]=[],issues=[...r.issues]
  const schema=format(n)
  if(n.spec.schema.trim()&&!schema)issues.push('请检查返回格式')
  for(const [i,p] of r.parts.entries()){
    if(p.role==='system'){base.push(p.text);continue}
    if(p.role==='raw'){
      try{input.push(readRaw(p.text,i))}catch(e){issues.push((e as Error).message)}
    }else input.push({type:'message',role:p.role,content:[{type:p.role==='assistant'?'output_text':'input_text',text:p.text}]})
  }
  return {...r,issues,payload:{model:r.model,reasoning:{effort:r.effort},instructions:base.join('\n\n'),input,...(schema?{text:{format:schema}}:{})}}
}
function field(g:Graph,key:string,f:Field,result:string,label:string){
  const text=key!=='model'&&key!=='effort'
  if(typeof f==='string')return '<div class="literal">'+(text?area(key,f,'填写正文',Math.max(2,Math.min(8,1+Math.ceil(f.length/29)))):'<input data-bind="'+key+'" aria-label="'+label+'" list="list-'+key+'" value="'+esc(f)+'" placeholder="直接填写">')+
    small('bind:'+key,'改为引用返回字段','link')+'</div>'
  const src=g.nodes.find(n=>n.id===f.from)
  return '<div class="bound'+(src?'':' lost')+'"><div class="h">'+
    '<button class="binding" data-f="bind:'+key+'" title="重新指定来源">'+icon('link',14)+'<span>'+esc(src?.name||f.label)+' · '+esc(f.path)+'</span></button>'+
    (src?(text?button('source:'+src.id,'编辑来源','open','edit-source'):small('source:'+src.id,'去修改来源的模拟返回','open')):'')+small('unbind:'+key,'改为直接填写','close')+'</div>'+
    (src?'<div class="resolved">'+esc(result||'暂无内容')+'</div>':'<p class="bad">找不到原节点，点上方引用重新指定</p>')+'</div>'
}
function material(g:Graph,p:Part,i:number,size:number,text:string){
  return '<div class="piece"><div class="h mini"><em>'+String(i+1).padStart(2,'0')+'</em><select aria-label="第 '+(i+1)+' 段类型" data-bind="role:'+i+'">'+
    Object.entries(roles).map(([k,v])=>opt(k,v,k===p.role)).join('')+'</select><i></i>'+
    small('up:'+i,'上移','chevron',!i)+small('down:'+i,'下移','chevron',i===size-1)+small('erase:'+i,'删除材料','close')+
    '</div>'+field(g,'part:'+i,p.value,text,'正文')+'</div>'
}
export function heading(n:Block){
  return '<div class="h cap">'+icon(symbols[n.kind],18)+title(n.kind)+'<i></i>'+
    (n.kind==='think'?(n.link?button('detach','解除同步','link'):button('save','存为复用项','box')):'')+
    small('clone','复制为独立节点','paper')+small('delete','删除节点','close')+'</div>'+
    '<input class="node-name" data-bind="name" value="'+esc(n.name)+'" aria-label="节点名称" placeholder="节点名称">'+
    (n.link?'<p class="sync">配置与复用库同步。来源节点按图指定，模拟返回仅用于当前节点。</p>':'')
}
export function preview(r:ReturnType<typeof compose>){
  const parts=[...r.parts.filter(p=>p.role==='system'),...r.parts.filter(p=>p.role!=='system')]
  return warnings(r.issues)+warnings(r.fallback,'sync')+'<div class="h"><h3>请求草稿</h3><i></i><span class="sync">'+esc(r.model||'未选模型')+' · '+esc(r.effort||'未设强度')+'</span></div>'+
    parts.map(p=>'<div class="reading"><small>'+roles[p.role]+'</small><div>'+esc(p.text||'（空）')+'</div></div>').join('')+
    '<details><summary>查看拼装 JSON</summary><p>系统正文合并到 instructions。尚未交给 Core 编码。</p>'+
    button('copy','复制 JSON','paper')+'<pre>'+esc(pretty(r.payload))+'</pre></details>'
}
export function outputEdit(n:Block,raw=false){
  const schema=n.spec.schema.trim(),valid=validate(n)
  let fields=''
  if(schema&&n.sample.trim()&&valid.length===0){
    const value=JSON.parse(n.sample),info=value.附加信息
    if(Object.values(info??{}).every(x=>typeof x==='string')){
      const props=JSON.parse(schema).properties
      fields='<label>正文'+area('body',value.正文,'模拟返回的正文',2)+'</label>'+
        (info===null?'<p>附加信息为 null。可以在 JSON 中填写字段。</p>':Object.keys(info).map((k,i)=>{
          const choices=props[k]?.enum
          const control=Array.isArray(choices)?'<select data-bind="meta:'+i+'">'+choices.map(x=>opt(x,x,x===info[k])).join('')+'</select>':
            area('meta:'+i,info[k],k,2)
          return '<label>附加信息 · '+esc(k)+control+'</label>'
        }).join(''))
    }
  }
  return '<div class="h"><h3>模拟返回</h3><i></i>'+(schema?button('sampleMode',raw?'按字段填写':'编辑 JSON','terminal'):'<small>自由正文</small>')+'</div>'+
    (fields&&!raw?'<div class="sample-form">'+fields+'</div>':area('sample',n.sample,'在这里填入模拟返回',Math.max(4,Math.min(14,n.sample.split('\n').length+1)),'class="mono"'))+
    '<div id="valid">'+warnings(validate(n))+'</div>'
}
export function panel(g:Graph,n:Block,tab:Tab,raw=false){
  const {spec:s}=n,r=compose(g,n)
  if(n.kind!=='think'){
    const end=['start','end'].includes(n.kind)
    return heading(n)+'<section><h3>执行去向</h3>'+outlets(g,n)+
      (n.kind==='end'?'':button('connect','连接到其他节点','link','outline'))+
      (end?'':'<h3>节点说明</h3>'+area('sample',n.sample,'记录这个节点要做的事')+'<p>样板只记录设计，推演时由你手动选择去向。</p>')+'</section>'
  }
  const content=tab==='preview'?preview(r):tab==='output'?
    outputEdit(n,raw)+'<div class="h tail">'+g.edges.filter(([src,d])=>src===n.id&&g.nodes.some(b=>b.id===d&&b.kind==='think')).map(([,d])=>
      button('nextview:'+d,'查看「'+g.nodes.find(b=>b.id===d)!.name+'」的请求','open','forward')).join('')+'</div>'+
      '<div class="h"><h3>返回格式</h3><i></i>'+button('schema',s.schema?'改为自由正文':'启用附加信息','settings')+'</div>'+
      (s.schema?'<p>自由正文 ＋ 可空的附加信息</p><details><summary>编辑附加信息 Schema</summary>'+
        area('schema',s.schema,'附加信息 Schema',9,'class="mono"')+button('addfield','添加字段','add','outline'):
        '<p>当前按自由正文读取。需要提取字段时可加上结构化附加信息。</p>')+(s.schema?'</details>':''):
    '<div class="settings"><div><h3>模型</h3>'+field(g,'model',s.model,r.model,'模型')+'</div><div><h3>思考强度</h3>'+field(g,'effort',s.effort,r.effort,'思考强度')+'</div></div>'+
      '<div id="issues">'+warnings(r.issues)+warnings(r.fallback,'sync')+'</div>'+
      '<div class="h group-title"><h3>输入材料 <small>'+s.parts.length+'</small></h3><i></i>'+button('json','编辑源码','terminal')+'</div>'+
      (s.parts.length?s.parts.map((p,i)=>material(g,p,i,s.parts.length,r.parts[i].text)).join(''):
      '<p class="nothing">上下文为空。可写入一段文字，或引用其他思考的返回。</p>')+
      '<div class="h tail">'+button('addpart','添加材料','add','outline')+button('bind:new','引用返回','link','violet')+'</div>'+
      '<details><summary>执行去向</summary>'+outlets(g,n)+button('connect','连接到其他节点','link','outline')+'</details>'
  return heading(n)+'<nav class="h">'+Object.entries(tabs).map(([k,t])=>button('tab:'+k,t,undefined,k===tab?'on':'')).join('')+'</nav><section>'+content+'</section>'
}
export function outlets(g:Graph,n:Block){
  const next=g.edges.map(([a,b],i)=>a!==n.id?'':'<div class="h outlet">'+icon('open',16)+esc(g.nodes.find(t=>t.id===b)?.name)+'<i></i>'+button('drop:'+i,'断开')+'</div>').join('')
  return next||'<p>没有后续执行连线。</p>'
}
