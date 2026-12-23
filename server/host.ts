import {createServer} from 'node:http'
import {readFileSync,existsSync} from 'node:fs'
import {join,extname} from 'node:path'
import {theater} from './theater/index.ts'
import {domainStructure} from './structure.ts'
import {designTools} from './design-tools.ts'
import {actions} from './actions.ts'
import {storage,type Store,type Live} from './store.ts'
import {core,data,root,host,port,url,sign,valid} from './entry.ts'

const mime:Record<string,string>={'.html':'text/html; charset=utf-8','.svg':'image/svg+xml','.css':'text/css','.js':'text/javascript'}
export function query(store:Store,live:Live|undefined,path:string,id:string,against='',running?:Live[],part=''){
  switch(path){
    case '/api/domain':return domainStructure(store.assets)
    case '/api/http':return id?store.http.read(id):store.http.recent()
    case '/api/search':return id?store.search.read(id):store.search.recent()
    case '/api/state':return store.state(live,running)
    case '/api/letter':return store.mail.open(id)
    case '/api/structure':return part?store.part(id,part):store.structure(id)
    case '/api/spirit':return store.profile(id)
    case '/api/compare':return store.compare(against,id)
    case '/api/impressions':return store.impressions(id)
    case '/api/trail':return id.startsWith('行动/')?store.linkedFile(id):store.trail(id)
    case '/api/run':return store.detail(id,live?.id)
  }
}
export async function serve(key:string){
  const store=storage(data,root),control=actions(store,core),stage=theater(store,core)
  const bearer='Bearer '+sign(key,'core-access')
  const server=createServer(async(req,res)=>{
    const reply=(status:number,data:unknown)=>{
      res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'})
      res.end(JSON.stringify(data))
    }
    res.setHeader('Cache-Control','no-store')
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
    if(req.headers.host!==host||req.headers.origin&&req.headers.origin!==url.slice(0,-1))return reply(403,{error:'仅允许本机灵域'})
    try{
      const {pathname,searchParams}=new URL(req.url!,url)
      const get=req.method==='GET'
      if(get&&pathname==='/health')return reply(200,{service:'lingyu-core'})
      const page=/^\/domain\/?$/.test(pathname)?'structure':pathname.match(/^\/(debug|structure|theater|agent)\/?$/)?.[1]
      if(get&&(page||/^\/(?:sigil\.svg|assets\/[\w.-]+\.(?:js|css|svg))?$/.test(pathname))){
        const file=join(root,'dist',page?page+'.html':pathname==='/'?'index.html':pathname.slice(1))
        if(!existsSync(file))return reply(404,{error:'文件不存在'})
        if(pathname.startsWith('/assets/'))res.setHeader('Cache-Control','private, max-age=31536000, immutable')
        res.setHeader('Content-Type',mime[extname(file)])
        return res.end(readFileSync(file))
      }
      if(!get&&(req.method!=='POST'||req.headers['content-type']!=='application/json'))return reply(415,{error:'仅接受 JSON'})
      if(!get&&pathname==='/api/pair'&&valid(key,req.headers.authorization?.slice(7)??''))return reply(200,{value:bearer.slice(7)})
      if(req.headers.authorization!==bearer)return reply(401,{error:'请双击新版灵域.cmd，在本机配对'})
      if(get){
        if(pathname==='/api/design-tools')return reply(200,{value:searchParams.has('shows')
          ?stage.branches().map(({id,title,created})=>({id,title,created}))
          :await designTools(store,stage,JSON.parse(searchParams.get('setup')??'{}'))})
        if(pathname==='/api/agent-example')return reply(200,{value:JSON.parse(readFileSync(join(root,'test/fixtures',searchParams.get('mode')==='native'?'dialogue.json':'clock.json'),'utf8'))})
        const id=searchParams.get('id')??'',part=searchParams.get('path')??''
        if(pathname==='/api/theater'){
          if(searchParams.get('preview')==='opening')return reply(200,{value:await stage.preview(id)})
          const run=searchParams.get('run')
          return reply(200,{value:run?stage.detail(id,run):stage.view(id)})
        }
        const structure=pathname==='/api/structure'
        const value=structure&&(searchParams.has('show')||searchParams.has('actor'))
          ?stage.structure(searchParams.get('show')??'',searchParams.get('actor')??'',id,part)
          :query(store,control.active(pathname==='/api/run'?id:undefined),pathname,id,searchParams.get('against')??'',control.running(),part)
        if(structure&&!part)return reply(200,{value:{...value as object,branches:stage.branches()}})
        if(value!==undefined)return reply(200,{value:pathname==='/api/state'?{...value as object,theaterBusy:stage.busy()}:value})
      }else if(pathname==='/api/action'){
        let size=0
        const parts:Buffer[]=[]
        for await(const part of req){
          size+=part.length
          if(size>25*1024*1024)return reply(413,{error:'含图请求超过 25 MiB'})
          parts.push(part)
        }
        const action=JSON.parse(Buffer.concat(parts).toString('utf8'))
        if(size>1024*1024&&(action?.op!=='run'||!Array.isArray(action.images)||
          Buffer.byteLength(JSON.stringify({...action,images:undefined}))>1024*1024))return reply(413,{error:'请求超过 1 MB'})
        const abort=new AbortController()
        res.once('close',()=>abort.abort())
        return reply(200,{value:action?.op==='theater'?stage.act(action):await control.act(action,abort.signal)})
      }
      reply(404,{error:'没有这个入口'})
    }catch(e:any){reply(400,{error:e.code?'本地文件读写失败（'+e.code+'）':e.message})}
  })
  await new Promise<void>((ok,fail)=>{server.once('error',fail);server.listen(port,'127.0.0.1',ok)})
  control.schedule()
  return async()=>{await Promise.all([stage.close(),control.close()]);server.close()}
}
