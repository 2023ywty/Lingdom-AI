import {publishDirectory} from './publish.ts'
import {randomUUIDv7} from 'node:crypto'
import {existsSync,lstatSync,mkdirSync,readFileSync,readdirSync,rmSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'

export type Letter={to:string,summary:string,body:string}
export type Source={run:string,call:string}|{web:true}
export type Envelope={id:string,from:string,to:string,summary:string,sent:number,due:number,link:string,source:Source}
export const letterLink=(id:string)=>`../../往来/信件/${id}/正文.md`
export const batchMinutes=3
export const interval=batchMinutes*60_000
export const nextBatch=(at:number)=>(Math.floor(at/interval)+1)*interval
const valid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/
export function letters(root:string,names:()=>string[]){
  const library=join(root,'往来','信件')
  function folder(id:string){
    if(typeof id!=='string'||!valid.test(id))throw Error('信件编号无效')
    return join(library,id)
  }
  function envelope(id:string):Envelope{
    const dir=folder(id)
    if(!lstatSync(dir).isDirectory())throw Error('信件不存在')
    const file=join(dir,'信封.json')
    if(!lstatSync(file).isFile())throw Error('信封不可用')
    const value=JSON.parse(readFileSync(file,'utf8'))
    if(value.id!==id||value.link!==letterLink(id)||!Number.isFinite(value.due)||!value.source)throw Error('信封无效')
    return value
  }
  function list(include=(id:string)=>true){
    if(!existsSync(library))return []
    const result:Envelope[]=[]
    for(const e of readdirSync(library,{withFileTypes:true})){
      if(!e.isDirectory()||!valid.test(e.name)||!include(e.name))continue
      try{result.push(envelope(e.name))}catch(error){console.error('无法读取信封',e.name,error)}
    }
    return result.sort((a,b)=>b.id.localeCompare(a.id))
  }
  function open(id:string){
    const info=envelope(id),path=join(folder(id),'正文.md')
    if(!lstatSync(path).isFile())throw Error('信件正文不可用')
    return {...info,body:readFileSync(path,'utf8')}
  }
  function send(from:string,letter:Letter,source:Source,sent=Date.now()){
    const {to,summary,body}=letter
    const people=names()
    if(!people.includes(from)||!people.includes(to))throw Error('寄信和收信的灵都必须存在')
    if(typeof summary!=='string'||!summary.trim()||/[\r\n]/.test(summary))throw Error('请填写一行短讯')
    if(typeof body!=='string'||!body.trim())throw Error('信件正文不能为空')
    if('run' in source){
      const existing=list().find(e=>'run' in e.source&&e.source.run===source.run&&e.source.call===source.call)
      if(existing)return existing
    }
    const id=randomUUIDv7(),link=letterLink(id)
    const info:Envelope={id,from,to,summary,sent,due:nextBatch(sent),link,source}
    const stage=join(library,'.pending-'+id),refs:string[]=[]
    // Commit only after the single document and both participants' relative indexes exist.
    mkdirSync(library,{recursive:true})
    mkdirSync(stage)
    try{
      writeFileSync(join(stage,'正文.md'),body,{flag:'wx'})
      writeFileSync(join(stage,'信封.json'),JSON.stringify(info,null,2),{flag:'wx'})
      for(const name of new Set([from,to])){
        const dir=join(root,'灵',name,'往来','信件')
        if(!lstatSync(dir).isDirectory())throw Error('信件目录不可用')
        const index=join(dir,id+'.md')
        writeFileSync(index,`[${from} → ${to}](../../${link})\n\n${summary}\n`,{flag:'wx'})
        refs.push(index)
      }
      publishDirectory(stage,folder(id))
      return info
    }catch(e){
      for(const file of refs)rmSync(file,{force:true})
      rmSync(stage,{recursive:true,force:true})
      throw e
    }
  }
  return {send,list,envelope,open}
}
