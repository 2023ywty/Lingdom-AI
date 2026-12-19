import {patchAction} from './client'
import {el,esc,help,modal} from './ui'
import type {Preview} from '../server/patch.ts'

export function differences(preview:Preview){
  return preview.changes.map(c=>{
    const title=c.to?'移动':{add:'新增',delete:'删除',update:'修改'}[c.op]
    const lines=c.diff.split(/\r?\n/).map(line=>{
      const tone=line.startsWith('+')?'plus':line.startsWith('-')?'minus':line.startsWith('@@')?'range':''
      return tone?'<span class="'+tone+'">'+esc(line)+'</span>':esc(line)
    }).join('\n')
    return '<div class="patch"><strong>'+title+' · '+esc(c.path)+(c.to?' → '+esc(c.to):'')+'</strong>'+
      (lines?'<pre>'+lines+'</pre>':help('正文无变化'))+'</div>'
  }).join('')
}

export function openPatch(directory:string){
  let version:string|undefined
  const controller=new AbortController()
  modal('文件补丁',help(directory)+help('预览使用本机 Core，确认应用才会修改文件。两步都不调用模型。')+
    '<label>补丁原文<textarea name="patch" rows="9" spellcheck="false" required placeholder="*** Begin Patch&#10;*** Update File: 示例.md&#10;@@&#10;-旧行&#10;+新行&#10;*** End Patch"></textarea></label><div id="patchResult"></div>',
    '预览差异',async(data,form)=>{
      const field=form.querySelector('textarea')!,button=form.querySelector('button[type=submit]')!
      const output=el('patchResult')
      field.readOnly=true
      try{
        const result=await patchAction({directory,op:'apply_patch',args:{patch:String(data.get('patch'))},version},controller.signal)
        if(!form.isConnected)return false
        version=result.applied?undefined:result.version
        button.textContent=version?'应用这份补丁':'预览差异'
        output.innerHTML='<strong>'+(result.applied?'已应用':'待确认')+' · '+result.changes.length+' 个文件</strong>'+differences(result)
        output.scrollIntoView({block:'nearest'})
      }catch(e){reset();throw e}
      finally{field.readOnly=false}
      return false
    })
  const popup=el<HTMLDialogElement>('popup')
  function reset(){
    version=undefined
    el('patchResult').replaceChildren()
    popup.querySelector('button[type=submit]')!.textContent='预览差异'
  }
  popup.querySelector('textarea')!.oninput=reset
  popup.addEventListener('close',()=>controller.abort(),{once:true})
}
