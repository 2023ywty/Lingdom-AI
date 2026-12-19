import {execFile} from 'node:child_process'
import {readFileSync,statSync} from 'node:fs'
import {join} from 'node:path'
import {binary,core} from './entry.ts'
import {locate,verifyProject,type Project} from './project.ts'

type Detail='high'|'original'
export type ImageArgs={path:string,detail?:Detail}
export type Upload={url:string,detail?:Detail,send:boolean}
export type ImageData={url:string,detail:Detail,sourceWidth:number,sourceHeight:number,width:number,height:number,mime:string,bytes:number}
export type Attachment=ImageData & {send:boolean}

const max=12*1024*1024
function encode(url:string,detail:Detail='high',signal:AbortSignal){
  signal.throwIfAborted()
  if(detail!=='high'&&detail!=='original')throw Error('无效的图像精度')
  if(typeof url!=='string'||!/^data:image\/(?:png|jpeg|webp|gif);base64,/i.test(url)||url.length>max*4/3+32)
    throw Error('请选择 12 MiB 以内的 PNG、JPEG、WebP 或 GIF')
  return new Promise<ImageData>((resolve,reject)=>{
    const worker=execFile(join(core,binary),['--encode-image'],{cwd:core,windowsHide:true,signal,timeout:30000,maxBuffer:20*1024*1024,encoding:'utf8'},(error,out)=>{
      if(error)return reject(Error(signal.aborted?'已取消图片读取':'图像编码进程未完成'))
      try{
        const image=JSON.parse(out)
        if(image.error||!image.url)throw Error('图像解码失败 · '+(image.error??'无效的图像'))
        if(image.bytes>max)throw Error('图像编码后超过 12 MiB')
        resolve(image)
      }catch(e){reject(e)}
    })
    worker.stdin!.on('error',reject).end(JSON.stringify({url,detail}))
  })
}
export async function viewImage(workspace:Project,args:ImageArgs,signal:AbortSignal){
  if(!args||typeof args.path!=='string'||Object.keys(args).some(k=>k!=='path'&&k!=='detail'))
    throw Error('请提供工作目录内的相对图片路径')
  const file=locate(verifyProject(workspace),args.path)
  const stat=statSync(file)
  if(!stat.isFile()||stat.size>max)throw Error('请选择 12 MiB 以内的普通图片文件')
  // The decoder detects the actual format from the bytes, independently of the extension.
  const image=await encode('data:image/png;base64,'+readFileSync(file,'base64'),args.detail,signal)
  return {...image,path:args.path}
}
export async function attachments(images:Upload[],signal:AbortSignal){
  if(!Array.isArray(images)||images.length>8)throw Error('一次最多附加 8 张图片')
  const result:Attachment[]=[]
  let size=0
  for(const item of images){
    if(typeof item?.send!=='boolean')throw Error('请指定图片是否随首轮发送')
    const image=await encode(item.url,item.detail,signal)
    if((size+=image.bytes)>18*1024*1024)throw Error('图像编码后合计超过 18 MiB')
    result.push({...image,send:item.send})
  }
  return result
}
