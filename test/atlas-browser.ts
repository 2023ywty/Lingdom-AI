import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {readFileSync} from 'node:fs'
import {secret,ticket,url,runtime} from '../server/entry.ts'

const browser=await chromium.launch({channel:'msedge',headless:true})
try{
  const p=await browser.newPage()
  p.setDefaultTimeout(5000)
  const faults:string[]=[]
  p.on('pageerror',e=>{faults.push(e.message);console.error(e.message)})
  p.on('request',r=>{if(r.method()!=='GET'&&new URL(r.url()).pathname!=='/api/pair')faults.push(r.method())})
  const view=(name:string)=>p.click('#views [data-view='+name+']')
  const close=()=>p.keyboard.press('Escape')
  for(const slug of ['structure','domain']){
    const domain=slug==='domain'
    for(const [width,height] of [[1152,720],[1920,1080],[2560,1330]]){
      await p.setViewportSize({width,height})
      const shot=async(name:string)=>{
        await p.screenshot({path:join(runtime,'atlas-'+slug+'-'+width+'-'+name+'.png')})
        const clipped=await p.evaluate(()=>Array.from(document.querySelectorAll<HTMLElement>(
          '.top,.idea b,.idea span,.step,.world-point,#controls,#shelf,#bar,.originals,.portrait,.per-mind,#info,.ev-detail,.ev-body'
        )).filter(e=>e.clientWidth&&e.scrollWidth>e.clientWidth+2).map(e=>e.id||e.className||e.innerText))
        if(clipped.length)console.log(slug,width,name,'overflow',clipped)
        assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
      }
      await p.goto(url+slug+'#token='+ticket(secret()))
      await p.locator('.portrait').waitFor()
      await shot('main')
      assert.equal(await p.locator('[data-dot]').count(),domain?19:23)
      const dot=domain?'天道.md':'@构思'
      await p.locator('[data-dot="'+dot+'"]').hover()
      assert.equal(await p.locator('.idea .pointed').count(),1)
      await p.click('[data-dot="'+dot+'"]')
      await p.locator('article[data-key="'+dot+'"]').waitFor()
      await shot('read')
      await p.click('#info [data-open]')
      await p.locator('article table').waitFor()
      await p.click('[data-cmd=split]')
      await p.locator('#secondPage table').waitFor()
      const position=await p.locator('#secondPage article').evaluate(e=>{e.scrollTop=236;return e.scrollTop})
      await p.reload()
      await p.locator('#secondPage table').waitFor()
      assert.equal(await p.locator('#secondPage article').evaluate(e=>e.scrollTop),position)
      await shot('pair')
      await close()
      await view('tree');await shot('tree')
      await view('nodes')
      const amount=await p.locator('.sat').count()
      await p.click('[data-links="in"]')
      assert.equal(await p.locator('.sat').count(),Number((await p.locator('[data-links=in]').innerText()).split(' ')[1]))
      await p.click('[data-links="all"]')
      assert.equal(await p.locator('.sat').count(),amount)
      await p.locator('.sat').first().hover()
      assert.equal(await p.locator('.lines .hovered').count(),1)
      await shot('nodes')
      await view('pulse')
      await p.locator('.step').first().hover()
      assert.ok(await p.locator('.lines .hovered').count())
      await shot('pulse')
      if(domain){await view('world');await p.locator('.world-point[data-open="域.md"]').hover();await shot('world')}
      else{
        await view('evidence')
        await p.locator('[data-evidence=source]').waitFor()
        const show=await p.locator('[data-evidence=source] option').evaluateAll(options=>options[1]?.getAttribute('value'))
        if(show){
          await p.selectOption('[data-evidence=source]',show)
          if(await p.locator('.ev-list [data-run]').count())await p.locator('.ev-paper').waitFor()
        }
        await shot('record')
      }
      await p.keyboard.press('Control+k')
      await p.fill('#lookup',domain?'天意':'脑海')
      await shot('search')
      const gallery=await browser.newPage({viewport:{width:1600,height:Math.ceil(800*height/width)*4+12}})
      const path=join(runtime,'atlas-'+slug+'-'+width)
      const thumbs=['main','read','pair','tree','nodes','pulse',domain?'world':'record','search'].map(k=>
        '<img width="800" src="data:image/png;base64,'+readFileSync(path+'-'+k+'.png','base64')+'">')
      await gallery.setContent('<body style="margin:0;font-size:0;background:#09151b">'+thumbs.join(''))
      await gallery.screenshot({path:path+'.png'})
      await gallery.close()
    }
  }
  assert.deepEqual(faults,[])
  console.log('结构页 · 轨道、索引、流程、刷新恢复与分屏通过')
}finally{await browser.close()}
