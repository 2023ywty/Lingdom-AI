import {existsSync,readFileSync,readdirSync,statSync} from 'node:fs'
import {execFileSync,execSync} from 'node:child_process'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {binary,core,root} from './entry.ts'

type Chunk={file:string,css?:string[],assets?:string[]}
export function webReady(dir=join(root,'dist')){
  try{
    const manifest:Record<string,Chunk>=JSON.parse(readFileSync(join(dir,'.vite/manifest.json'),'utf8'))
    const pages=['index.html','debug.html','structure.html','theater.html','agent.html']
    if(pages.some(page=>!manifest[page]?.file))return false
    const paths=Object.values(manifest).flatMap(c=>[c.file,...c.css??[],...c.assets??[]])
    return [...pages,...paths].every(p=>{
      const stat=statSync(join(dir,p))
      return stat.isFile()&&stat.size>0
    })
  }catch{return false}
}

function stale(to:string,files:string[]){
  const built=statSync(to,{throwIfNoEntry:false})
  return !built||files.some(f=>(statSync(f,{throwIfNoEntry:false})?.mtimeMs??Infinity)>built.mtimeMs)
}
const sources=(dir:string)=>readdirSync(dir,{withFileTypes:true,recursive:true})
  .filter(f=>f.isFile()||f.isDirectory()).map(f=>join(f.parentPath,f.name))

// The running server serves dist from disk, so both launch paths need the same freshness check.
export function webCurrent(base=root){
  const dir=join(base,'dist'),web=join(base,'web')
  if(!webReady(dir)||!existsSync(web))return false
  const shared=['server/materials.ts','server/usage.ts','server/theater/dialogue.ts',
    'server/theater/office-desks.ts','engine/abilities.json','package-lock.json','package.json']
  // Directory mtimes also catch deleted files.
  return !stale(join(dir,'index.html'),[web,...sources(web),...shared.map(f=>join(base,f))])
}

export function buildWeb(){
  const run=(command:string)=>execSync(command,{cwd:root,stdio:'inherit',windowsHide:true})
  if(['vite','@xterm/xterm'].some(pkg=>!existsSync(join(root,'node_modules',pkg,'package.json'))))run('npm ci --no-audit --no-fund')
  run('npm run build')
  if(!webReady())throw Error('网页构建不完整')
}

export function build(){
  if(!webCurrent())buildWeb()
  if(stale(join(core,binary),[...sources(join(root,'engine')).filter(s=>s.endsWith('.rs')||s.endsWith('.json')),join(core,'subscription.rs'),join(core,'build-subscription.ps1'),join(root,'.agents/skills/select-context/SKILL.md')]))
  {
    const bundled=join(homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/native/powershell/pwsh.exe')
    execFileSync(existsSync(bundled)?bundled:'pwsh.exe',['-NoProfile','-File',join(core,'build-subscription.ps1'),'-ContextSkill'],{cwd:core,stdio:'inherit',windowsHide:true})
  }
}
