type Receipt={usage?:{total_tokens?:number|null}|null}
export type Counts={round:number,received:number,unknown:number,total:number}

// A saved request can outlive the stream. A receipt may itself omit usage.
export function usage(round:number,receipts:readonly Receipt[]):Counts{
  let total=0,known=0
  for(const receipt of receipts){
    const value=receipt.usage?.total_tokens
    if(value!=null&&Number.isSafeInteger(value)&&value>=0){total+=value;known++}
  }
  round=Math.max(round,receipts.length)
  return {round,received:receipts.length,unknown:round-known,total}
}

export function sumUsage(runs:readonly Partial<Counts>[]):Counts{
  const counts={round:0,received:0,unknown:0,total:0}
  for(const run of runs){
    const round=run.round??0
    counts.round+=round
    counts.received+=run.received??(run.total!=null?round:0)
    counts.unknown+=run.unknown??(run.total!=null?0:round)
    counts.total+=run.total??0
  }
  return counts
}
