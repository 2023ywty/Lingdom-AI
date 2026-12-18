import {existsSync,renameSync} from 'node:fs'

// Windows can briefly hold a newly populated directory open. Only retry the final
// rename, never replay writes, model calls or delivery. Keep the wait bounded.
export function publishDirectory(stage:string,target:string,rename:(from:string,to:string)=>void=renameSync){
  const delays=[5,15,30,50]
  for(let attempt=0;;attempt++){
    try{return rename(stage,target)}
    catch(error){
      const code=(error as NodeJS.ErrnoException).code
      if(attempt>=delays.length||!['EPERM','EBUSY','EACCES'].includes(code??'')||
         existsSync(target)||!existsSync(stage))throw error
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,delays[attempt])
    }
  }
}
