import * as T from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { flareMap, genesis } from './forms3d'
import { paintSky, random } from './sky'
const vec=(x=0,y=0,z=0)=>new T.Vector3(x,y,z)
const initial=vec(2,5.2,23).normalize()
const reduce=matchMedia('(prefers-reduced-motion: reduce)')
const width=()=>Math.max(innerWidth,1)
const height=()=>Math.max(innerHeight,1)

export function worldMap(element:HTMLElement){
  const sky=document.createElement('canvas'),canvas=document.createElement('canvas')
  sky.id='sky'
  canvas.id='space';canvas.setAttribute('aria-label','灵域，拖动旋转，滚轮缩放')
  element.append(sky,canvas)
  paintSky(sky)
  const context=canvas.getContext('webgl2',{alpha:true,antialias:true,powerPreference:'low-power'})
  const renderer=context?new T.WebGLRenderer({canvas,context,alpha:true,antialias:true}):null
  const painter=renderer?null:canvas.getContext('2d')
  const camera=new T.PerspectiveCamera(42,width()/height(),.1,5000)
  const scene=new T.Scene()
  const sprite=flareMap()
  const controls=new OrbitControls(camera,canvas)
  const chaos=genesis(sprite,407)
  scene.add(chaos.root)

  let panel=false,dirty=true,lastPaint=0
  const pane=()=>panel?document.getElementById('sheet')!.offsetWidth:0
  const emptyDistance=()=>Math.max(21,height()*14/Math.max(1,width()-pane()))
  camera.position.copy(initial).multiplyScalar(emptyDistance())
  controls.enableDamping=true;controls.dampingFactor=.15
  controls.minPolarAngle=.12;controls.maxPolarAngle=1.44
  controls.zoomSpeed=.9
  let pending:{target:T.Vector3;position:T.Vector3}|null=null
  controls.enablePan=false
  controls.minDistance=10;controls.maxDistance=70
  function size(){
    const dpr=Math.min(devicePixelRatio||1,1.7)
    if(renderer){
      renderer.setPixelRatio(dpr)
      renderer.setSize(width(),height(),false)
    }else{
      canvas.width=width()*dpr;canvas.height=height()*dpr
      painter?.setTransform(dpr,0,0,dpr,0,0)
    }
    camera.aspect=width()/height()
    camera.updateProjectionMatrix()
    all()
    dirty=true
  }
  size()
  window.addEventListener('resize',size)
  controls.addEventListener('start',()=>{pending=null})
  controls.addEventListener('change',()=>{dirty=true})
  function fly(to:T.Vector3,distance:number,direction:T.Vector3){
    pending={target:to.clone(),position:to.clone().addScaledVector(direction,distance)}
    dirty=true
  }
  function all(){fly(vec(),emptyDistance(),initial)}
  function zoom(f:number){
    const direction=camera.position.clone().sub(controls.target).normalize()
    fly(controls.target,T.MathUtils.clamp(controls.getDistance()*f,controls.minDistance,controls.maxDistance),direction)
  }
  function project(v:T.Vector3){
    v.project(camera)
    v.x=Math.round(width()*(1+v.x)/2);v.y=Math.round(height()*(1-v.y)/2)
    return v
  }
  function paintFallback(ctx:CanvasRenderingContext2D){
    ctx.clearRect(0,0,width(),height())
    const center=vec(),o=project(center.clone())
    const d=height()/camera.position.distanceTo(center)/.77
    const rnd=random(42)
    const g=ctx.createRadialGradient(o.x,o.y,0,o.x,o.y,4*d)
    g.addColorStop(0,'#e3fffa');g.addColorStop(.16,'#8eeede6e')
    g.addColorStop(.43,'#61e9e539');g.addColorStop(.46,'#abfff961');g.addColorStop(1,'#26708300')
    ctx.fillStyle=g;ctx.fillRect(o.x-4*d,o.y-4*d,d*8,d*8)
    ctx.strokeStyle='#9beded47'
    for(const rad of [1.4,2.1,3.4,4.6,6,7.9]){
      ctx.beginPath()
      for(let i=0;i<=90;i++){
        const a=Math.PI*2*i/90,pt=project(center.clone().add(vec(rad*Math.cos(a),-1.7,rad*Math.sin(a))))
        ctx.lineTo(pt.x,pt.y)
      }
      ctx.stroke()
    }
    ctx.fillStyle='#a5fbfb8a'
    for(let i=0;i<4200;i++){
      const a=rnd()*Math.PI*2,radius=.8+rnd()*1.55
      const pt=project(center.clone().add(vec(radius*Math.cos(a),Math.sin(a*3)*1.72,.9*radius*Math.sin(a))))
      ctx.fillRect(pt.x,pt.y,1.2,1.2)
    }
  }
  function frame(now:number){
    requestAnimationFrame(frame)
    if(document.hidden)return
    const moving=dirty||pending
    const budget=renderer?(moving?15:35):85
    if(now-lastPaint<budget)return
    if(!moving&&(!renderer||reduce.matches))return
    const step=reduce.matches?1:1-Math.pow(.87,Math.min(now-lastPaint,84)/16.667)
    lastPaint=now
    if(pending){
      camera.position.lerp(pending.position,step)
      controls.target.lerp(pending.target,step)
      if(camera.position.distanceTo(pending.position)+controls.target.distanceTo(pending.target)<.018)pending=null
    }
    const damping=controls.update()
    const offsetY=height()*.108
    camera.setViewOffset(width(),height(),pane()/2,offsetY,width(),height())
    camera.updateMatrixWorld()
    dirty=damping
    chaos.tick(reduce.matches?0:now*.001)
    if(renderer)renderer.render(scene,camera)
    else if(painter)paintFallback(painter)
  }
  requestAnimationFrame(frame)
  let previousWidth=0
  return {all,zoom,panel(open:boolean){
    panel=open
    if(pane()!==previousWidth){previousWidth=pane();all()}
  }}
}
