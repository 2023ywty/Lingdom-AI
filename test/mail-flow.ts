// Drive the deployed PC page with the real local actions and Core worker in a disposable data tree.
// No writable request from this test reaches the user's service. No extra application port.
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {realpathSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {existsSync,mkdirSync,mkdtempDisposableSync,writeFileSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import {setTimeout as pause} from 'node:timers/promises'
import {chromium} from 'playwright-core'
import {actions} from '../server/actions.ts'
import {query} from '../server/host.ts'
import {storage,presets} from '../server/store.ts'
import {core,root,runtime,url} from '../server/entry.ts'

const exe=join(core,'cache/core-research-0.177.1/single_step.exe')
assert.ok(existsSync(exe),'先运行 single_step 离线探针')
mkdirSync(runtime,{recursive:true})
using fixture=mkdtempDisposableSync(join(runtime,'mail-fixture-'))
const temp=fixture.path,dir=join(temp,'灵域·AI-数据'),cwd=join(temp,'codex-core')
mkdirSync(cwd)
mkdirSync(join(temp,'home'))
mkdirSync(join(dir,'行动'),{recursive:true})
let searchFails=false
const store=storage(dir,root,async({id,model,args},_signal,submit)=>{
  const {context,...commands}=args
  submit({id,model,input:context,commands})
  if(searchFails)return {error:'搜索服务 HTTP 429'}
  return {output:'离线搜索正文',results:[{url:'https://doc.rust-lang.org/',title:'Rust 文档'}]}
})
const intro="灵域，AI-native world，L'灵 est condamné à être libre。——To 灵"
store.saveSystem('收信寄信','',intro+'\n信件地址：\n对方留言：')
using envProject=mkdtempDisposableSync(join(tmpdir(),'ly-env-test-'))
writeFileSync(join(envProject.path,'marker.txt'),'ATTACHED_FILE')
let at=Date.now(),runs=0
const control=actions(store,cwd,(_core,args)=>spawn(exe,['--ignored','--exact','mail_worker::run','--nocapture','--quiet'],{
  cwd,windowsHide:true,stdio:['pipe','pipe','pipe'],timeout:12000,
  env:{...process.env,CODEX_HOME:join(temp,'home'),CODEX_TEST_ENVIRONMENT:'local',NO_PROXY:'localhost,127.0.0.1,::1',
    OPENAI_API_KEY:'',CODEX_API_KEY:'',OPENAI_BASE_URL:'',CODEX_ACCESS_TOKEN:'',RUST_MIN_STACK:'8388608',
    TEST_PROJECT:envProject.path,TEST_ACTION:JSON.stringify(args),TEST_REPLY:['1','0','stall','stall','fail_after_mail','resume','branch','resume','batch','discover','confirm','confirm','confirm','input','input','input',
      'pause_post','continue','pause_branch','continue','pause_input','continue','elapsed','wait','wait','files','files','patch','patch','image','image','search','search','search','http','http','environment'][runs++]}
}),()=>at)
const browser=await chromium.launch({channel:'msedge',headless:true})
try{
  const page=await browser.newPage({viewport:{width:1440,height:900},reducedMotion:'reduce',serviceWorkers:'block'})
  const errors:string[]=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.setDefaultTimeout(5000)
  for(const name of ['甲','乙'])control.act({op:'create',name,fields:{}})
  await page.route('**/*',async route=>{
    const req=route.request(),u=new URL(req.url())
    if(!req.url().startsWith(url))return route.abort()
    if(req.method()==='GET'&&!u.pathname.startsWith('/api/'))return route.continue()
    try{
      const value=req.method()==='POST'&&u.pathname==='/api/action'?await control.act(req.postDataJSON()):
        query(store,control.active(),u.pathname,u.searchParams.get('id')??'',u.searchParams.get('against')??'')
      assert.notEqual(value,undefined)
      await route.fulfill({json:{value}})
    }catch(e){errors.push(String(e));await route.fulfill({status:400,json:{error:String(e)}})}
  })
  const click=(op:string)=>page.locator(`[data-do="${op}"]`).first().click()
  const tick=async()=>{
    const [e]=store.pending()
    assert.ok(e)
    at=e.due
    control.schedule()
    assert.equal(control.active()?.id,e.id)
    for(let i=0;control.active()&&i<150;i++)await pause(100)
    const record=store.detail(e.id)
    assert.equal(record.summary.status,'done',record.summary.error)
    return record
  }
  await page.goto(url)
  await page.locator('.birth').waitFor()
  await click('people')
  await page.locator('#popup [data-id="甲"]').click()
  await page.locator('#account .profile .name').getByText('甲',{exact:true}).waitFor()
  await click('mail')
  await click('compose')
  await page.selectOption('#popup [name=to]','乙')
  await page.fill('#popup [name=summary]','短讯甲')
  await page.fill('#popup [name=body]','# 甲的信\n\n正文甲 <strong>原文</strong>')
  await page.click('#popup button[type=submit]')
  await page.getByText('短讯甲',{exact:true}).waitFor()
  assert.equal(runs,0)
  await page.getByText('短讯甲',{exact:true}).click()
  await page.locator('#mail-trace').getByText(/待收信|等待收信/).waitFor()
  const first=await tick()
  assert.equal(first.summary.bodyAt,2)
  await page.locator('#mail-trace').getByText(/第 2 次请求含正文/).waitFor()
  await click('close')
  assert.equal(first.summary.name,'乙')
  assert.equal(first.requests.length,3)
  assert.ok(first.requests.every(r=>r.tools?.visible.includes('terminal')))
  assert.equal(first.requests[0].tools?.access?.environment,'deferred')
  assert.equal(first.requests[0].tools?.access?.http_request,'deferred')
  assert.equal(first.requests[0].tools?.access?.web_search,'deferred')
  assert.equal(first.events.length,3)
  for(const [i,events] of first.events.entries()){
    const names=events.map(row=>(row as {event:string[]}).event[0])
    assert.equal(names[0],'prepared')
    assert.ok(names.includes('completed'))
    assert.ok(names.includes('wire'),names.join(','))
    assert.ok(names.includes('wire_done'),names.join(','))
    const req=first.requests[i]
    assert.deepEqual(req.parts?.map(p=>p.key),req.keys)
    assert.equal(req.parts?.reduce((n,p)=>n+p.count,0),req.input.length)
    const wire=(events[names.indexOf('wire')] as {event:unknown[]}).event
    assert.deepEqual(wire[4],[{planned:[0,0],encoded:[0,1]}])
    assert.equal((wire[3] as {parts?:unknown}).parts,undefined)
    assert.deepEqual(names.slice(i<2?-3:-1),i<2?['receipt_saved','tool_begin','tool_end']:['receipt_saved'])
  }
  assert.equal(first.requests[0].base,`${intro}\n信件地址：[甲的来信](../../往来/信件/${first.summary.id}/正文.md)\n对方留言：短讯甲`)
  assert.ok(first.requests.every(r=>r.base===first.requests[0].base))
  assert.doesNotMatch(JSON.stringify(first.requests[0].input),/短讯甲/)
  assert.doesNotMatch(JSON.stringify(first.requests[0]),/正文甲/)
  assert.match(JSON.stringify(first.requests[1]),/正文甲/)
  const last=first.requests[2].input.at(-1)!
  assert.equal(last.type,'function_call_output')
  const [answer]=store.pending()
  assert.equal(JSON.parse(String(last.output!)).id,answer.id)
  assert.equal(answer.from,'乙')
  assert.equal(answer.due-at,180000)
  const second=await tick()
  assert.equal(second.summary.name,'甲')
  assert.equal(second.requests.length,1)
  assert.match(JSON.stringify(second.requests[0]),/短讯乙/)
  assert.doesNotMatch(JSON.stringify(second.requests[0]),/正文乙/)
  assert.equal(runs,2)
  assert.equal(store.pending().length,0)
  await page.reload()
  await click('mail')
  await page.getByText('短讯乙',{exact:true}).waitFor()
  await page.screenshot({path:join(runtime,'mail-fixture.png')})
  await page.getByText('短讯甲',{exact:true}).click()
  await page.locator('#popup').getByText(/第 2 次请求含正文/).waitFor()
  assert.match(await page.locator('#popup pre').innerText(),/正文甲 <strong>原文<\/strong>/)
  await page.locator('#popup [data-do=detail]').click()
  await page.locator('#monitor .round-item').nth(2).waitFor()
  await page.locator('#monitor .call').filter({hasText:'寄信 · 甲'}).first().waitFor()
  const round=page.locator('#monitor .round-item').nth(1)
  await round.getByText('工具 · 声明 '+first.requests[1].tools!.visible.length+' 项 · 进入处理 1 次',{exact:true}).click()
  await round.getByText('send_letter · 成功',{exact:true}).waitFor()
  await round.getByText('调用编号 · post',{exact:true}).waitFor()
  await round.getByText(/^推理时间线/).click()
  await round.getByText('编码后的请求 JSON',{exact:true}).click()
  const body=JSON.parse(await round.locator('details[open] details[open] pre').innerText())
  assert.equal(body.parallel_tool_calls,false)
  assert.match(JSON.stringify(body.input),/正文甲/)
  await round.getByText(/^Core 编码前后/).click()
  await round.getByText(/编码后新增 第 1 项（developer message）/).waitFor()
  await round.getByText('请求上下文',{exact:true}).click()
  await round.locator('.hint').filter({hasText:'来源 · '+first.receipts[0].response_id}).waitFor()
  const material=first.requests[1].parts!.find(p=>p.key.startsWith('call/'))
  assert.equal(material?.source,first.receipts[0].response_id)
  assert.equal(material?.count,first.receipts[0].items.length+1)
  await page.locator('#foot [data-do=letter]').click()
  await page.locator('#popup pre').getByText(/正文甲/).waitFor()
  let previous=''
  for(const stop of [false,true]){
    const id=previous?control.act({op:'retry',id:previous}):control.act({op:'run',name:'甲',mode:'trial',system:intro,origin:store.profile('甲').origin,...presets[0],timeout:stop?8:1})
    const marker=join(cwd,id+'.received')
    for(let i=0;i<100&&!existsSync(marker)&&control.active();i++)await pause(40)
    assert.ok(existsSync(marker),JSON.stringify(store.detail(id).summary))
    if(stop)control.act({op:'stop',id})
    for(let i=0;i<100&&control.active();i++)await pause(40)
    const d=store.detail(id)
    assert.equal(d.summary.status,stop?'stopped':'failed')
    assert.equal(d.forced,false)
    assert.ok(d.retryable)
    if(previous){
      assert.notEqual(id,previous)
      assert.equal(d.retryOf,previous)
      assert.equal(store.detail(previous).summary.status,'failed')
    }
    previous=id
    assert.equal(d.summary.total,null)
    assert.match(JSON.stringify(d.events),/"wire"/)
    assert.match(JSON.stringify(d.events),stop?/手动停止/:/单次推理超时/)
  }
  console.log('额外两次回环请求已确认接收，手动停止和单次超时均保留请求记录。')
  const before=store.mail.list().length
  const screen=await page.screenshot({clip:{x:0,y:0,width:60,height:48}})
  const urlImage='data:image/png;base64,'+screen.toString('base64')
  const images=[{url:urlImage,send:true},{url:urlImage,send:false}]
  const cut=await control.act({op:'run',images,name:'甲',mode:'trial',system:intro,origin:store.profile('甲').origin,...presets[0]})
  for(let i=0;i<150&&control.active();i++)await pause(50)
  const interrupted=store.detail(cut)
  assert.equal(interrupted.summary.status,'failed')
  assert.equal(interrupted.requests.length,2,interrupted.summary.error)
  assert.ok(interrupted.retryable)
  assert.equal(store.mail.list().length,before+1)
  const resumed=control.act({op:'retry',id:cut})
  for(let i=0;i<150&&control.active();i++)await pause(50)
  const recovered=store.detail(resumed)
  assert.equal(recovered.summary.status,'done',recovered.summary.error)
  assert.equal(recovered.retryRound,2)
  assert.deepEqual(recovered.images,interrupted.images)
  assert.equal(recovered.images.length,2)
  assert.equal(recovered.summary.steps,9)
  assert.deepEqual(recovered.materials[0],{added:[],removed:[],content:[],source:[],order:null})
  assert.equal(recovered.measurements[0]?.identity?.thread,true)
  assert.equal(recovered.measurements[0]?.comparison?.sameKey,true)
  assert.deepEqual(recovered.measurements[0]?.comparison?.changes,[])
  assert.equal(recovered.requests.length,1)
  assert.deepEqual(recovered.requests[0].input,interrupted.requests[1].input)
  assert.equal(store.mail.list().length,before+1)
  console.log('寄信后第二次推理断流，恢复输入一致，信箱只增加一封。')
  const fork=await control.act({op:'run',images,name:'甲',mode:'trial',system:intro,origin:store.profile('甲').origin,...presets[0]})
  for(let i=0;i<150&&control.active();i++)await pause(50)
  const branch=store.detail(fork)
  assert.equal(branch.summary.status,'done',branch.summary.error)
  const [a,b,c]=branch.requests
  assert.notEqual(a.thought,b.thought)
  assert.equal(b.thought,c.thought)
  assert.deepEqual(b.input.slice(0,a.input.length),a.input)
  assert.equal(JSON.parse(String(b.input.at(-1)!.output!)).branched,true)
  assert.deepEqual(c.keys,['tool','原点.md'])
  assert.deepEqual(b.parts!.slice(0,a.parts!.length),a.parts)
  assert.equal(b.parts!.at(-1)?.source,branch.receipts[0].response_id)
  assert.deepEqual(c.parts!.map(p=>p.source),['select-context','原点.md'])
  assert.deepEqual(branch.history.find(h=>h.title===a.thought)?.heart?.parts.map(p=>p.key),a.keys)
  assert.equal(branch.history.find(h=>h.title===b.thought)?.thoughts.length,2)
  assert.ok(JSON.stringify(branch.events[0]).includes(b.thought))
  assert.deepEqual(branch.materials[1]?.added,['call/fork'])
  assert.deepEqual(branch.materials[2],{added:['原点.md'],removed:['origin-link','图像/1','call/fork'],content:[],source:[],order:null})
  assert.deepEqual(store.compare(fork+':2',fork+':3').materials,branch.materials[2])
  assert.equal(store.compare(fork+':1',fork+':2').after.comparison?.prefix,branch.measurements[0]?.items)
  assert.throws(()=>store.compare(fork+':1',fork+':../2'))
  console.log('分支继承前缀，分支重选原点后父思维保持不变。')
  assert.ok(branch.canVary)
  const variation=control.act({op:'variant',id:fork,system:'compare'})
  for(let i=0;i<150&&control.active();i++)await pause(50)
  const varied=store.detail(variation)
  assert.equal(varied.summary.status,'done',varied.summary.error)
  assert.equal(varied.variantOf,fork)
  assert.deepEqual(varied.images,branch.images)
  assert.deepEqual(varied.materials[0],recovered.materials[0])
  assert.equal(varied.requests[0].base,'compare')
  assert.deepEqual(varied.requests[0].input,a.input)
  assert.equal(varied.measurements[0]?.comparison?.sameKey,true)
  assert.equal(store.detail(fork).requests[0].base,intro)
  assert.throws(()=>control.act({op:'variant',id:cut,system:'x'}))
  const batchId=control.act({op:'run',name:'甲',mode:'trial',system:intro,origin:store.profile('甲').origin,...presets[0]})
  for(let i=0;i<150&&control.active();i++)await pause(50)
  const batch=store.detail(batchId)
  assert.equal(batch.summary.status,'done',batch.summary.error)
  assert.deepEqual(batch.requests[0].tools,{registered:['select_context','send_letter','clock_now','request_input','clock_wait','files','write_file','apply_patch','view_image','terminal','web_search','http_request','environment'],visible:['select_context','send_letter','terminal'],
    access:{select_context:'initial',send_letter:'initial',clock_now:'deferred',request_input:'off',clock_wait:'off',files:'off',write_file:'off',apply_patch:'off',view_image:'off',terminal:'initial',web_search:'deferred',http_request:'deferred',environment:'deferred'}})
  const events=batch.events[0].map(r=>(r as {event:unknown[]}).event)
  assert.deepEqual(events.filter(e=>e[0]==='tool_end').map(e=>[e[1],e[3]]),[['select',true],['bad',false],['good',true],['check',true],['many',false]])
  assert.deepEqual(events.filter(e=>e[0]==='tool_rejected').map(e=>e[1]),['unknown'])
  const outputs=batch.requests[1].input.filter(i=>i.type==='function_call_output')
  assert.deepEqual(outputs.map(i=>i.call_id),['select','bad','unknown','good','check','many'])
  const results=outputs.map(i=>JSON.parse(String(i.output!)))
  assert.equal(results[1].sent,false)
  assert.ok(results[2].error)
  assert.equal(results[3].sent,true)
  assert.deepEqual(results[4].current,['tool','原点.md'])
  assert.deepEqual(results[5].results.map(r=>r.ok),[true,false,true,true])
  assert.deepEqual(results[5].results[3].result.current,['tool','原点.md','origin-link'])
  assert.deepEqual(events.filter(e=>e[0]==='tool_step_end').map(e=>[e[3],e[4]]),[[0,true],[1,false],[2,true],[3,true]])
  assert.equal(events.filter(e=>e[0]==='parallel_reads').length,1)
  assert.deepEqual(store.mail.list().filter(l=>'run' in l.source&&l.source.run===batchId).map(l=>l.id),[results[3].id])
  console.log('同一响应 6 个调用，5 个进入处理，1 个未执行，按编号返回 6 份结果。批内 4 步有 3 步成功。成功投递 1 次。')
  const found=control.act({op:'run',name:'甲',mode:'trial',system:intro,origin:store.profile('甲').origin,...presets[0],
    toolAccess:{send_letter:'deferred',clock_now:'off',terminal:'off'}})
  for(let i=0;i<150&&control.active();i++)await pause(50)
  const discovered=store.detail(found)
  assert.equal(discovered.summary.status,'done',discovered.summary.error)
  const [unloaded,after]=discovered.requests
  assert.deepEqual(unloaded.tools?.visible,['select_context'])
  assert.deepEqual(after.tools?.visible,['select_context','send_letter'])
  assert.deepEqual(after.input.slice(0,unloaded.input.length),unloaded.input)
  const outputs2=after.input.filter(i=>i.type==='function_call_output').map(i=>JSON.parse(String(i.output!)))
  assert.deepEqual(Object.keys(outputs2[0].available).sort(),['environment','http_request','select_context','send_letter','web_search'])
  assert.ok(outputs2[1].error)
  assert.deepEqual(outputs2[2].loaded,['send_letter'])
  assert.match(outputs2[3].error,/not loaded/)
  assert.deepEqual(store.mail.list().filter(l=>'run' in l.source&&l.source.run===found).map(l=>l.source),[{run:found,call:'delivered'}])
  console.log('按需寄信保留原前缀，关闭的时钟不入目录，同轮提前使用寄信被拒，下一轮投递一次。')
  for(const decision of ['deny','allow','stop']){
    const id=control.act({op:'run',name:'甲',mode:'trial',system:intro,origin:store.profile('甲').origin,...presets[0],
      toolAccess:{clock_now:'initial'},confirmTools:['send_letter']})
    for(let i=0;i<100&&!control.active()?.pending;i++)await pause(30)
    const pending=control.active()?.pending
    assert.ok(pending,JSON.stringify(store.detail(id).summary))
    const {token}=pending
    assert.equal(pending.tool,'send_letter')
    const sent=()=>store.mail.list().filter(l=>'run' in l.source&&l.source.run===id)
    assert.equal(sent().length,0)
    assert.throws(()=>control.act({op:'decide',id,token:token+'x',allow:true}),/无效/)
    if(decision==='deny'){
      await page.reload()
      await page.locator('#monitor .approval').waitFor()
      assert.match(await page.locator('.approval pre').innerText(),/<b>正文<\/b>/)
      await page.locator('.approval [data-do=deny]').click()
    }else if(decision==='allow')control.act({op:'decide',id,token,allow:true})
    else control.act({op:'stop',id})
    for(let i=0;i<150&&control.active();i++)await pause(30)
    const d=store.detail(id)
    assert.equal(d.summary.status,decision==='stop'?'stopped':'done',d.summary.error)
    assert.equal(d.forced,false)
    assert.throws(()=>control.act({op:'decide',id,token,allow:true}))
    assert.equal(sent().length,decision==='allow'?1:0)
    const log=d.events[0].map(e=>(e as {event:unknown[]}).event)
    assert.deepEqual(log.filter(e=>e[0]==='approval').map(e=>e[3]),['waiting',decision==='allow'?'allowed':decision==='deny'?'denied':'cancelled'])
    const pair=log.find(e=>e[0]==='parallel_reads')
    assert.ok(pair)
    assert.deepEqual(pair.slice(1).map(e=>(e as unknown[])[0]),['at','read'])
    if(decision==='stop')assert.equal(d.requests.length,1)
    else{
      const returns=d.requests[1].input.filter(i=>i.type==='function_call_output')
      assert.deepEqual(returns.map(i=>i.call_id),['at','read','write'])
      assert.equal(JSON.parse(String(returns[2].output!)).sent,decision==='allow')
    }
  }
  console.log('独立时钟和心思对照并行分发，模型回执有序。寄信逐次确认、刷新后拒绝、停止及过期凭据检查通过。')
  for(const decision of ['answer','skip','stop']){
    const id=control.act({op:'run',name:'甲',mode:'trial',system:intro,origin:store.profile('甲').origin,...presets[0],
      toolAccess:{request_input:'initial'}})
    for(let i=0;i<100&&!control.active()?.pending;i++)await pause(30)
    const token=control.active()?.pending?.token
    assert.ok(token,JSON.stringify(store.detail(id).summary))
    assert.throws(()=>control.act({op:'decide',id,token,allow:true}))
    assert.throws(()=>control.act({op:'input',id,token,text:' '}))
    assert.throws(()=>control.act({op:'input',id:id+'x',token,text:'x'}))
    assert.throws(()=>control.act({op:'input',id,token:token+'x',text:'x'}))
    await page.reload()
    await page.locator('#toolInput').waitFor()
    assert.match(await page.locator('.approval').innerText(),/<b>颜色<\/b>/)
    const text='  青\n<b>绿</b>  '
    if(decision==='answer'){
      await page.locator('#toolInput').fill(text)
      await pause(850)
      assert.equal(await page.locator('#toolInput').inputValue(),text)
    }
    await page.locator('[data-do='+decision+']').first().click()
    for(let i=0;i<150&&control.active();i++)await pause(30)
    assert.throws(()=>control.act({op:'input',id,token,text}))
    const d=store.detail(id)
    assert.equal(d.summary.status,decision==='stop'?'stopped':'done',d.summary.error)
    const log=d.events[0].map(e=>(e as {event:unknown[]}).event)
    assert.deepEqual(log.filter(e=>e[0]==='input').map(e=>e[3]),['waiting',decision==='answer'?'answered':decision==='skip'?'skipped':'cancelled'])
    if(decision==='stop')assert.equal(d.requests.length,1)
    else{
      const item=d.requests[1].input.at(-1)!
      assert.equal(item.call_id,'question')
      assert.deepEqual(JSON.parse(String(item.output!)),decision==='answer'?{text}:{error:'已跳过本次问题'})
    }
  }
  console.log('刷新后输入、多行原文、跳过、停止与过期标识通过。')
  for(const mode of ['post','branch','input']){
    const id=await control.act({op:'run',images,name:'甲',mode:'trial',system:intro,origin:store.profile('甲').origin,...presets[0],
      steps:mode==='input'?5:1,toolAccess:{request_input:'initial'}})
    if(mode==='input'){
      for(let i=0;i<100&&!control.active()?.pending;i++)await pause(30)
      assert.ok(control.active()?.pending)
      await page.reload()
      await page.locator('#toolInput').fill('青色')
      await page.locator('[data-do=pause]').click()
      await page.getByText(/^已请求本轮后暂停/).waitFor()
      assert.equal(await page.locator('#toolInput').inputValue(),'青色')
      await page.locator('[data-do=answer]').click()
    }
    for(let i=0;i<150&&control.active();i++)await pause(30)
    const saved=storage(dir,root).detail(id)
    assert.equal(saved.summary.status,'paused',JSON.stringify({mode,summary:saved.summary,active:control.active()}))
    assert.equal(saved.requests.length,1)
    assert.equal(saved.pause?.reason,mode==='input'?'manual':'budget')
    const next=saved.history.find(h=>h.title===saved.pause!.thought)!.heart!
    const parts=next.parts.flatMap(p=>p.items)
    const sent=()=>store.mail.list().filter(l=>'run' in l.source&&l.source.run===id)
    const text=mode==='post'?'追加原文\n  第二行':''
    if(mode==='post'){
      assert.equal(sent().length,1)
      assert.equal(JSON.parse(String(parts.at(-1)!.output!)).id,sent()[0].id)
      await page.reload()
      await page.locator('#navigation [data-do=records]').click()
      await page.locator('.record[data-id="'+id+'"]').click()
      await page.locator('#monitor [data-do=environment]').click()
      await page.locator('#envOverview').getByText(/Windows/).first().waitFor()
      await page.locator('#envPath').fill(envProject.path)
      await page.locator('#envEdits').fill('LY_RESUMED=kept')
      await page.locator('#envSave').click()
      await page.locator('#monitor').getByText('环境变化 · 1',{exact:true}).waitFor()
      const revision=store.detail(id).environmentChanges!
      assert.equal(revision.length,1)
      assert.equal(revision[0].directory,realpathSync.native(envProject.path))
      await assert.rejects(control.act({op:'environment',id,after:1,revision:0,args:{op:'change',directory:envProject.path}}),/暂停点/)
      const newStore=storage(dir,root)
      assert.equal(newStore.terminalScope(id).variables?.LY_RESUMED,'kept')
      const term=await control.act({op:'terminal',id,args:{op:'start',command:'Write-Output $env:LY_RESUMED; Get-Content marker.txt',waitMs:5000}})
      assert.ok('output' in term&&/kept[\s\S]*ATTACHED_FILE/.test(term.output.map(x=>x.text).join('')))
      await page.locator('[data-do=resume]').click()
      await page.locator('#popup textarea[name=text]').fill(text)
      await page.locator('#popup button[type=submit]').click()
      await page.locator('#monitor .tag').filter({hasText:'已结束'}).waitFor()
    }else{
      if(mode==='branch')assert.notEqual(saved.pause!.thought,'初念')
      if(mode==='input')assert.equal(JSON.parse(String(parts.at(-1)!.output!)).text,'青色')
      assert.equal(control.act({op:'resume',id,after:1,steps:2}),id)
    }
    for(let i=0;i<150&&control.active();i++)await pause(30)
    const d=store.detail(id)
    assert.equal(d.summary.status,'done',JSON.stringify(d.summary))
    assert.equal(d.requests.length,2)
    assert.equal(d.requests[1].thought,saved.pause!.thought)
    assert.deepEqual(d.requests[1].keys.filter(k=>k.startsWith('图像/')),['图像/1'])
    assert.equal(d.measurements[1]?.identity?.thread,true)
    assert.deepEqual(d.requests[1].input.slice(0,parts.length),parts)
    assert.deepEqual(d.receipts[0],saved.receipts[0])
    if(mode==='post'){
      assert.ok(d.requests[1].tools?.visible.includes('files'))
      assert.ok(d.requests[1].tools?.visible.includes('apply_patch'))
      assert.equal(d.requests[1].input.filter(i=>i.type==='additional_tools').length>1,true)
    }else assert.equal(d.requests[1].input.length,parts.length+(text?1:0))
    if(text)assert.equal(d.requests[1].input.at(-1)?.content?.[0].text,text)
    assert.throws(()=>control.act({op:'resume',id,after:1,steps:1}),/失效/)
    assert.equal(sent().length,mode==='post'?1:0)
  }
  console.log('单步投递、刷新后网页追加输入、分支续发、交互中暂停均沿用原线程，投递仅一次。')
  for(const end of ['elapsed','interrupted','cancelled']){
    const id=control.act({op:'run',name:'甲',mode:'trial',system:intro,origin:store.profile('甲').origin,...presets[0],
      toolAccess:{clock_wait:'initial'}})
    if(end!=='elapsed'){
      for(let i=0;i<150&&!control.active()?.pending;i++)await pause(30)
      const p=control.active()?.pending
      assert.ok(p?.wait)
      assert.throws(()=>control.act({op:'input',id,token:p.token,text:'x'}))
      assert.throws(()=>control.act({op:'decide',id,token:p.token,allow:true}))
      assert.throws(()=>control.act({op:'wake',id:'workbench',token:p.token}))
      assert.throws(()=>control.act({op:'wake',id,token:p.token+'x'}))
      if(end==='interrupted'){
        await page.reload()
        await page.locator('[data-do=wake]').click()
      }else control.act({op:'stop',id})
    }
    for(let i=0;i<150&&control.active();i++)await pause(30)
    const d=store.detail(id)
    assert.equal(d.summary.status,end==='cancelled'?'stopped':'done',JSON.stringify(d.summary))
    const log=d.events[0].map(e=>(e as {event:unknown[]}).event)
    assert.deepEqual(log.filter(e=>e[0]==='wait').map(e=>e[3]),['waiting',end])
    if(end==='cancelled')assert.equal(d.requests.length,1)
    else{
      const item=d.requests[1].input.at(-1)!
      assert.equal(item.call_id,'timer')
      const result=JSON.parse(String(item.output!))
      assert.deepEqual(log.find(e=>e[0]==='tool_end')?.[4],result)
      assert.equal(result.reason,end)
      assert.equal(result.elapsedMs>=result.ms,end==='elapsed')
    }
  }
  for(const allow of [false,true]){
    using sample=mkdtempDisposableSync(join(tmpdir(),'ly-core-project-'))
    const directory=sample.path,target=join(directory,'记录.txt')
    writeFileSync(join(directory,'样本.md'),'来自项目的文字')
    const id=control.act({op:'run',name:'甲',mode:'trial',system:intro,origin:store.profile('甲').origin,...presets[0],
      directory,confirmTools:['write_file']})
    for(let i=0;i<150&&!control.active()?.pending;i++)await pause(30)
    assert.equal(control.active()?.pending?.tool,'write_file')
    assert.equal(existsSync(target),false)
    await page.reload()
    await page.locator(allow?'[data-do=allow]':'[data-do=deny]').click()
    for(let i=0;i<150&&control.active();i++)await pause(30)
    const d=store.detail(id)
    assert.equal(d.summary.status,'done',d.summary.error)
    const replies=d.requests[1].input.filter(r=>r.type==='function_call_output')
    assert.deepEqual(replies.map(r=>r.call_id),['see','save'])
    assert.equal(JSON.parse(String(replies[0].output!)).text,'来自项目的文字')
    assert.equal(existsSync(target),allow)
    if(allow){
      assert.equal(readFileSync(target,'utf8'),'真实落盘')
      assert.ok(JSON.parse(String(replies[1].output!)).created)
    }else assert.match(String(replies[1].output!),/未获允许/)
  }
  for(const stale of [true,false]){
    using sample=mkdtempDisposableSync(join(tmpdir(),'ly-approve-patch-'))
    const directory=sample.path,target=join(directory,'样本.md')
    writeFileSync(target,'旧行\r\n')
    const id=control.act({op:'run',name:'甲',mode:'trial',system:intro,origin:store.profile('甲').origin,...presets[0],
      directory,confirmTools:['write_file']})
    for(let i=0;i<180&&!control.active()?.pending;i++)await pause(30)
    const pending=control.active()?.pending
    assert.equal(pending?.tool,'apply_patch')
    assert.match(pending!.preview!.changes[0].diff,/\+新行/)
    await page.reload()
    await page.locator('#monitor .approval .minus').waitFor()
    assert.equal(await page.locator('#monitor .approval .minus').textContent(),'-旧行')
    assert.equal(await page.locator('#monitor .approval .plus').textContent(),'+新行')
    assert.equal(readFileSync(target,'utf8'),'旧行\r\n')
    if(stale)writeFileSync(target,'外部修改')
    await page.locator('#monitor [data-do=allow]').click()
    for(let i=0;i<150&&control.active();i++)await pause(30)
    const d=store.detail(id)
    assert.equal(d.summary.status,'done',d.summary.error)
    const result=JSON.parse(String(d.requests[1].input.find(r=>r.call_id==='edit'&&r.type==='function_call_output')!.output!))
    if(stale)assert.match(result.error,/变化/)
    else assert.equal(result.applied,true)
    assert.equal(readFileSync(target,'utf8'),stale?'外部修改':'新行\r\n')
    assert.ok(d.events[0].some(r=>(r as {event:unknown[]}).event[0]==='patch'))
  }
  for(const allow of [false,true]){
    using project=mkdtempDisposableSync(join(tmpdir(),'ly-image-'))
    const directory=project.path
    const png=await page.screenshot({clip:{x:0,y:0,width:140,height:56}})
    writeFileSync(join(directory,'样本.png'),png)
    const url='data:image/png;base64,'+png.toString('base64')
    const id=await control.act({op:'run',name:'甲',mode:'trial',system:intro,origin:store.profile('甲').origin,...presets[0],
      directory,confirmTools:['files'],images:[{url,send:true},{url,send:false}]})
    for(let i=0;i<180&&!control.active()?.pending;i++)await pause(30)
    assert.equal(control.active()?.pending?.tool,'view_image',store.detail(id).summary.error)
    await page.reload()
    await page.locator(allow?'[data-do=allow]':'[data-do=deny]').click()
    for(let i=0;i<150&&control.active();i++)await pause(30)
    const d=store.detail(id)
    assert.equal(d.summary.status,'done',d.summary.error)
    assert.deepEqual(d.requests[0].keys,['tool','origin-link','图像/1'])
    assert.equal(d.images.length,2)
    assert.equal(d.requests[0].input.at(-1)?.content?.[0].image_url,d.images[0].url)
    const output=d.requests[1].input.find(x=>x.type==='function_call_output'&&x.call_id==='see')!.output
    if(allow){
      assert.ok(Array.isArray(output))
      assert.equal(output[0].type,'input_image')
      assert.equal(output[0].detail,'original')
      assert.match(output[0].image_url!,/^data:image\/png;base64,/)
    }else assert.match(String(output),/未获允许/)
  }
  for(const allow of [false,true]){
    const before=store.search.recent().length
    const id=control.act({op:'run',name:'甲',mode:'trial',system:intro,origin:store.profile('甲').origin,...presets[0],confirmTools:['web_search']})
    for(let i=0;i<180&&!control.active()?.pending;i++)await pause(30)
    const pending=control.active()?.pending
    assert.equal(pending?.tool,'web_search',store.detail(id).summary.error)
    assert.equal(store.search.recent().length,before)
    await page.reload()
    await page.locator(allow?'[data-do=allow]':'[data-do=deny]').click()
    for(let i=0;i<150&&control.active();i++)await pause(30)
    const d=store.detail(id)
    assert.equal(d.summary.status,'done',d.summary.error)
    assert.ok(!d.requests[0].tools?.visible.includes('web_search'))
    assert.ok(d.requests[1].tools?.visible.includes('web_search'))
    const output=d.requests[2].input.find(i=>i.type==='function_call_output'&&i.call_id==='query')!.output
    assert.equal(store.search.recent().length,before+Number(allow))
    if(!allow){assert.match(String(output),/未获允许/);continue}
    const entry=store.search.read(store.search.recent()[0].key)
    assert.deepEqual(entry.source,{run:id,call:'query',round:2})
    assert.equal(entry.request?.id,d.requests[1].thread_id)
    assert.equal(entry.request?.input,'仅这段文字')
    assert.deepEqual(output,[{type:'input_text',text:'离线搜索正文'}])
    assert.ok(!JSON.stringify(d.requests[2].input).includes('Rust 文档'))
  }
  searchFails=true
  const failedQuery=control.act({op:'run',name:'甲',mode:'trial',system:intro,origin:store.profile('甲').origin,...presets[0]})
  for(let i=0;i<180&&control.active();i++)await pause(30)
  const failure=store.detail(failedQuery)
  assert.equal(failure.summary.status,'done',failure.summary.error)
  assert.match(String(failure.requests[2].input.find(i=>i.type==='function_call_output'&&i.call_id==='query')!.output),/429/)
  assert.ok(failure.events[1].some(row=>(row as any).event[0]==='tool_end'&&(row as any).event[3]===false))
  for(const confirm of [true,false]){
    const id=control.act({op:'run',name:'甲',mode:'trial',system:intro,origin:store.profile('甲').origin,...presets[0],
      confirmTools:confirm?['http_request']:[]})
    if(confirm){
      for(let i=0;i<180&&!control.active()?.pending;i++)await pause(30)
      assert.equal(control.active()?.pending?.tool,'http_request')
      await page.reload()
      await page.locator('[data-do=deny]').click()
    }
    for(let i=0;i<180&&control.active();i++)await pause(30)
    const d=store.detail(id)
    assert.equal(d.summary.status,'done',d.summary.error)
    assert.ok(!d.requests[0].tools?.visible.includes('http_request'))
    assert.ok(d.requests[1].tools?.visible.includes('http_request'))
    const result=String(d.requests[2].input.find(i=>i.type==='function_call_output'&&i.call_id==='get')!.output)
    if(confirm){
      assert.match(result,/未获允许/)
      assert.equal(store.http.recent().length,0)
    }else{
      assert.match(result,/lingyu-core/)
      assert.equal(store.http.recent().length,1)
      assert.deepEqual(store.http.recent()[0].source,{run:id,call:'get',round:2})
    }
  }
  const envId=control.act({op:'run',name:'甲',mode:'trial',system:intro,origin:store.profile('甲').origin,...presets[0]})
  for(let i=0;i<250&&control.active();i++)await pause(30)
  const envRun=store.detail(envId)
  assert.equal(envRun.summary.status,'done',envRun.summary.error)
  assert.equal(envRun.summary.project?.directory,realpathSync.native(envProject.path))
  assert.ok(!envRun.requests[0].tools?.visible.includes('environment'))
  assert.ok(envRun.requests[1].tools?.visible.includes('environment'))
  assert.ok(!envRun.requests[1].tools?.visible.includes('files'))
  assert.ok(envRun.requests[2].tools?.visible.includes('files'))
  assert.ok(envRun.requests[2].tools?.visible.includes('apply_patch'))
  assert.match(String(envRun.requests[3].input.find(i=>i.type==='function_call_output'&&i.call_id==='read_env')!.output),/ATTACHED_FILE/)
  const envVariant=store.variant(envId,'control')
  assert.equal(store.detail(envVariant.id).summary.project,undefined)
  store.finish(envVariant.id,'stopped')
  console.log('环境按需加载、首次接入新增文件工具、实际读取与续发通过。')
  console.log('HTTP 按需加载、拒绝未发送、默认直连固定端口与续发通过。')
  console.log('搜索按需加载、逐次拒绝与允许、指定文字、结构化来源和正文分离通过。')
  console.log('首轮附图、候选图片、项目看图逐次允许与拒绝、原生图片回执通过。')
  console.log('补丁差异、重载确认、版本冲突、成功回执与 CRLF 保留通过。')
  console.log('项目读写默认加载，刷新后拒绝或批准真实写入，回执顺序通过。')
  console.log('等待到时、重载后提前结束、完整回执续发及停止不续发通过。')
  assert.deepEqual(errors,[])
  console.log('Edge → 本机调用 → 甲寄信 → 乙独立收信、构思、寄信 → 下一批甲独立收信。2 封信，4 次 Core 回环请求，未使用订阅。')
}finally{
  await browser.close()
  await control.close()
}
