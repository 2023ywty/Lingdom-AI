// Drive the deployed PC page with the real local actions and Core worker in a disposable data tree.
// No writable request from this test reaches the user's service. No extra application port.
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {existsSync,mkdirSync,mkdtempSync,rmSync} from 'node:fs'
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
const temp=mkdtempSync(join(runtime,'mail-fixture-')),dir=join(temp,'灵域·AI-数据'),cwd=join(temp,'codex-core')
mkdirSync(cwd)
mkdirSync(join(dir,'行动'),{recursive:true})
const store=storage(dir,root)
const intro="灵域，AI-native world，L'灵 est condamné à être libre。——To 灵"
store.saveSystem('收信寄信','',intro+'\n信件地址：\n对方留言：')
let at=Date.now(),runs=0
const control=actions(store,cwd,(_core,args)=>spawn(exe,['--ignored','--exact','mail_worker::run','--nocapture','--quiet'],{
  cwd,windowsHide:true,stdio:['pipe','pipe','pipe'],timeout:12000,
  env:{...process.env,CODEX_HOME:join(temp,'home'),CODEX_TEST_ENVIRONMENT:'local',NO_PROXY:'localhost,127.0.0.1,::1',
    OPENAI_API_KEY:'',CODEX_API_KEY:'',OPENAI_BASE_URL:'',CODEX_ACCESS_TOKEN:'',RUST_MIN_STACK:'8388608',
    TEST_ACTION:JSON.stringify(args),TEST_REPLY:['1','0','stall','stall','fail_after_mail','resume','branch','resume'][runs++]}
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
      const value=req.method()==='POST'&&u.pathname==='/api/action'?control.act(req.postDataJSON()):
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
  assert.equal(JSON.parse(last.output!).id,answer.id)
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
  const cut=control.act({op:'run',name:'甲',mode:'trial',system:intro,origin:store.profile('甲').origin,...presets[0]})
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
  assert.deepEqual(recovered.materials[0],{added:[],removed:[],content:[],source:[],order:null})
  assert.equal(recovered.measurements[0]?.identity?.thread,true)
  assert.equal(recovered.measurements[0]?.comparison?.sameKey,true)
  assert.deepEqual(recovered.measurements[0]?.comparison?.changes,[])
  assert.equal(recovered.requests.length,1)
  assert.deepEqual(recovered.requests[0].input,interrupted.requests[1].input)
  assert.equal(store.mail.list().length,before+1)
  console.log('寄信后第二次推理断流，恢复输入一致，信箱只增加一封。')
  const fork=control.act({op:'run',name:'甲',mode:'trial',system:intro,origin:store.profile('甲').origin,...presets[0]})
  for(let i=0;i<150&&control.active();i++)await pause(50)
  const branch=store.detail(fork)
  assert.equal(branch.summary.status,'done',branch.summary.error)
  const [a,b,c]=branch.requests
  assert.notEqual(a.thought,b.thought)
  assert.equal(b.thought,c.thought)
  assert.deepEqual(b.input.slice(0,a.input.length),a.input)
  assert.equal(JSON.parse(b.input.at(-1)!.output!).branched,true)
  assert.deepEqual(c.keys,['tool','原点.md'])
  assert.deepEqual(b.parts!.slice(0,a.parts!.length),a.parts)
  assert.equal(b.parts!.at(-1)?.source,branch.receipts[0].response_id)
  assert.deepEqual(c.parts!.map(p=>p.source),['select-context','原点.md'])
  assert.deepEqual(branch.history.find(h=>h.title===a.thought)?.heart?.parts.map(p=>p.key),a.keys)
  assert.equal(branch.history.find(h=>h.title===b.thought)?.thoughts.length,2)
  assert.ok(JSON.stringify(branch.events[0]).includes(b.thought))
  assert.deepEqual(branch.materials[1]?.added,['call/fork'])
  assert.deepEqual(branch.materials[2],{added:['原点.md'],removed:['origin-link','call/fork'],content:[],source:[],order:null})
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
  assert.deepEqual(varied.materials[0],recovered.materials[0])
  assert.equal(varied.requests[0].base,'compare')
  assert.deepEqual(varied.requests[0].input,a.input)
  assert.equal(varied.measurements[0]?.comparison?.sameKey,true)
  assert.equal(store.detail(fork).requests[0].base,intro)
  assert.throws(()=>control.act({op:'variant',id:cut,system:'x'}))
  assert.deepEqual(errors,[])
  console.log('Edge → 本机调用 → 甲寄信 → 乙独立收信、构思、寄信 → 下一批甲独立收信。2 封信，4 次 Core 回环请求，未使用订阅。')
}finally{
  await browser.close()
  await control.close()
  rmSync(temp,{recursive:true,force:true})
}
