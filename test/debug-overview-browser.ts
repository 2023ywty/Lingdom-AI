import assert from 'node:assert/strict'
import {join} from 'node:path'
import {chromium} from 'playwright-core'
import {secret,ticket,url,runtime} from '../server/entry.ts'
import type {TheaterView} from '../server/theater/contract.ts'

// Browser-only projection. Neither the run list nor a spirit is written to the server.
const browser=await chromium.launch({channel:'msedge',headless:true})
try{
  const p=await browser.newPage({reducedMotion:'reduce'})
  const faults:string[]=[]
  p.on('pageerror',e=>faults.push(e.message))
  p.setDefaultTimeout(4800)
  await p.route(url+'api/**',async route=>{
    const req=route.request()
    if(req.method()==='GET'||req.url()===url+'api/pair')return route.continue()
    faults.push(new URL(req.url()).pathname)
    return route.abort()
  })
  await p.goto(url+'debug?spirit='+encodeURIComponent('默认')+'#token='+ticket(secret()))
  await p.locator('#ov-track').waitFor()
  const nav=(op:string)=>p.locator('#navigation [data-do='+op+']').click()
  const sizes=[[1920,1080],[2560,1330],[1152,720],[1440,900]]
  const shot=async(label:string)=>{
    const {width}=p.viewportSize()!
    if(width>=1920||label==='chart')await p.screenshot({path:join(runtime,'debug-'+width+'-'+label+'.png')})
    const wide=await p.evaluate(()=>[document.documentElement,...document.querySelectorAll<HTMLElement>(
      '#side,#mast,#sheet,#body,#foot,.column,#ov-track,.ov-log,#commands,#matches,#popup'
    )].filter(n=>n.clientWidth&&n.scrollWidth>n.clientWidth+1).map(n=>[n.id||n.className,n.clientWidth,n.scrollWidth]))
    assert.deepEqual(wide,[],width+' '+label+': '+JSON.stringify(wide))
  }
  for(const [width,height] of sizes){
    await p.setViewportSize({width,height})
    for(const op of ['overview','launch','origin','system','records','mail','experiment','resources']){
      await nav(op)
      await shot(op)
    }
    await p.keyboard.press('/')
    await p.locator('#commands input').fill('设计 工作台')
    await p.getByRole('option',{name:/设计工作台/}).waitFor()
    await shot('find')
    await p.keyboard.press('Escape')
    await p.keyboard.press('Control+k')
    await p.locator('#commands input').fill('启蒙')
    await p.keyboard.press('Enter')
    await p.locator('#launch').waitFor()
    await p.locator('#launchModes button').last().click()
    await shot('reference')
    await p.locator('#launchModes button').first().click()
  }
  // Reuse real completed branch usage at the response boundary if a performance is present.
  const headers={authorization:'Bearer '+await p.evaluate(()=>localStorage.getItem('lingyu.core.access'))}
  const view:TheaterView=(await (await p.request.get(url+'api/theater',{headers})).json()).value
  const show=view.show
  if(show&&show.runs.length>=2){
    const rows=show.runs.toReversed().map(r=>({
      ...r,mode:'wake',name:show.cast.find(a=>a.id===r.actor)?.name??'',
      started:show.events.find(e=>e.run===r.id)?.at??0,
      rounds:r.received??r.round,counts:r,total:r.unknown?null:r.total
    }))
    await p.route(url+'api/state',async route=>{
      const response=await route.fetch(),json=await response.json()
      json.value.records=rows
      await route.fulfill({response,json})
    })
    await p.reload()
    await nav('overview')
    await p.locator('.ov-bars button').first().waitFor()
    for(const [width,height] of sizes){
      await p.setViewportSize({width,height})
      await nav('overview')
      const bar=p.locator('.ov-bars button').first()
      await bar.focus()
      await p.keyboard.press('ArrowRight')
      const second=p.locator('.ov-bars button').nth(1)
      assert.equal(await p.locator('#ov-track .ov-log .linked').getAttribute('data-id'),await second.getAttribute('data-id'))
      await shot('chart')
      await p.locator('[data-track=rounds]').click()
      await p.locator('#ov-track .ov-log button').first().hover()
      assert.equal(await p.locator('.ov-bars .linked').getAttribute('data-id'),rows[0].id)
      await shot('rounds')
      await p.locator('[data-track=tokens]').click()
      await p.locator('[data-track=local]').click()
      await p.locator('.ov-start').waitFor()
      await p.locator('[data-track=all]').click()
      await nav('resources')
      await shot('usage')
      assert.ok(await p.locator('.ov-log').evaluate(el=>Array.from(el.querySelectorAll('button span:is(:first-child,:nth-child(3),:last-child)')).every(e=>e.scrollWidth<=e.clientWidth+1)), 'usage column width at '+width)
      await p.locator('[data-filter=name]').first().click()
      await p.locator('#body').evaluate(n=>n.scrollTop=n.scrollHeight)
      await shot('filtered')
      await p.locator('[data-reset]').click()
    }
    console.log('Branch usage checked',rows.length)
  }
  assert.deepEqual(faults,[])
  console.log('Debug overview · navigation, command menu and sizing OK')
}finally{await browser.close()}
