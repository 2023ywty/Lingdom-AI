import type {SearchArgs,SearchRecord} from '../server/search.ts'
import {searchAction,searches,searchRecord} from './client'
import {el,esc,help,json,modal,opt,problem,time} from './ui'

function links(r:SearchRecord,interactive:boolean){
  const urls=new Map<string,{title:string,ref?:string,extracted:boolean}>()
  function add(url:string,title:string,extracted:boolean,ref?:string){
    try{
      const u=new URL(url)
      if(!['https:','http:'].includes(u.protocol)||u.username||u.password||urls.has(u.href))return
      urls.set(u.href,{title:title||u.hostname,ref,extracted})
    }catch{/* malformed references remain available in the raw record */}
  }
  for(const row of r.results??[]){
    if(!row||typeof row!=='object'||!('url' in row)||typeof row.url!=='string')continue
    add(row.url,'title' in row&&typeof row.title==='string'?row.title:'',false,
      'ref_id' in row&&typeof row.ref_id==='string'?row.ref_id:undefined)
  }
  // Provider text may contain additional page headers even when results is empty.
  for(const m of (r.output??'').matchAll(/^([^\r\n]{1,500}) \((https?:\/\/[^\s]+)\)\r?$/gm))
    add(m[2],m[1],true)
  return [...urls].map(([url,{title,ref,extracted}])=>`<div class="source-card">
    <a class="source-link" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer" href="${esc(url)}">${esc(title)}<small>${esc(url)}</small></a>
    <div class="line"><small>${extracted?'从正文提取':esc(ref||'结构化来源')}</small>
    ${interactive?'<button type="button" class="under" data-source="'+esc(ref||url)+'">在此页查找</button>':''}</div></div>`).join('')
}
export function searchView(r:SearchRecord,interactive=false){
  const elapsed=r.ended?((r.ended-r.started)/1000).toFixed(2)+' 秒':'未见结束记录'
  const count=r.results?.length
  return `<div class="search-result">${help([r.model,elapsed,r.submitted?'已调用搜索客户端':'未见提交记录',
    count==null?'未返回结构化结果':count+' 项结构化结果'].join(' · '))}
    ${r.error?'<p class="error">'+esc(r.error)+'</p>':''}
    ${links(r,interactive)}
    ${r.output!=null?'<pre>'+esc(r.output||'（正文为空）')+'</pre>':''}
    <details><summary>完整搜索记录</summary>${json(r)}</details></div>`
}

const kinds={search_query:'网页搜索',literature_search_query:'论文搜索',image_query:'图片搜索',
  open:'打开网页',find:'在页面中查找',click:'访问编号链接',screenshot:'PDF 截图',raw:'组合指令 · JSON'}
