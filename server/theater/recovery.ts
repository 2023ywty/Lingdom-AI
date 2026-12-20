import {readdirSync} from 'node:fs'
import {join} from 'node:path'
import type {Receipt} from '../store.ts'
import {branchRoot,read,uuidPattern,type State,type Run} from './ensemble.ts'
import type {RetryRequest} from './contract.ts'
import {usage} from './usage.ts'

// Older shows recorded the number of receipts in round, dropping the cost of
// the entire action if its final request failed. Reconstruct from the evidence.
export function counts(dir:string,r:Run){
  if(!uuidPattern.test(r.id)||!uuidPattern.test(r.actor))throw Error('场内行动编号无效')
  const folder=join(branchRoot(dir,r.actor),'行动','唤醒-'+r.id)
  const files=readdirSync(folder)
  return usage(files.filter(f=>/^请求-\d+\.json$/.test(f)).length,
    files.filter(f=>/^回执-\d+\.json$/.test(f)).map(f=>read<Receipt>(join(folder,f))))
}

// Never take a source id supplied by the browser. Resolve legacy blocked jobs
// against the last matching action. Zero-request interruptions can start afresh.
export function recovery(s:State):{retryRequests?:RetryRequest[],retryBlocked?:string}{
  if(s.phase!=='paused'||!s.blocked.length)return {}
  const list:RetryRequest[]=[]
  for(const j of s.blocked){
    const last=s.runs.findLast(r=>r.actor===j.actor&&r.kind===j.kind&&r.thought===j.thought)
    if(!last?.round){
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
