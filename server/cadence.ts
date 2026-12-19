import {tickAt,type Delivery,type Trigger} from './heart.ts'
import type {Live,Store} from './store.ts'

// The clock is shared. Each thought has its own request gate.
export function cadence(store:Store,now:()=>number,running:()=>Live[],start:(input:ReturnType<Store['wake']>)=>string){
  const waiting=new Map<string,()=>void>()
  // Reserving prevents a second launch in this tick. Only request= confirms that
  // Core saved the assembled request. No confirmation leaves the sources in place.
  const staged=new Map<string,Trigger>()
  function requested(live:Live){
    const hit=staged.get(live.id)
    if(!hit)return
    staged.delete(live.id)
    store.space(live.name,live.thought!).delivered(hit)
  }
  function cancel(id:string){
    staged.delete(id)
    return waiting.delete(id)
  }
  const occupied=(name:string,title:string)=>running().find(l=>l.mode!=='trial'&&l.name===name&&l.thought===title)
  // Core can pause immediately after creating a branch, before its first request gate.
  // Carry the parent's tick boundary without counting a request on the new thought.
  function branch(live:Live,thought:string){
    const {name}=live
    if(live.mode==='trial'||live.thought===thought)return
    if(occupied(name,thought))throw Error('目标思维正在运行')
    const parent=live.thought?store.space(name,live.thought):undefined
    if(parent?.enrolled){
      const child=store.space(name,thought)
      if(child.enrolled===undefined)child.configure(true,parent.last)
    }
  }
  function tick(at:number){
    for(const ready of [...waiting.values()])ready()
    let paused:Set<string>|undefined
    for(const {name,thought,heart} of store.participants()){
      try{
        const owner=occupied(name,thought)
        if(owner){
          const n=tickAt(at)
          if(owner.round&&!owner.waitingTick&&(Math.max(heart.last??-1,heart.blocked??-1))<n)heart.block(n)
          continue
        }
        const hit=heart.triggers(at)
        if(!hit)continue
        paused??=store.pausedThoughts()
        if(paused.has(name+'/'+thought)||paused.has(name+'/*'))continue
        heart.frame(at)
        const action=store.wake(name,thought,hit.delivery)
        try{heart.reserve(hit.delivery.tick,action.id)}
        catch(error){store.finish(action.id,'failed',String(error));throw error}
        staged.set(action.id,hit)
        try{start(action)}catch(e){cancel(action.id);throw e}
      }catch(e){console.error('无法启动事项',name,thought,e)}
    }
  }
  function gate(live:Live,answer:(value:unknown)=>void){
    const {id,name,mode}=live
    let deliveries:Delivery[]|undefined
    let previousTick:number|undefined
    function prepareHeart(line:string){
      try{
        const {thought,round}=JSON.parse(line)
        if(round!==(live.round||live.after||0)+1||typeof thought!=='string')throw Error('请求次序不一致')
        branch(live,thought)
        live.thought=thought
        const {heart,spec}=store.scope(live)
        const at=now(),number=tickAt(at)
        deliveries??=live.after?store.savedDeliveries(live):spec.delivery?[spec.delivery]:[]
        if(heart.enrolled&&mode!=='trial'){
          const claimed=round===1&&spec.delivery?.tick===number
          if(round===1&&spec.delivery&&!claimed)throw Error('启动跨过触发刻度，保留未送达的提醒与时段事项')
          const until=Math.max(heart.last??-1,previousTick??-1,heart.blocked??-1)
          if(!claimed&&number<=until){
            live.waitingTick=until+1
            waiting.set(id,()=>prepareHeart(line))
            return
          }
          if(!claimed){
            const hit=heart.triggers(at,false)
            if(hit){
              staged.set(id,hit)
              deliveries.push(hit.delivery)
            }
            heart.reserve(number,id)
          }
          previousTick=number
        }
        waiting.delete(id)
        delete live.waitingTick
        const first=round===1&&heart.needsOrigin()
        answer({...heart.frame(at,deliveries,staged.get(id)?.remove,round===1,first),tick:previousTick})
      }catch(e){waiting.delete(id);answer({error:String(e)})}
    }
    return prepareHeart
  }
  return {occupied,tick,gate,cancel,requested,branch}
}