export function openSearch(models:string[]){
  let session=crypto.randomUUID() as string,active:AbortController|undefined
  modal('网络搜索',`<div id="searchPanel">
    <div><label>操作<select id="kind">${Object.entries(kinds).map(([k,v])=>opt(k,v)).join('')}</select></label>
    <label><span id="queryLabel">查询词</span><textarea id="searchText" rows="3" required></textarea></label>
    <div id="filters"><label>限定域名<input id="domains" placeholder="可选，多个域名用空格分隔"></label>
    <label>最近天数<input id="days" type="number" min="1" placeholder="不限"></label></div>
    <label id="extra"><span></span><input id="parameter"></label>
    <label>附带文字<textarea id="context" rows="2" placeholder="留空不附带对话"></textarea></label>
    <details><summary>模型与返回量</summary>
    <label>模型<select id="searchModel">${models.map(x=>opt(x,x)).join('')}</select></label>
    <label>返回长度<select id="length">${opt('','默认')+opt('short','短')+opt('medium','中')+opt('long','长')}</select></label>
    <label>输出 Token 上限<input type="number" min="1" id="maxTokens" placeholder="4000"></label></details>
    ${help('使用本机订阅。查询和附带文字会发给搜索服务，本机保留记录。')}
    </div><div>
    <select aria-label="搜索历史" id="searchHistory"></select>
    <div id="searchResult">${help('可连续搜索、打开网页或在页面中查找。选择历史记录可接续该次搜索。')}</div>
    </div></div>`,'发起搜索',async(_,form)=>{
    const text=query.value.trim(),op=kind.value,extra=parameter.value.trim()
    let args:SearchArgs
    if(op==='raw'){
      try{args=JSON.parse(text)}catch{throw Error('请填写有效的 JSON 对象')}
      if(!args||typeof args!=='object'||Array.isArray(args))throw Error('请填写搜索指令对象')
    }else if(op.endsWith('_query')){
      const domains=value('domains').split(/[\s,，]+/).filter(Boolean)
      args={[op]:[{q:text,...(domains.length?{domains}:{}),...(value('days')?{recency:Number(value('days'))}:{})}]}
    }else{
      const item:SearchArgs={ref_id:text}
      if(op==='find')item.pattern=extra
      else if(extra)item[op==='open'?'lineno':op==='click'?'id':'pageno']=Number(extra)
      args={[op]:[item]}
    }
    if(value('context').trim())args.context=value('context')
    if(value('length'))args.response_length=value('length')
    if(value('maxTokens'))args.max_output_tokens=Number(value('maxTokens'))
    active=new AbortController()
    history.disabled=true
    result.textContent='正在查询…'
    try{
      const r=await searchAction({op:'web_search',model:value('searchModel'),session,args},active.signal)
      if(form.isConnected){result.innerHTML=searchView(r,true);await reload(r.key)}
    }catch(e){result.textContent=problem(e)}
    finally{active=undefined;history.disabled=false}
    return false
  })
  const value=(id:string)=>el<HTMLInputElement>(id).value
  const history=el<HTMLSelectElement>('searchHistory'),kind=el<HTMLSelectElement>('kind')
  const result=el('searchResult'),query=el<HTMLTextAreaElement>('searchText'),parameter=el<HTMLInputElement>('parameter')
  const reload=async(key='')=>{
    const rows=await searches()
    history.innerHTML=opt('','新搜索 · 最近记录')+rows.map(r=>opt(r.key,time(r.started)+' · '+(r.source?'行动':'手动')+' · '+r.label,r.key===key)).join('')
  }
  result.onclick=e=>{
    const ref=(e.target as HTMLElement).closest<HTMLElement>('[data-source]')?.dataset.source
    if(!ref||active)return
    kind.value='find'
    kind.dispatchEvent(new Event('change'))
    query.value=ref
    el<HTMLTextAreaElement>('context').value=''
    parameter.focus()
  }
  history.onchange=async()=>{
    const key=history.value
    if(!key){
      session=crypto.randomUUID()
      query.value=parameter.value=el<HTMLTextAreaElement>('context').value=''
      result.replaceChildren()
      return
    }
    try{
      const r=await searchRecord(key)
      if(history.value!==key||active)return
      session=r.session
      query.value=parameter.value=''
      result.innerHTML=searchView(r,true)
      el<HTMLSelectElement>('searchModel').value=r.model
      el<HTMLTextAreaElement>('context').value=''
    }catch(e){result.textContent=problem(e)}
  }
  kind.onchange=()=>{
    const op=kind.value,isQuery=op.endsWith('_query')
    const prompt={open:'定位行号（可选）',click:'链接编号',find:'查找文字',screenshot:'页码（从 0 开始）'}[op]
    el('queryLabel').textContent=isQuery?'查询词':op==='raw'?'指令对象':'来源引用或网址'
    el('filters').hidden=!isQuery
    el<HTMLInputElement>('days').disabled=!isQuery
    el('extra').hidden=!prompt
    el('extra').querySelector('span')!.textContent=prompt??''
    parameter.value=''
    parameter.disabled=!prompt
    parameter.type=op==='find'?'text':'number'
    parameter.min='0'
    parameter.required=!!prompt&&op!=='open'
    query.placeholder=op==='raw'?'{"search_query":[{"q":"Rust"}]}':isQuery?'输入查询词':'https://…'
  }
  kind.dispatchEvent(new Event('change'))
  el<HTMLDialogElement>('popup').addEventListener('close',()=>active?.abort(),{once:true})
  void reload().catch(e=>{result.textContent=problem(e)})
}
