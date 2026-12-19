import test,{type TestContext} from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import {Duplex} from 'node:stream'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {mkdtempDisposableSync,readFileSync} from 'node:fs'
import {communications,type HttpArgs} from '../server/http.ts'

const signal=new AbortController().signal
const url='http://unit.invalid/echo?ok=1#skip'
// Feed HTTP/1 bytes to the genuine Node parser over an in-memory socket. No test port.
function exchange(t:TestContext,wire?:Buffer){
  const chunks:Buffer[]=[]
  const original=http.request
  const stub=t.mock.method(http,'request',(address:URL,options:http.RequestOptions,reply:(r:http.IncomingMessage)=>void)=>{
    const socket=new Duplex({
      read(){},
      write(data,_,done){chunks.push(Buffer.from(data));done()}
    })
    const req=original(address,{...options,agent:undefined,createConnection:()=>socket},reply)
    if(wire)req.once('finish',()=>{socket.push(wire);socket.push(null)})
    return req
  })
  return {sent:()=>Buffer.concat(chunks),calls:()=>stub.mock.callCount()}
}

test('HTTP 原始请求、明文凭据、重复响应头、重定向和跨 UTF-8 页读取',async t=>{
  using dir=mkdtempDisposableSync(join(tmpdir(),'ly-http-'))
  const text='开🌱始，继续'
  const wire=Buffer.from('HTTP/1.1 307 Temporary Redirect\r\nLocation: /next\r\nSet-Cookie: a=1\r\nSet-Cookie: b=2\r\nContent-Length: '+Buffer.byteLength(text)+'\r\n\r\n'+text)
  const peer=exchange(t,wire),svc=communications(dir.path)
  const r=await svc.execute({url,method:'post',headers:[{name:'Authorization',value:'Bearer fixture'}],body:'测试',limit:4},signal)
  assert.equal(r.status,307,r.error)
  assert.deepEqual(r.headers?.map(h=>h.value),['/next','a=1','b=2',String(Buffer.byteLength(text))])
  assert.ok(r.sent&&r.received&&r.ended)
  assert.equal(r.body,'开')
  assert.equal(r.next,3)
  let all=r.body,next=r.next as number|undefined
  while(next!==undefined){
    const follow=await svc.execute({key:r.key,offset:next,limit:4},signal)
    all+=follow.body
    next=follow.next
  }
  assert.equal(all,text)
  const saved=svc.read(r.key)
  assert.equal(saved.request.headers?.find(h=>h.name==='authorization')?.value,'Bearer fixture')
  assert.equal(saved.request.body,'测试')
  assert.match(peer.sent().toString(),/^POST \/echo\?ok=1 HTTP\/1.1\r\n/)
  assert.match(peer.sent().toString(),/content-length: 6\r\n/i)
  assert.ok(peer.sent().toString().endsWith('\r\n\r\n测试'))
  await assert.rejects(svc.execute({key:r.key,url} as HttpArgs,signal))
  await assert.rejects(svc.execute({key:r.key,offset:100},signal))
  assert.equal(peer.calls(),1)
})

test('HTTP 失败状态保留二进制正文，分页不裁掉本机原件',async t=>{
  using dir=mkdtempDisposableSync(join(tmpdir(),'ly-http-'))
  const bytes=Buffer.from([0,255,1,2,3,4,5,6,7])
  const peer=exchange(t,Buffer.concat([Buffer.from('HTTP/1.1 422 Bad Data\r\nContent-Length: 9\r\n\r\n'),bytes]))
  const svc=communications(dir.path)
  const r=await svc.execute({url,method:'PUT',body:bytes.toString('base64'),bodyEncoding:'base64',limit:4},signal)
  assert.equal(r.status,422)
  assert.equal(r.error,undefined)
  assert.equal(r.encoding,'base64')
  assert.equal(r.next,4)
  assert.deepEqual(peer.sent().subarray(-9),bytes)
  assert.deepEqual(readFileSync(join(dir.path,'网络通信',r.key+'.bin')),bytes)
  assert.deepEqual(Buffer.from((await svc.execute({key:r.key,encoding:'base64'},signal)).body,'base64'),bytes)
  assert.equal(peer.calls(),1)
})

test('参数校验不发请求，超时和停止各自结束，不重试',async t=>{
  using dir=mkdtempDisposableSync(join(tmpdir(),'ly-http-'))
  const peer=exchange(t),svc=communications(dir.path)
  for(const args of [{url:'file:///a'},{url:'http://name:pass@unit.invalid/'},{url,method:'CONNECT'},
    {url,headers:[{name:'Content-Length',value:'1'}]},{url,headers:[{name:'X',value:'a\r\nY: b'}]},
    {url,bodyEncoding:'base64',body:'_'},{key:'../bad'},{url,offset:4},{url,limit:1}])
    await assert.rejects(svc.execute(args as HttpArgs,signal))
  assert.equal(peer.calls(),0)
  const controller=new AbortController()
  const pending=svc.execute({url},controller.signal)
  assert.equal(svc.running(),1)
  controller.abort()
  await svc.drain()
  assert.equal(svc.running(),0)
  assert.equal((await pending).error,'通信已取消')
  const timer=setTimeout(()=>{},1500)
  try{assert.equal((await svc.execute({url,timeoutMs:15},signal)).error,'通信超时')}
  finally{clearTimeout(timer)}
  assert.equal(peer.calls(),2)
  assert.equal(svc.recent().length,2)
})

test('响应流提前截断不能当成完整成功',async t=>{
  using dir=mkdtempDisposableSync(join(tmpdir(),'ly-http-'))
  exchange(t,Buffer.from('HTTP/1.1 200 OK\r\nContent-Length: 300\r\n\r\npartial'))
  const svc=communications(dir.path)
  const r=await svc.execute({url},signal)
  assert.ok(r.error)
  assert.equal(r.status,200)
  assert.equal(svc.read(r.key).error,r.error)
})
