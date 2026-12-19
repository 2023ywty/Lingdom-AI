import {mkdirSync,readFileSync,writeFileSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import {createHmac,randomBytes} from 'node:crypto'

export const binary='target/dev-small/context-skill.exe'
export const port=18768
export const host='127.0.0.1:'+port
export const url='http://'+host+'/'
export const root=join(import.meta.dirname,'..')
export const data=join(root,'../灵域·AI-数据')
export const core=join(root,'../codex-core')
export const runtime=join(root,'.runtime')
export const access=join(runtime,'access.json')

export function secret(){
  mkdirSync(runtime,{recursive:true})
  const file=join(runtime,'core.key')
  if(!existsSync(file))writeFileSync(file,randomBytes(32).toString('hex'),{mode:0o600,flag:'wx'})
  const value=readFileSync(file,'utf8')
  if(!/^[a-f0-9]{64}$/.test(value))throw Error('本机凭据无效')
  return value
}
// The short-lived URL fragment is exchanged for a Core-only browser credential.
export const sign=(key:string,scope:string)=>createHmac('sha256',key).update(scope).digest('base64url')
export function ticket(key:string,at=Date.now().toString(36)){
  return at+'.'+sign(key,'browser:'+at).slice(0,16)
}
export function valid(key:string,code:string){
  const at=code.split('.')[0],age=Date.now()-parseInt(at,36)
  return age>=0&&age<120000&&ticket(key,at)===code
}
