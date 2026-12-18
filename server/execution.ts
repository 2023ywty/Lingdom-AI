import {randomUUID} from 'node:crypto'
import type {Live,Store} from './store.ts'
import type {Letter,Source,Envelope} from './letters.ts'

type Request={call:string}&({tool:'send_letter',args:Letter}|{tool:'clock_now',args:Record<string,never>})
type Decision='allowed'|'denied'|'cancelled'|'expired'|'closed'

// The worker waits for one matching reply. Bind each decision to that exact invocation.
export function execution(store:Store,live:Live,clock:()=>string,
  send:(name:string,args:Letter,source:Source)=>Envelope,reply:(ack:unknown)=>void,stop:()=>void){
  let finish:((state:Decision)=>void)|undefined
  function request(line:string){
    let r:Request
    try{
      r=JSON.parse(line)
      if(!r?.call||typeof r.call!=='string'||!['clock_now','send_letter'].includes(r.tool))throw Error()
    }catch{return reply({error:'无效的工具请求'})}
    const {call,tool,args}=r
    const answer=(result:unknown)=>reply({call,tool,result})
    const fail=(e:unknown)=>answer({...(tool==='send_letter'?{sent:false}:{}),error:e instanceof Error?e.message:String(e)})
    const check=()=>store.authorize(live,tool,args.to)
    function execute(){
      if(tool==='clock_now')return answer({utc:clock()})
      const letter=send(live.name,args,{run:live.id,call})
      answer({sent:true,id:letter.id,to:letter.to,link:letter.link,due:letter.due})
    }
    try{
      if(finish)throw Error('上一条工具请求仍在等待确认')
      const {confirm,expires}=check()
      if(!confirm)return execute()
      const pending={tool,call,args,token:randomUUID(),expires}
      store.approvalEvent(live,pending,'waiting')
      live.pending=pending
      const timer=setTimeout(expire,Math.max(0,expires-Date.now()))
      finish=state=>{
        clearTimeout(timer)
        finish=undefined
        delete live.pending
        try{
          store.approvalEvent(live,pending,state)
          if(state==='closed')return
          if(state!=='allowed')return fail(state==='denied'?'本次调用未获允许':'本次调用已取消')
          check()
          execute()
        }catch(e){if(state!=='closed')fail(e)}
      }
    }catch(e){fail(e)}
  }
  function expire(){
    if(!finish)return
    // Block the next inference before releasing the worker from its synchronous read.
    const complete=finish
    finish=undefined
    stop()
    complete('expired')
  }
  function decide(token:string,allow:boolean){
    const p=live.pending
    if(!finish||!p||live.stopping||token!==p.token||typeof allow!=='boolean')throw Error('确认请求无效或已经处理')
    if(Date.now()>=p.expires){expire();throw Error('确认已超时')}
    finish(allow?'allowed':'denied')
  }
  return {request,decide,cancel:()=>finish?.('cancelled'),close:()=>finish?.('closed')}
}
