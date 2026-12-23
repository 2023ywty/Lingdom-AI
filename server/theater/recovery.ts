import {readdirSync} from 'node:fs'
import {join} from 'node:path'
import type {Receipt} from '../store.ts'
import {resultPending} from '../segments.ts'
import {branchRoot,read,uuidPattern,type Job,type State,type Run} from './ensemble.ts'
import type {RetryRequest} from './contract.ts'
import {usage} from '../usage.ts'

// Older shows recorded the number of receipts in round, dropping the cost of
// the entire action if its final request failed. Reconstruct from the evidence.
export function counts(dir:string,r:Run){
  if(!uuidPattern.test(r.id)||!uuidPattern.test(r.actor))throw Error('场内行动编号无效')
  const folder=join(branchRoot(dir,r.actor),'行动','唤醒-'+r.id)
  const files=readdirSync(folder)
  const round=files.filter(f=>/^请求-\d+\.json$/.test(f)).length
  const receipts=files.filter(f=>/^回执-\d+\.json$/.test(f)).map(f=>read<Receipt>(join(folder,f)))
  return {...usage(round,receipts),resultPending:round>receipts.length&&resultPending(folder,round)}
}

// A mail job names the mother. Its run names a new temporary thought.
export function blockedSource(s:State,j:Job){
  const matches=s.runs.filter(r=>r.actor===j.actor&&r.kind===j.kind&&(j.kind==='mail'||r.thought===j.thought))
  if(j.blockedRun)return matches.find(r=>r.id===j.blockedRun)
  if(j.kind!=='mail')return matches.at(-1)
  const old=matches.filter(r=>r.status==='interrupted')
  return old.length===1?old[0]:undefined
}

// Never take a source id supplied by the browser. Zero-request interruptions
// can start afresh only when we can identify the interrupted run.
export function recovery(s:State):{retryRequests?:RetryRequest[],retryBlocked?:string}{
  if(s.phase!=='paused'||!s.blocked.length)return {}
  const list:RetryRequest[]=[]
  for(const j of s.blocked){
    const last=blockedSource(s,j)
    // An opening can have been scheduled without ever acquiring a worker.
    if(!last&&j.kind==='opening'&&!j.blockedRun&&!j.retry)continue
    if(!last||last.missingEvidence||last.round==null||last.received==null||last.received>last.round)
      return {retryBlocked:'无法确认中断行动的请求记录，保留现场，未重开行动。'}
    if(last.resultPending)return {retryBlocked:'模型已完成返回，但回执未保存完整，保留现场，未重发请求。'}
    if(!last.round){
      if(j.retry)list.push(j.retry)
      continue
    }
    if(last.status!=='failed'||last.round!==Number(last.received)+1)
      return {retryBlocked:'末次请求已有回执或现场不完整，保留现场，未重开行动。'}
    list.push({actor:j.actor,run:last.id,round:last.round})
  }
  if(!list.length)return {}
  if(list.length!==s.blocked.length)return {retryBlocked:'有其他中断行动，无法与失败请求一起恢复。'}
  return {retryRequests:list}
}
