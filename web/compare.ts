import {compare} from './client'
import {btn,esc,help,modal,n,notify} from './ui'

export function describeMaterials(diff:Awaited<ReturnType<typeof compare>>['materials']){
  if(!diff)return help('缺少完整的材料分组，无法核对材料变化。')
  const {added,removed,source,content,order}=diff
  const line=(label:string,keys:string[])=>keys.length?help(label+' · '+keys.join('、')):''
  const changes=line('选入',added)+line('移出',removed)+line('来源改变',source)+line('内容改变',content)+
    (order?help('共同材料换序 · '+order.from.join('、')+' → '+order.to.join('、')):'')
  return changes?'<h3>构思材料变化</h3>'+changes:help('构思材料相同')
}

let pinned=''
export const equality=(same:boolean|null)=>same==null?'未知':same?'相同':'不同'
const controls=(ref:string)=>btn('pin',ref===pinned?'取消参照':'设为参照','under',undefined,ref)+
  (pinned&&pinned!==ref?btn('compare','与参照对比','under',undefined,ref):'')
export const comparison=(ref:string)=>'<div class="row" data-sample="'+esc(ref)+'">'+controls(ref)+'</div>'

export function pin(ref:string){
  pinned=pinned===ref?'':ref
  for(const row of document.querySelectorAll<HTMLElement>('[data-sample]'))row.innerHTML=controls(row.dataset.sample!)
  notify(pinned?'已设为参照，可打开其他记录对比':'已取消参照')
}
export async function showComparison(ref:string){
  if(!pinned)return
  const {before,after,system,materials}=await compare(pinned,ref)
  const section=(label:string,m:typeof after)=>{
    const u=m.usage
    return '<h3>'+label+' · '+esc(m.model)+' · '+esc(m.effort)+'</h3>'+
      help('行动 '+m.ref.split(':')[0]+' · 第 '+m.ref.split(':')[1]+' 次推理')+
      help('思维 '+m.thought)+help(m.items+' 项 · 输入 '+n(m.inputBytes)+' B · 工具声明 '+n(m.declarationBytes)+' B')+
      help('输入 '+n(u?.input_tokens)+' Token · 缓存命中 '+n(u?.cached_input_tokens)+' Token')
  }
  const c=after.comparison!,i=after.identity!
  modal('请求对比',help('线程'+equality(i.thread)+' · 会话'+equality(i.session)+' · 回合'+equality(i.turn)+' · 缓存键'+equality(c.sameKey))+
    describeMaterials(materials)+
    help(c.changes.length?'相同前缀 '+c.prefix+' 项。'+c.changes.join(' / '):'编码后的 input 全部相同')+
    help(!system?'系统文字缺少记录':system.equal?'系统文字相同':
      '系统文字从第 '+(system.offset+1)+' 个字符开始不同。变化区间 '+system.before.length+' → '+system.after.length+' 字符。'+JSON.stringify(system.before.text)+' → '+JSON.stringify(system.after.text))+
    section('参照',before)+section('当前',after))
}
