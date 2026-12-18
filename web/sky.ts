/** The distant sky is painted once; the near field lives in the three-dimensional scene. */
export function random(seed:number){
  return ()=>{
    seed=(Math.imul(seed,1664525)+1013904223)>>>0
    return seed/4294967296
  }
}

export function noiseField(seed:number){
  const next=random(seed)
  const grid=Float32Array.from({length:65536},()=>next()-.5)
  return (x:number,y:number)=>{
    const i=Math.floor(x),j=Math.floor(y)
    const ix=(i+1)&255,iy=((j+1)&255)<<8,ox=i&255,oy=(j&255)<<8
    const u=x-i,v=y-j,a=u*u*(3-2*u),b=v*v*(3-2*v)
    return (grid[oy+ox]*(1-a)+grid[oy+ix]*a)*(1-b)+(grid[iy+ox]*(1-a)+grid[iy+ix]*a)*b
  }
}

export function paintSky(canvas:HTMLCanvasElement){
  const randomStar=random(856),field=noiseField(1973)
  const w=canvas.width=1900,h=canvas.height=1240
  const ctx=canvas.getContext('2d')!
  const cloud=document.createElement('canvas')
  cloud.width=w/2;cloud.height=h/2
  const c=cloud.getContext('2d')!,pixels=c.createImageData(w/2,h/2)
  function fbm(x:number,y:number){
    let z=0
    for(let i=0,a=.52;i<7;i++,a*=.56){
      z+=a*field(x,y)
      const t=x
      x=1.64*x+1.21*y
      y=1.64*y-1.21*t
    }
    return z
  }
  // Swirling dust follows two curved, warped bands; leave the central reading area quiet.
  for(let y=0,o=0;y<h/2;y++){
    for(let x=0;x<w/2;x++,o+=4){
      const u=2*x/w-.5,v=2*y/h-.42
      const drift=fbm(5*u+2,5*v-4)
      const warp=fbm(6*u+drift,6*v+drift)
      const mist=fbm(20*u+warp*2,16*v+warp*3)
      const m=v+.33*Math.sin(u*3.7)-.43*u-.09-.33*drift-.23*warp
      const plume=Math.exp(-Math.abs(m)*8)*Math.max(0,.4+drift+.86*warp+1.15*mist)
      const dust=Math.exp(-Math.abs(m+.26)*8)*Math.max(0,.36+drift+.8*mist)
      const warm=Math.exp(-9*(u+.42)**2-45*(v-.03)**2)
      const light=Math.exp(-9*u*u-10*v*v)
      const glow=plume*(.6+warm)
      const shade=Math.min(1,Math.max(.15,1.15-2*v*v-1.7*u*u))
      pixels.data[o]=6+shade*(6*light+glow*(12+27*warm)+9*dust)
      pixels.data[o+1]=12+shade*(21*light+glow*(48-16*warm)+14*dust)
      pixels.data[o+2]=22+shade*(23*light+glow*(60-18*warm)+31*dust)
      pixels.data[o+3]=255
    }
  }
  c.putImageData(pixels,0,0);ctx.drawImage(cloud,0,0,w,h)
  ctx.globalCompositeOperation='lighter'
  for(let i=0;i<8800;i++){
    const x=randomStar()*w,y=randomStar()*h
    const r=Math.pow(randomStar(),5)*1.12+.22
    const a=(.18+.66*randomStar())*Math.min(1,r*1.25)
    const tone=randomStar()
    ctx.fillStyle=tone<.08?'#f4c694':tone<.62?'#92cbe0':'#eef7ff'
    ctx.globalAlpha=a
    ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fill()
    if(r>1.12&&a>.57){
      ctx.globalAlpha=a*.68
      const gradient=ctx.createRadialGradient(x,y,0,x,y,8)
      gradient.addColorStop(0,'#acdcedaa');gradient.addColorStop(.28,'#69adbf40');gradient.addColorStop(1,'#477ec000')
      ctx.fillStyle=gradient;ctx.fillRect(x-8,y-8,16,16)
      if(a>.71){
        ctx.fillStyle='#bee4ff8a'
        ctx.fillRect(x-.45,y-4,.9,8);ctx.fillRect(x-3,y-.45,6,.9)
      }
    }
  }
  ctx.globalCompositeOperation='source-over';ctx.globalAlpha=1
}
