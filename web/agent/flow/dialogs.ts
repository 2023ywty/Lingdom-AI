import {esc,modal,opt,el} from '../../ui'
import {icon} from '../../marks'
import {symbols} from './canvas'
import {addSchemaField,paths} from './resolve'
import {kinds,type Block,type Graph,type Ref,type Desk,type Part,type Field} from './types'
import {button,pretty,roles} from './panel'

const input=(label:string,value='')=>'<label>'+label+'<input name="value" value="'+esc(value)+'" required autocomplete="off"></label>'
export function nameDialog(label:string,value:string,commit:(v:string)=>void){
  modal(label,input('名称',value),'确定',async data=>{
    const next=String(data.get('value')).trim()
    if(!next)throw Error('请输入名称')
    commit(next)
  })
}
export function addDialog(){
  modal('添加节点','<div class="pick-flow">'+Object.entries(kinds).map(([k,v])=>button('place:'+k,v,symbols[k])).join('')+'</div><p class="help">思考可以拼装和推演。判断、操作等节点先用来画图和记录，推演时手动经过。</p>')
}
export function library(d:Desk){
  modal('复用库',d.library.length?'<p class="help">引用会同步配置，跨图可分别指定来源节点。复制保留独立副本。模拟返回留在原节点。</p>'+d.library.map(t=>
    '<div class="reuse-flow">'+icon('pulse',17)+'<span>'+esc(t.name)+'</span>'+button('link:'+t.id,'引用','link')+button('copyNode:'+t.id,'复制','paper')+'</div>').join(''):
    '<p>尚未保存思考。选中一个思考节点，点「存为复用项」。</p>')
}
function verify(f:Field){
  if(typeof f==='string')return
  if(!f||typeof f.from!=='string'||typeof f.path!=='string'||typeof f.label!=='string')throw Error('引用需要 from、path、label')
}
export function sourceDialog(n:Block,commit:(parts:Part[])=>void){
  modal('编辑输入材料源码','<p class="help">按数组顺序拼装。value 可以是文本，也可以是引用。原始条目的 value 填入序列化的 JSON。</p>'+
    '<textarea class="flow-code" aria-label="材料源码" name="raw" spellcheck="false">'+esc(pretty(n.spec.parts))+'</textarea>','应用',async data=>{
      const list=JSON.parse(String(data.get('raw')))
      if(!Array.isArray(list))throw Error('需要一个数组')
      for(const p of list){
        if(typeof p?.role!=='string'||!Object.hasOwn(roles,p.role))throw Error('请检查材料的 role')
        verify(p.value)
      }
      commit(list)
    })
}
export function addField(schema:string,commit:(s:string)=>void){
  modal('添加附加信息字段',input('字段名称')+'<label>类型<select name="type">'+
    [['string','文本'],['number','数字'],['boolean','布尔值']].map(([k,t])=>opt(k,t)).join('')+'</select></label><p class="help">新字段为必填，已有字段保持原设置。</p>','添加',async data=>{
      commit(pretty(addSchemaField(schema,String(data.get('value')).trim(),String(data.get('type')))))
    })
}
export function refDialog(g:Graph,n:Block,value:Field,commit:(ref:Ref)=>void){
  const list=g.nodes.filter(b=>b.kind==='think')
  const old=typeof value==='string'?undefined:value
  const others=list.filter(t=>t!==n)
  modal('引用思考的返回','<label>来源节点<select name="from">'+[...others,n].map(t=>opt(t.id,t.name+(t===n?'（本节点上一次）':''),t.id===old?.from)).join('')+
    '</select></label><label>提取字段<select name="path"></select></label><p class="help" id="ref-help"></p>','引用',async data=>{
      const from=String(data.get('from')),path=String(data.get('path'))
      commit({from,path,label:list.find(t=>t.id===from)!.name})
    })
  const source=el('popup').querySelector<HTMLSelectElement>('[name=from]')!
  const field=el('popup').querySelector<HTMLSelectElement>('[name=path]')!
  function change(){
    field.innerHTML=paths(list.find(t=>t.id===source.value)!).map(p=>opt(p,p,p===old?.path)).join('')
    el('ref-help').textContent=source.value===n.id?'本节点首轮没有上一次返回。引用自身会使推演停在首轮。':'推演取来源最近一次完成的返回。这里仅传递信息，不连执行线。'
  }
  source.onchange=change;change()
}
