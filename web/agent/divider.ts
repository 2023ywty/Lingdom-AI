export function divider(host:HTMLElement,bar:HTMLElement,left:HTMLElement,right:HTMLElement,storage:string){
  let fraction=Number(localStorage.getItem(storage))||left.offsetWidth/(left.offsetWidth+right.offsetWidth)
  function size(next:number){
    fraction=Math.min(.67,Math.max(.29,next))
    host.style.setProperty('--left',fraction+'fr')
    host.style.setProperty('--right',1-fraction+'fr')
    bar.setAttribute('aria-valuenow',String(Math.round(fraction*100)))
  }
  bar.setAttribute('aria-valuemin','29');bar.setAttribute('aria-valuemax','67')
  size(fraction)
  const save=()=>localStorage.setItem(storage,String(fraction))
  bar.onpointerdown=e=>{if(e.button===0)bar.setPointerCapture(e.pointerId)}
  bar.onpointermove=e=>{
    if(bar.hasPointerCapture(e.pointerId))size((e.clientX-left.getBoundingClientRect().left)/(left.offsetWidth+right.offsetWidth))
  }
  bar.onlostpointercapture=save
  bar.onkeydown=e=>{
    if(!['ArrowLeft','ArrowRight'].includes(e.key))return
    e.preventDefault();e.stopPropagation();size(fraction+(e.key==='ArrowLeft'?-.03:.03));save()
  }
}
