import {el,esc,help,notify,opt,problem} from './ui'
import type {Upload} from '../server/images.ts'
import type {Draft} from './launch'

export const precision=(selected='high')=>opt('high','高清',selected==='high')+opt('original','原始精度',selected==='original')
export function picture(url:string,label:string){
  if(!/^data:image\/(?:png|jpeg|webp|gif);base64,/i.test(url))return help('无本地图像')
  return '<figure class="picture"><img loading="lazy" src="'+esc(url)+'" alt="'+esc(label)+'"><figcaption>'+esc(label)+'</figcaption></figure>'
}
export const pictureFields='<div class="line"><strong>图片与截图</strong><button type="button" class="under" id="pickImage">添加图片</button></div>'+
  '<input hidden type="file" id="images" multiple accept="image/png,image/jpeg,image/webp,image/gif"><div id="pictures"></div>'+
  help('可直接粘贴截图。启动时保存为本次行动的材料，发送给模型会消耗额度。每张最多 12 MiB。')

const dataUrl=(file:File)=>new Promise<string>((resolve,reject)=>{
  const reader=new FileReader()
  reader.onload=()=>resolve(String(reader.result))
  reader.onerror=()=>reject(Error('无法读取图片'))
  reader.readAsDataURL(file)
})
export function bindPictures(draft:Draft){
  const input=el<HTMLInputElement>('images'),list=el('pictures')
  const images=draft.images??=[]
  function render(){
    list.replaceChildren()
    images.forEach((img,i)=>{
      const row=document.createElement('div')
      row.className='image-row'
      row.innerHTML=picture(img.url,'图像/'+(i+1))+
        '<div><select aria-label="发送时机">'+opt('send','随首轮发送',img.send)+opt('offer','仅供构思选取',!img.send)+'</select>'+
        '<select aria-label="图像精度">'+precision(img.detail)+'</select></div><button type="button" class="plain">移除</button>'
      const [mode,detail]=row.querySelectorAll('select')
      mode.onchange=()=>{img.send=mode.value==='send'}
      detail.onchange=()=>{img.detail=detail.value as Upload['detail']}
      row.querySelector('button')!.onclick=()=>{images.splice(i,1);render()}
      list.append(row)
    })
  }
  render()
  async function add(files:File[]){
    if(!files.length||draft.loading)return
    if(images.length+files.length>8)return notify('最多添加 8 张图片')
    if(files.some(f=>f.size>12*1024*1024||!/^image\/(png|jpeg|webp|gif)$/i.test(f.type)))return notify('请选择 12 MiB 以内的 PNG、JPEG、WebP 或 GIF')
    draft.loading=true
    try{
      const urls=await Promise.all(files.map(dataUrl))
      images.push(...urls.map(url=>({url,send:true})))
      render()
    }catch(e){notify(problem(e))}
    finally{draft.loading=false}
  }
  el('pickImage').onclick=()=>input.click()
  input.onchange=()=>{void add(Array.from(input.files??[]));input.value=''}
  document.onpaste=e=>{
    if(!list.isConnected||el<HTMLDialogElement>('popup').open)return
    const files=Array.from(e.clipboardData?.files??[]).filter(f=>f.type.startsWith('image/'))
    if(files.length){e.preventDefault();void add(files)}
  }
}
