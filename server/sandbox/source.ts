import {lstatSync,readFileSync,readdirSync} from 'node:fs'
import {join} from 'node:path'
import {createHash} from 'node:crypto'

// Include current worktree edits. Never send the project root as a Docker build context.
const roots=['engine','server','web','test','灵/默认','域','设计记录']
const extras=['README.md','package.json','package-lock.json','tsconfig.json','.agents/skills/select-context/SKILL.md']
export function seed(root:string){
  const files:{path:string,data:string}[]=[],baseline:{path:string,hash:string}[]=[]
  let bytes=0
  function include(path:string){
    if(path==='设计记录/Core/证据')return
    const src=join(root,path)
    let parent=root
    for(const component of path.split('/')){
      parent=join(parent,component)
      if(lstatSync(parent).isSymbolicLink())throw Error('副本来源不能经过链接 · '+path)
    }
    const info=lstatSync(src)
    if(info.isDirectory()){
      for(const f of readdirSync(src)){
        if(f.startsWith('.')&&f!=='.gitkeep'||['dist','node_modules','target','__pycache__'].includes(f))continue
        include(path+'/'+f)
      }
      return
    }
    if(!info.isFile()||info.nlink!==1||!(/\.(ts|mjs|css|svg|html|rs|md|gitkeep)$/.test(path)||
      ['engine/abilities.json','engine/thought.json','test/fixtures/clock.json','test/fixtures/dialogue.json',
        '灵/默认/思维/启蒙/脑海.json','灵/默认/思维/启蒙/心中.json',...extras].includes(path)))return
    if(info.size>4*1024*1024||bytes+info.size>32*1024*1024)throw Error('请核对副本中的大文件 · '+path)
    const source=readFileSync(src)
    const name=path.startsWith('设计记录/')?path:'灵域/'+path
    bytes+=source.length
    files.push({path:name,data:source.toString('base64')})
    baseline.push({path:name,hash:createHash('sha256').update(source).digest('hex')})
  }
  for(const path of [...roots,...extras])include(path)
  return {files,baseline,bytes}
}
