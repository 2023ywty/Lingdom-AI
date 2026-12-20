// npm run build && node test/paused-tools.ts. Real Edge, store and --mind-tool, no listener or model.
import assert from 'node:assert/strict'
import {mkdirSync,mkdtempDisposableSync,readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {chromium} from 'playwright-core'
import {actions,type MindToolCommand} from '../server/actions.ts'
import {core,root,runtime,url} from '../server/entry.ts'
import {query} from '../server/host.ts'
import {storage,presets} from '../server/store.ts'

mkdirSync(runtime,{recursive:true})
using local=mkdtempDisposableSync(join(runtime,'pause-ui-'))
const s=storage(local.path,root),c=actions(s,core,()=>{throw Error('意外发起推理')})
const name='默认',thought='启蒙',after=1
const id=s.prepare({name,mode:'trial',...presets[0],steps:1,origin:s.profile(name).origin,system:'',toolAccess:{clock_now:'deferred'}})
const dir=join(s.root,'行动','启蒙-'+id),mind='思维/启蒙/脑海.json'
const groups={mind:['inspect_context','trace_back','revise_context'],ability:['discover','examine','load']}
const visible=Object.values(groups).flat()
const tools=Object.entries(groups).map(([name,names])=>({type:'namespace',name,tools:names.map(name=>({type:'function',name}))}))
const message=(key:string,source:string)=>({key,source,items:[{type:'message',role:'user',content:[{type:'input_text',text:source}]}]})
const parts=[{key:'tool',source:'能力',items:[{type:'additional_tools',role:'developer',tools}]},
  message('心中/a01/0/自我.md','自我.md'),...Array.from({length:13},(_,i)=>message('input/'+i,'测试输入 '+i))]
const req={thought,base:'',tools:{registered:visible,visible},keys:parts.map(p=>p.key),input:parts.flatMap(p=>p.items as unknown[]),
  parts:parts.map(({key,source,items})=>({key,source,count:items.length}))}
const write=(file:string,data:unknown)=>writeFileSync(join(dir,file),JSON.stringify(data))
const keys=()=>JSON.parse(readFileSync(join(dir,mind),'utf8')).parts.map(p=>p.key)
write(mind,{...presets[0],base:'',parts})
write('请求-01.json',req)
write('回执-01.json',{items:[],usage:{total_tokens:10},elapsed_ms:1})
s.finish(id,'paused',undefined,false,{after,thought,reason:'budget'})
assert.equal(s.detail(id).pause?.after,after)

const browser=await chromium.launch({channel:'msedge',headless:true})
const errors:string[]=[]
try{
  const page=await browser.newPage({viewport:{width:1440,height:900}})
  page.setDefaultTimeout(8000)
  page.on('pageerror',e=>errors.push(e.message))
  let firstVersion=''
  await page.route('**/*',async route=>{
    const request=route.request(),u=new URL(request.url()),path=u.pathname
    if(u.origin!==new URL(url).origin)return route.abort()
    if(path==='/debug'||/^\/assets\/[\w.-]+\.(?:js|css|svg)$/.test(path))
      return route.fulfill({path:join(root,'dist',path==='/debug'?'debug.html':path)})
    try{
      if(path==='/api/action'){
        const cmd=request.postDataJSON() as MindToolCommand
        assert.equal(cmd.op,'mind_tool')
        const value=await c.act(cmd)
        firstVersion||=value.version
        return route.fulfill({json:{value}})
      }
      const value=query(s,undefined,path,u.searchParams.get('id')??'','',[])
      return route.fulfill({json:{value}})
    }catch(e){errors.push(String(e));return route.fulfill({status:400,json:{error:String(e)}})}
  })
  await page.goto(url+'debug?record='+id)
  await page.locator('#monitor [data-do=materials]').click()
  const button=(op:string,key='')=>page.locator('[data-material="'+op+'"]'+(key?'[data-key="'+key+'"]':'')).first()
  await button('fixed').waitFor()
  await button('trace').click()
  await page.locator('#materialDetail h3').filter({hasText:'追溯脉络'}).waitFor()
  await button('pick').click()
  await button('next').click()
  await button('add','origin-link').click()
  await button('save').click()
  await button('held').waitFor()
  assert.deepEqual(keys(),[...req.keys.filter(k=>k!=='input/0'),'origin-link'])
  await assert.rejects(c.act({op:'mind_tool',id,after,tool:'revise_context',args:{重组脑海:[]},version:firstVersion}),/版本/)
  await page.selectOption('#materialMode','replace')
  await button('pick').click()
  page.once('dialog',d=>d.accept())
  await button('save').click()
  await page.locator('#materialDetail h3').filter({hasText:'已保存到暂停点'}).waitFor()
  assert.deepEqual(keys(),[...req.keys.slice(0,2),'input/1'])
  await page.selectOption('#materialMode','abilities')
  await button('examine','clock_now').click()
  await page.locator('#materialDetail').getByText('参数结构').waitFor()
  await button('load','clock_now').click()
  await page.locator('[data-material=load][data-key=clock_now][disabled]').waitFor()
  assert.deepEqual(keys(),[...req.keys.slice(0,2),'input/1','tool/clock_now'])
  const d=s.detail(id)
  assert.equal(d.pause?.after,1)
  assert.equal(d.requests.length,1)
  assert.equal(readFileSync(join(dir,'请求-01.json'),'utf8'),JSON.stringify(req))
  await page.locator('#popup [data-do=close]').click()
  const trace=page.locator('#traceFocus')
  await trace.getByText(/^推理时间线/).click()
  const records=trace.locator('summary').filter({hasText:/^暂停点 · .* · 已应用/})
  assert.deepEqual((await records.allTextContents()).map(t=>t.split(' · ')[1]),['调整脑海','调整脑海','加载能力'])
  assert.deepEqual(errors,[])
  console.log('暂停点 · 追溯、跨页调整、旧版拦截、重组、能力说明与加载通过，保留原请求，未续发')
}catch(e){console.error(errors);throw e}
finally{await browser.close();await c.close()}
