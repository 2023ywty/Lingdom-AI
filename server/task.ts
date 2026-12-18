// A long-running handler owns its resources until completion or abort.
// Each ask consumes one answer. A process may ask repeatedly in the same invocation.
type Context={signal:AbortSignal,ask:(question:string)=>Promise<string>}
export type Handler<T>=(context:Context)=>Promise<T>
export function task<T>(run:Handler<T>,onQuestion:(question:string)=>void){
  const controller=new AbortController()
  const {signal}=controller
  let waiting:((text:string)=>void)|undefined,closed=false
  function ask(question:string){
    return new Promise<string>((resolve,reject)=>{
      signal.throwIfAborted()
      if(waiting||closed)throw Error('当前无法请求输入')
      onQuestion(question)
      const abort=()=>reject(signal.reason)
      signal.addEventListener('abort',abort,{once:true})
      waiting=text=>{
        signal.removeEventListener('abort',abort)
        waiting=undefined
        resolve(text)
      }
    })
  }
  const done=(async()=>{
    try{return await run({signal,ask})}
    finally{closed=true;waiting=undefined}
  })()
  return {done,input(text:string){
    if(!waiting||signal.aborted)throw Error('当前没有待处理的输入')
    waiting(text)
  },cancel(reason:Error){
    if(!closed)controller.abort(reason)
  }}
}
