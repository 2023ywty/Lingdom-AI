import {execFile} from 'node:child_process'
import {availableParallelism,cpus,freemem,totalmem} from 'node:os'
import {join} from 'node:path'
import {promisify} from 'node:util'

const run=promisify(execFile)
export const shell=join(process.env.SystemRoot??'C:\\Windows','System32/WindowsPowerShell/v1.0/powershell.exe')

// Fixed local query. Do not interpolate path, variable names or model text into PowerShell.
const inventory=`[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
$ErrorActionPreference='Stop'
$result=@{}
try {
  $result.display=@(Get-CimInstance Win32_VideoController | ForEach-Object { $_.Name })
} catch { $result.displayError=$_.Exception.Message }
try {
  $result.disks=@(Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=3' | ForEach-Object {
    @{drive=$_.DeviceID;totalBytes=$_.Size;freeBytes=$_.FreeSpace}
  })
} catch { $result.diskError=$_.Exception.Message }
ConvertTo-Json -InputObject $result -Depth 4 -Compress`

type Devices={display?:string[],disks?:{drive:string,totalBytes:number|null,freeBytes:number|null}[],
  displayError?:string,diskError?:string,probeError?:string}
export async function devices(signal:AbortSignal){
  signal.throwIfAborted()
  const processors=cpus()
  const cpu={model:processors[0]?.model.trim(),logical:processors.length,available:availableParallelism()}
  let hardware:Devices
  try{
    const {stdout}=await run(shell,['-NoLogo','-NoProfile','-NonInteractive','-Command',inventory],
      {encoding:'utf8',windowsHide:true,timeout:12000,signal})
    hardware=JSON.parse(stdout)
  }catch(e){
    signal.throwIfAborted()
    hardware={probeError:(e as NodeJS.ErrnoException).code??'设备查询未完成'}
  }
  return {cpu,memory:{totalBytes:totalmem(),freeBytes:freemem()},...hardware}
}
