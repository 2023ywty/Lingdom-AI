import * as T from 'three'
import { random } from './sky'

const TAU=Math.PI*2
const materialOptions={transparent:true,depthWrite:false,blending:T.AdditiveBlending}
export function flareMap(){
  const c=document.createElement('canvas')
  c.width=c.height=128
  const ctx=c.getContext('2d')!,g=ctx.createRadialGradient(64,64,0,64,64,64)
  for(const [at,a] of [[0,1],[.07,.91],[.17,.57],[.31,.26],[.5,.12],[.78,.035],[1,0]])
    g.addColorStop(at,'rgba(255,255,255,'+a+')')
  ctx.fillStyle=g;ctx.fillRect(0,0,128,128)
  return new T.CanvasTexture(c)
}
function points(parent:T.Object3D,positions:number[],color:string,size:number,map:T.Texture,opacity=1){
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute(positions,3))
  const dust=new T.Points(geo,new T.PointsMaterial({color,map,size,opacity,...materialOptions}))
  parent.add(dust)
  return dust
}
function glow(parent:T.Object3D,texture:T.Texture,color:string,opacity:number,d:number,x=0,y=0,z=0){
  const s=new T.Sprite(new T.SpriteMaterial({color,map:texture,opacity,...materialOptions}))
  s.scale.setScalar(d);s.position.set(x,y,z)
  parent.add(s)
  return s
}
function orbit(parent:T.Object3D,r:number,y:number,color:string,opacity:number,segments=180,start=0,end=TAU){
  const vertices:T.Vector3[]=[]
  for(let i=0;i<=segments;i++){
    const t=start+(end-start)*i/segments
    vertices.push(new T.Vector3(Math.cos(t)*r,y,Math.sin(t)*r))
  }
  const line=new T.Line(new T.BufferGeometry().setFromPoints(vertices),new T.LineBasicMaterial({color,opacity,...materialOptions}))
  parent.add(line)
  return line
}

export function genesis(map:T.Texture,seed:number){
  const nebula=new T.Group(),r=random(seed)
  const rings=new T.Group()
  nebula.add(rings)
  const filaments=new T.Group()
  nebula.add(filaments)
  const pearl=new T.Mesh(new T.SphereGeometry(1.83,70,40),new T.ShaderMaterial({
    ...materialOptions,
    vertexShader:'varying vec3 n; varying vec3 v; void main(){ vec4 p=modelViewMatrix*vec4(position,1.); n=normalize(normalMatrix*normal); v=-normalize(p.xyz); gl_Position=projectionMatrix*p; }',
    fragmentShader:'varying vec3 n; varying vec3 v; void main(){ float f=1.-abs(dot(normalize(n),normalize(v))); float a=pow(f,3.5)*.44+pow(f,1.5)*.16; gl_FragColor=vec4(.27,.87,1.,a); }'
  }))
  nebula.add(pearl)
  const core=glow(nebula,map,'#a9fcf1',.85,4.1)
  glow(nebula,map,'#218fa8',.42,11)
  glow(nebula,map,'#fffbd4',.89,1.48)
  glow(nebula,map,'#baffef',1,.45)
  glow(nebula,map,'#a4fce8',.61,4).scale.set(6,.08,1)
  const haloColor='#87f2df'
  for(const [d,op] of [[2.89,.26],[3,.12],[4.18,.27],[5.85,.22],[5.96,.12],[8.46,.12]]){
    const ring=orbit(rings,d,-1.78,haloColor,op)
    if(d>4){
      const arc=r()*TAU
      orbit(rings,d,-1.78,'#a4e6f3',.56,48,arc,arc+.75)
      glow(ring,map,'#ecffce',.93,.41,Math.cos(arc)*d,-1.78,Math.sin(arc)*d)
    }
  }
  const scatter:number[]=[],bright:number[]=[],gold:number[]=[]
  for(let i=0;i<17000;i++){
    const theta=r()*TAU,arm=Math.floor(r()*3),u=r()
    const radius=.16+Math.pow(u,1.34)*8.8
    const n=r()+r()+r()-1.5
    const angle=(u*6.2+TAU*arm/3)+n*.42+(i%4===0?theta:0)
    const h=Math.exp(-u*3)*1.44
    const y=-1.83+h+Math.sin(angle*2+u*3)*(.12+u*.11)+(r()-.5)*(.22+Math.abs(n)*.63)
    const store=i%15===0?gold:i%7===0?bright:scatter
    store.push(Math.cos(angle)*radius,y,Math.sin(angle)*radius)
  }
  points(rings,scatter,'#69b4dc',.064,map,.49)
  points(rings,bright,'#9cfbe4',.105,map,.9)
  points(rings,gold,'#fdcf8e',.103,map,.83)
  for(let j=0;j<5;j++){
    const cloud:number[]=[]
    const q=new T.Group()
    filaments.add(q)
    q.rotation.set(.39+j*1.4,j*.55,.64*j+.18)
    const radius=1.82+j*.06
    for(let i=0;i<3300;i++){
      const a=r()*TAU,offset=(r()+r()+r()-1.5)*(.05+.27*(.5+.5*Math.sin(2*a)))
      const d=radius+Math.sin(3*a+j*.32)*.065+offset
      cloud.push(d*Math.cos(a),Math.sin(a*2+j)*.43+offset,d*Math.sin(a))
    }
    points(q,cloud,j===3?'#ffe6b6':j%2?'#93efe2':'#64badc',.058,map,.92)
    const angle=j*1.8
    glow(q,map,j%2?'#ffc991':'#d6ffee',1,.4,radius*Math.cos(angle),Math.sin(2*angle+j)*.43,radius*Math.sin(angle))
  }
  const scattered:number[]=[]
  for(let i=0;i<3100;i++){
    const theta=r()*TAU,d=Math.pow(r(),.46)*2.9,phi=Math.acos(2*r()-1)
    scattered.push(d*Math.cos(theta)*Math.sin(phi),d*Math.cos(phi),d*Math.sin(theta)*Math.sin(phi))
  }
  points(nebula,scattered,'#b5f5e6',.09,map,.79)
  return {root:nebula,tick(s:number){
    rings.rotation.y=s*.033
    filaments.rotation.set(.31*Math.sin(s*.097),s*.088,.12*s)
    core.scale.setScalar(4.2+Math.sin(s*1.3)*.45)
  }}
}
