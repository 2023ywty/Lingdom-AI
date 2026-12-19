import {btn,el,help,json,modal,opt} from './ui'
import {picture,precision} from './pictures'
import {fileAction,imageAction} from './client'
import type {FileArgs} from '../server/files.ts'

export function openFiles(directory:string){
  const options={list:'枚举目录',stat:'定位文件或目录',read:'读取文件',image:'查看图片',search:'搜索文件名与正文',watch:'监听一次变化',write:'写入文件'}
  const controller=new AbortController()
  let original:{path:string,text:string,version:string}|undefined
  modal('项目文件',help(directory)+help('直接操作本机文件，不调用模型。路径相对于工作目录。')+
    '<label>操作<select id="operation" name="op">'+Object.entries(options).map(([op,label])=>opt(op,label)).join('')+'</select></label>'+
    '<label>相对路径<input name="path" placeholder="."></label>'+
    '<label id="imageDetail">图像精度<select name="detail">'+precision()+'</select></label>'+
    '<div id="paging"><label>起始位置<input type="number" min="0" name="offset" value="0"></label></div>'+
    '<div id="searchFile"><label>搜索文字<input name="query"></label></div>'+
    '<div id="watchFile"><label>监听毫秒数<input name="ms" type="number" min="1" max="90000" value="5000"></label></div>'+
    '<div id="writeFile"><label>原文件版本<input name="version" placeholder="新建时留空，替换时填写读取结果中的 version"></label>'+
    '<label>文件全文<textarea name="text" rows="7"></textarea></label>'+help('将以 UTF-8 写入整个文件，空白正文会写成空文件。')+'</div>'+
    '<div id="fileResult"></div>','执行',async (data,form)=>{
      const op=String(data.get('op')) as FileArgs['op']|'write'|'image'
      const path=String(data.get('path'))||'.'
      const output=el('fileResult')
      if(op==='image'){
        output.textContent=''
        const detail=data.get('detail')==='original'?'original':'high'
        const {url,...image}=await imageAction({op:'view_image',directory,args:{path,detail}},controller.signal)
        output.innerHTML=picture(url,image.width+' × '+image.height+' · '+detail)+json(image)
        return false
      }
      const offset=Number(data.get('offset'))
      const version=String(data.get('version'))||undefined
      let text=String(data.get('text'))
      if(original?.path===path&&original.version===version&&original.text.includes('\r\n')&&!/(?<!\r)\n/.test(original.text))
        text=text.replaceAll('\n','\r\n')
      const args:FileArgs=op==='watch'?{op,path,ms:Number(data.get('ms'))}:
        op==='search'?{op,path,query:String(data.get('query')),offset}:
        op==='list'||op==='read'?{op,path,offset}:{op:'stat',path}
      output.textContent=op==='watch'?'正在监听…':''
      const result=await fileAction(op==='write'?{op:'write_file',directory,args:{path,text,version}}:
        {op:'files',directory,args},controller.signal).finally(()=>{output.textContent=''})
      if(!form.isConnected)return false
      output.innerHTML=json(result)
      if(op==='read'&&!offset&&'text' in result&&typeof result.text==='string'&&result.version&&!result.offset){
        const loaded={path,text:result.text,version:result.version}
        output.insertAdjacentHTML('afterbegin',btn('editText','载入全文编辑','plain'))
        output.querySelector('button')!.onclick=()=>{
          original=loaded
          field.value='write'
          choose()
          form.querySelector<HTMLInputElement>('[name=path]')!.value=path
          form.querySelector<HTMLInputElement>('[name=version]')!.value=loaded.version
          const editor=form.querySelector('textarea')!
          editor.value=loaded.text
          editor.focus()
        }
      }
      if(op==='write'&&'version' in result&&result.version){
        original={path,text,version:result.version}
        form.querySelector<HTMLInputElement>('[name=version]')!.value=result.version
      }
      return false
    })
  const dialog=el<HTMLDialogElement>('popup')
  dialog.addEventListener('close',()=>controller.abort(),{once:true})
  const field=el<HTMLSelectElement>('operation')
  function choose(){
    const op=field.value
    for(const [id,show] of Object.entries({imageDetail:op==='image',paging:['list','search','read'].includes(op),searchFile:op==='search',watchFile:op==='watch',writeFile:op==='write'})){
      const section=el(id)
      section.hidden=!show
      for(const input of section.querySelectorAll<HTMLInputElement|HTMLTextAreaElement>('input,textarea'))input.disabled=!show
    }
    dialog.querySelector('button[type=submit]')!.textContent=op==='write'?'写入真实文件':'执行'
  }
  field.onchange=choose
  choose()
}
