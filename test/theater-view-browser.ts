import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {chromium} from 'playwright-core'
import {secret,ticket,url,runtime} from '../server/entry.ts'
import type {Performance} from '../server/theater/contract.ts'
import type {Capture} from '../web/agent/trace.ts'

// Read at the real port, using a recorded fixture for the two-party states. No performance commands.
const b=await chromium.launch({channel:'msedge',headless:true})
try{
  const p=await b.newPage({deviceScaleFactor:.55})
  p.setDefaultTimeout(5500)
  const errors:string[]=[]
  p.on('pageerror',e=>errors.push(e.message))
  p.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+new URL(r.url()).pathname)})
  await p.route(url+'api/**',r=>{
    if(r.request().method()==='GET'||new URL(r.request().url()).pathname==='/api/pair')return r.continue()
    errors.push('unexpected write');return r.abort()
  })
  const q=(sel:string)=>p.locator(sel)
  const screens=async(key:string)=>{
    for(const [width,height] of [[2560,1330],[1920,1080],[1440,900],[1152,720]]){
      await p.setViewportSize({width,height})
      await p.screenshot({path:join(runtime,'theater-view-'+key+'-'+width+'.png')})
      const wide=await q('body,#workspace,#desk,#content,#title,#top,.roll,.still,#public,.op-pane,.op-bar,.op-grid,.split,.logs>.column').evaluateAll(list=>list.filter(e=>e.scrollWidth>e.clientWidth+1).map(e=>[e.id||e.className,e.scrollWidth-e.clientWidth]))
      assert.deepEqual(wide,[],key+' '+width+' '+JSON.stringify(wide))
    }
  }
  await p.goto(url+'theater#token='+ticket(secret()))
  await q('#library [data-do=new]').waitFor()
  const office=q('#library [data-do=show]').filter({hasText:/灵域科技/}).filter({hasText:/已落幕/}).first()
  if(await office.count()){
    await office.click()
    await q('#score circle.cursor').waitFor()
    const count=await q('#public article').count()
    assert.equal(await q('#score option').count(),count)
    assert.equal(await q('#score circle:not(.cursor)').count(),count)
    const lane=q('.score-graph svg')
    const dims=await lane.boundingBox()
    assert.ok(dims&&dims.width>150&&dims.height>10)
    await lane.click({position:{x:dims.width*.42,y:dims.height/2}})
    const at=Number(await q('#score select').inputValue())
    assert.equal(at,Math.floor(.42*count))
    await q('.score-graph').press('ArrowRight')
    assert.equal(Number(await q('#score select').inputValue()),at+1)
    await p.reload()
    await q('#score circle.cursor').waitFor()
    assert.equal(Number(await q('#score select').inputValue()),at+1)
    await screens('office')
    await q('#shelf').click()
    assert.ok(!await q('#library').isVisible())
    await q('[data-place="5"]').press('Enter')
    await q('#popup[open]').waitFor()
    await p.keyboard.press('Escape')
    await q('#shelf').click()
    await q('#tabs [data-id=logs]').click()
    const actor=await q('#logActor').selectOption({index:1})
    const size=await q('.logs .run').count()
    assert.ok(size>0)
    await p.reload()
    await q('#logActor').waitFor()
    assert.deepEqual(await q('#logActor').inputValue(),actor[0])
    assert.equal(await q('.logs .run').count(),size)
    await screens('logs')
    await q('.logs .run').first().click()
    await q('#receipt').waitFor()
    await p.keyboard.press('Escape')
    await q('#tabs [data-id=public]').click()
    assert.equal(Number(await q('#score select').inputValue()),at+1)
    await q('.score-graph').press('End')
    assert.equal(await q('#progress').innerText(),count+' / '+count)
  }
  await p.goto(url+'theater?mode=dialogue')
  await q('#script [name=scene]').waitFor()
  await q('[name=scene]').fill('共同背景样本')
  assert.match(await q('#scope-list').innerText(),/6 字符/)
  await q('[data-input=system]').click()
  assert.ok(await q('[name=system]').evaluate(e=>document.activeElement===e))
  await q('[name=scene]').fill('')
  await q('[name=system]').blur()
  await screens('form')

  const {show,captures}:{show:Performance,captures:Capture[]}=JSON.parse(readFileSync(new URL('fixtures/dialogue.json',import.meta.url),'utf8'))
  const seats=show.cast.map((c,i)=>{
    const request=structuredClone(captures[i].requests[0])
    // Before opening there is no future message from the other participant.
    if(request.keys.at(-1)?.startsWith('inbox/dialogue/')){
      request.keys.pop();request.parts?.pop();request.input.pop()
    }
    return {...c,actor:c.id,request:{...request,...show.script.model}}
  })
  await p.route(url+'api/theater*',route=>{
    const query=new URL(route.request().url()).searchParams
    const value=query.has('preview')?{id:show.id,at:show.created,seats}:{show,shows:[show],scripts:[show.script],models:[show.script.model],people:[]}
    return route.fulfill({json:{value}})
  })
  await p.goto(url+'theater?id='+show.id)
  await q('#score select').selectOption('1')
  assert.match(await q('#scene').innerText(),/甲/)
  await screens('dialogue')
  show.phase='ready'
  await p.goto(url+'theater?id='+show.id+'&tab=preview')
  await q('.op-align button').click()
  await q('.op-align select').selectOption({label:'场内事件 · 内容不同'})
  assert.equal(await q('dt.distinct').count()>=2,true)
  const y=await q('.op-part.event').evaluateAll(list=>list.map(e=>e.getBoundingClientRect().top))
  assert.ok(y.length===2&&Math.abs(y[0]-y[1])<2)
  await screens('preview')
  await q('[data-op=pair]').click()
  assert.ok(!await q('.op-align').isVisible())
  await q('[data-op=pair]').click()
  assert.ok(await q('.op-align').isVisible())
  assert.deepEqual(errors,[])
  console.log('Theater frontend OK')
}finally{await b.close()}
