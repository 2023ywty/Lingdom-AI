// Run against the fixed local service, never start a second server.
import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs'
import {storage,presets} from '../server/store.ts'
import {actions} from '../server/actions.ts'
import {query} from '../server/host.ts'
import {runtime,secret,ticket,url,root} from '../server/entry.ts'

const live=process.argv.includes('--live')
mkdirSync(runtime,{recursive:true})
const browser=await chromium.launch({channel:'msedge',headless:true})
const dir=mkdtempSync(join(runtime,'browser-'))
try{
  const page=await browser.newPage({viewport:{width:1440,height:900},reducedMotion:'reduce'})
  assert.equal((await page.request.get(url+'api/state')).status(),401)
  assert.equal((await page.request.post(url+'api/action',{headers:{origin:'https://example.invalid'},data:{op:'run'}})).status(),403)
  assert.equal((await page.request.get(url+'api/letter?id=bad')).status(),401)
  const errors:string[]=[]
  page.on('pageerror',err=>errors.push(err.message))
  page.on('response',r=>{if(r.status()>=400)errors.push(String(r.status())+' '+new URL(r.url()).pathname)})
  page.setDefaultTimeout(9000)
  const snap=async(name:string)=>{
    await page.screenshot({path:join(runtime,name+'.png')})
    assert.ok(await page.evaluate(()=>[document.documentElement,...document.querySelectorAll<HTMLElement>('#sheet,#body,#foot,#mast')].every(e=>e.scrollWidth<=e.clientWidth+1)),name+' horizontal overflow')
  }
  const click=(op:string,scope='')=>page.locator(scope+' [data-do="'+op+'"]').first().click()
  await page.goto(url+'#token='+ticket(secret()))
  await page.locator('#account [data-do=people]').waitFor()
  assert.equal(page.url(),url)
  await page.reload()
  await click('people','#account')
  await page.locator('#popup [data-id="默认"]').click()
  await page.locator('#account .name').filter({hasText:'默认'}).waitFor()
  await page.locator('#sheet .birth').waitFor()
  if(live){
    await click('launch','#navigation')
    await page.locator('#preset').selectOption({label:'GPT-6 Luna · low'})
    await page.locator('#system').fill('连接测试。只回复 CORE_OK，不调用工具。')
    assert.equal(await page.locator('#foot [data-do=run]').innerText(),'独立试跑')
    const action=page.waitForResponse(r=>r.url()===url+'api/action')
    await click('run','#foot')
    const {value:id}=await (await action).json()
    assert.ok(id)
    await page.locator('#monitor .tag').filter({hasText:'已结束'}).waitFor({timeout:95000})
    await page.locator('#monitor .answer').getByText('CORE_OK',{exact:true}).waitFor()
    await snap('result')
    await page.reload()
    await page.locator('.birth').waitFor()
    await click('records','#navigation')
    await page.locator('.record[data-id="'+id+'"]').waitFor()
    console.log('live',id)
  }
  // Use deterministic, disposable records for the remaining UI checks.
  const store=storage(dir,root)
  const control=actions(store,dir,()=>{throw Error('fixture cannot start a worker')})
  for(const name of ['甲','乙'])store.create(name,{wish:'页面测试'})
  mkdirSync(join(dir,'往来'),{recursive:true})
  writeFileSync(join(dir,'往来/亲自收发.json'),JSON.stringify(['乙']))
  const testId=store.prepare({name:'甲',mode:'trial',origin:store.profile('甲').origin,system:'示例文字',toolAccess:{send_letter:'off',clock_now:'initial'},...presets[1]})
  const write=(file:string,o:unknown)=>writeFileSync(join(dir,'行动','初念-'+testId,file),JSON.stringify(o))
  for(let i=1;i<=3;i++){
    write('请求-0'+i+'.json',{thought:'初念',keys:[],base:'示例文字',input:[]})
    write('回执-0'+i+'.json',{elapsed_ms:i*100,items:[{type:'message',content:[{text:'示例'+i}]}],usage:{total_tokens:10}})
  }
  write('思维/初念/心思.json',{...presets[1],base:'示例文字',parts:[]})
  store.finish(testId,'done')
  await page.route(url+'api/**',async route=>{
    const req=route.request(),u=new URL(req.url())
    try{
      const value=req.method()==='POST'&&u.pathname==='/api/action'?control.act(req.postDataJSON()):
        query(store,control.active(),u.pathname,u.searchParams.get('id')??'',u.searchParams.get('against')??'')
      assert.notEqual(value,undefined)
      await route.fulfill({json:{value}})
    }catch(e){await route.fulfill({status:400,json:{error:String(e instanceof Error?e.message:e)}})}
  })
  await page.reload()
  await page.locator('#sheet .birth').waitFor()
  await snap('origin')
  await click('people','#account')
  const yu=page.locator('#popup [data-id="乙"]')
  {
    await yu.click()
    await page.getByText('亲自收发 · 来信直接送达').waitFor()
    assert.equal(await page.locator('#navigation [data-do=launch]').count(),0)
    await click('compose')
    await page.selectOption('#popup select[name=to]','甲')
    await click('close')
    await click('people','#account')
  }
  await page.locator('#popup [data-id="甲"]').click()
  await page.locator('#sheet .wish').getByText('页面测试').waitFor()
  await click('images')
  await page.getByText('所有索引构成的结构',{exact:true}).waitFor()
  await click('close')
  await click('edit')
  assert.match(await page.locator('#popup textarea').inputValue(),/甲/)
  await click('close')
  await click('minds')
  await page.getByText('还没有保存心思',{exact:true}).first().waitFor()
  await click('close')
  await click('create','#corner')
  await page.locator('input[name=name]').fill('甲')
  await page.locator('#popup button[type=submit]').click()
  await page.locator('#popup .error').getByText('已有同名的灵').waitFor()
  assert.ok(errors.includes('400 /api/action'))
  errors.splice(errors.indexOf('400 /api/action'),1)
  await click('close')
  await click('mail','#navigation')
  await page.getByText('每 3 分钟处理一批').waitFor()
  await snap('mail')
  await click('systems')
  await page.getByText('系统上下文 · 收信寄信',{exact:true}).waitFor()
  await click('close')
  await click('configure')
  assert.ok(await page.locator('#popup select option').count()>=3)
  await click('close')
  await click('compose')
  await page.locator('#popup select[name=to]').selectOption('甲')
  assert.equal(await page.locator('#popup select[name=to] option[value=默认]').count(),0)
  await page.locator('#popup input[name=summary]').fill('查看寄信工具')
  await page.locator('#popup textarea[name=body]').fill('界面检查，不投递。')
  await snap('compose')
  await click('close')
  await click('records','#navigation')
  const count=await page.locator('.record').count()
  assert.equal(count,1)
  await snap('history')
  await page.locator('.record[data-id="'+testId+'"]').click()
  await page.locator('#monitor .round-item').nth(2).waitFor()
  await page.locator('#monitor .answer').getByText('示例3',{exact:true}).waitFor()
  assert.equal(await page.locator('#monitor .measure strong').nth(1).innerText(),'30')
  for(const block of await page.locator('#monitor .round-item').all()){
    await block.getByText('请求上下文',{exact:true}).first().click()
    assert.match(await block.innerText(),/Core 调用前/)
  }
  await snap('detail')
  await click('history')
  await page.locator('#popup summary').first().click()
  await click('close')
  await click('reuse')
  await page.locator('#system').waitFor()
  assert.match(await page.locator('#system').inputValue(),/示例文字/)
  assert.match(await page.locator('#preset option:checked').innerText(),/Luna · high/)
  await page.getByText('本次工具设置',{exact:true}).click()
  assert.equal(await page.locator('[data-tool=send_letter]').inputValue(),'off')
  assert.equal(await page.locator('[data-tool=clock_now]').inputValue(),'initial')
  await page.locator('[data-tool=send_letter]').selectOption('deferred')
  await click('clock')
  await page.locator('#notice').getByText(/服务器 UTC · .*Z/).waitFor()
  await snap('launch')
  await click('systems')
  await page.getByText('系统上下文 · 被唤醒',{exact:true}).waitFor()
  await click('close')
  for(const [width,height] of [[960,600],[1280,720],[1920,1080]]){
    await page.setViewportSize({width,height})
    for(const view of ['origin','records','mail','launch']){
      await click(view,'#navigation')
      const fits=await page.evaluate(()=>{
        const box=(id:string)=>document.getElementById(id)!.getBoundingClientRect()
        const panel=box('sheet'),lens=box('lens'),corner=box('corner')
        return panel.top>=box('mast').bottom&&panel.bottom<=innerHeight&&panel.right<=innerWidth
          &&corner.width>0&&corner.right<lens.left&&lens.right<panel.left&&box('welcome').right<=panel.left
          &&box('foot').bottom<=panel.bottom&&box('body').height>0
      })
      assert.ok(fits,view+' desktop layout at '+width)
    }
  }
  await page.locator('#preset').selectOption({label:'GPT-6 Luna · low'})
  await click('create','#corner')
  await page.locator('input[name=name]').fill('引用测试')
  await page.locator('textarea[name=idea]').fill('引用\n## 唤醒祈愿\n保留 $&')
  await page.locator('textarea[name=wish]').fill('实际祈愿')
  await page.locator('#popup button[type=submit]').click()
  await page.getByText('原点包含同名章节，以下显示完整原文。').waitFor()
  assert.match(await page.locator('#body pre').innerText(),/引用\n## 唤醒祈愿\n保留 \$&\n\n## 唤醒祈愿\n\n实际祈愿/)
  assert.deepEqual(errors,[])
  console.log('Edge: paired, reload, origin, edit form, Markdown fields, duplicate rejection, images, current mind, '+count+' records, mail, compose, receive settings, detail, reuse, desktop layouts OK')
}finally{await browser.close();rmSync(dir,{recursive:true,force:true})}
