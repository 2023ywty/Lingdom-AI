import {randomUUID} from 'node:crypto'

export type WaitReason='elapsed'|'interrupted'|'cancelled'
export type Timing={ms:number,started:number,due:number}
export type WaitResult=Timing & {reason:WaitReason,elapsedMs:number,ended:number}

export function duration(ms:number){
  if(!Number.isSafeInteger(ms)||ms<1||ms>2_147_483_647)throw Error('等待时长须为 1 到 2147483647 的整数毫秒')
  return ms
}

// UTC timestamps locate the event. A monotonic clock measures the actual interval.
export function clockWait(ms:number,expires=Infinity){
  duration(ms)
  const started=Date.now(),due=started+ms
  if(due>=expires)throw Error('等待时长超出本段剩余时间（'+Math.max(0,expires-started)+' ms），未开始等待')
  const timing={ms,started,due},token=randomUUID()
  const start=performance.now()
  const {promise,resolve}=Promise.withResolvers<WaitResult>()
  let result:WaitResult|undefined
  let timer=setTimeout(()=>finish('elapsed'),ms)
  function finish(reason:WaitReason){
    if(result)return
    clearTimeout(timer)
    const elapsedMs=Math.floor(performance.now()-start)
    if(reason==='elapsed'&&elapsedMs<ms){
      timer=setTimeout(()=>finish('elapsed'),ms-elapsedMs)
      return
    }
    if(reason==='interrupted'&&elapsedMs>=ms)reason='elapsed'
    result={...timing,ended:Date.now(),elapsedMs,reason}
    resolve(result)
  }
  function wake(key:string){
    if(result||key!==token)throw Error('等待标识无效或已经结束')
    finish('interrupted')
  }
  return {token,timing,done:promise,wake,cancel:()=>finish('cancelled'),snapshot:()=>({token,timing,result})}
}

// One shared, unbilled workbench timer. It has no access to an action's timer.
export function workbenchClock(){
  let current:ReturnType<typeof clockWait>|undefined
  return {
    start(ms:number){
      if(current&&!current.snapshot().result)throw Error('工作台已有计时在进行')
      current=clockWait(ms)
      return current.token
    },
    wake(token:string){
      if(!current)throw Error('工作台没有计时')
      current.wake(token)
      return token
    },
    close:()=>current?.cancel(),
    snapshot:()=>current?.snapshot()
  }
}
