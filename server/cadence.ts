import {tickAt,type Delivery} from './heart.ts'
import type {Live,Store} from './store.ts'

// The clock is shared. Each thought has its own request gate.
export function cadence(store:Store,now:()=>number,running:()=>Live[],start:(input:ReturnType<Store['wake']>)=>string){
  const waiting=new Map<string,()=>void>()
  const occupied=(name:string,title:string)=>running().some(l=>l.mode!=='trial'&&l.name===name&&l.thought===title)
  function tick(at:number){
    for(const ready of [...waiting.values()])ready()
    for(const {name,thought,heart} of store.participants()){
      try{
        if(occupied(name,thought)){
          const owner=running().find(l=>l.name===name&&l.thought===thought&&l.mode!=='trial')!
          const n=tickAt(at)
          if(owner.round&&!owner.waitingTick&&(Math.max(heart.last??-1,heart.blocked??-1))<n)heart.block(n)
          continue
        }
        const hit=heart.triggers(at)
        if(!hit||store.occupied(name,thought))continue
        heart.frame(at)
        const action=store.wake(name,thought,hit.delivery)
        try{heart.commit(hit.delivery.tick,action.id,hit.remove,hit.delivery.messages)}
        catch(error){store.finish(action.id,'failed',String(error));throw error}
        start(action)
      }catch(e){console.error('无法启动事项',name,thought,e)}
    }
  }
  function gate(live:Live,answer:(value:unknown)=>void){
    const {id,name,mode}=live
    const deliveries:Delivery[]=[]
    let previousTick:number|undefined
    function prepareHeart(line:string){
      try{
        const {thought,round}=JSON.parse(line)
        if(round!==(live.round||live.after||0)+1||typeof thought!=='string')throw Error('请求次序不一致')
        if(live.thought!==thought&&mode!=='trial'){
          if(occupied(name,thought))throw Error('目标思维正在运行')
          if(live.thought&&store.space(name,live.thought).enrolled){
            const branch=store.space(name,thought)
            if(!branch.exists)branch.configure(true)
          }
        }
        live.thought=thought
        const {heart,spec}=store.scope(live)
        const at=now(),number=tickAt(at)
        if(!deliveries.length&&spec.delivery)deliveries.push(spec.delivery)
        if(heart.enrolled&&mode!=='trial'){
          const claimed=round===1&&spec.delivery?.tick===number
          const until=Math.max(heart.last??-1,previousTick??-1,heart.blocked??-1)
          if(!claimed&&number<=until){
            live.waitingTick=until+1
            waiting.set(id,()=>prepareHeart(line))
            return
          }
          if(!claimed){
            const hit=heart.triggers(at)
            if(hit)deliveries.push(hit.delivery)
            heart.commit(number,id,hit?.remove??new Set(),hit?.delivery.messages??[])
          }
          previousTick=number
        }
        waiting.delete(id)
        delete live.waitingTick
        answer({...heart.frame(at,deliveries),tick:previousTick})
      }catch(e){waiting.delete(id);answer({error:String(e)})}
    }
    return prepareHeart
  }
  return {occupied,tick,gate,cancel:(id:string)=>waiting.delete(id)}
}
