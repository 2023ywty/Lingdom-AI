import {randomInt} from 'node:crypto'
import {desks,zones,officeClock,point,places,minutes} from './office-desks.ts'
export {officeClock}

type Place=number|string
type Item={name:string,at?:Place,by?:number,food?:boolean}
export type Office={
  seats:number[],positions:Place[],power:boolean[],items:Item[],
  mouse:boolean,speed:number,nose:number,illusion:string,body?:Place,witness:string[][]
}
const letters='甲乙丙丁'
const display=(where:Place)=>typeof where==='string'?where:String(where).padStart(2,'0')+'号工位'
const pos=(o:Office,i:number)=>i===3?o.body??o.positions[3]:o.positions[i]
function distance(a:Place,b:Place){
  const x=point(a),y=point(b)
  if(a===b)return 0
  if(!x||!y)return Infinity
  return Math.hypot(x[0]-y[0],x[1]-y[1])
}
const inReach=(o:Office,p:Place)=>distance(o.positions[3],p)<=10
const visible=(o:Office,i:number,p:Place)=>i===3?inReach(o,p):p===pos(o,i)||typeof p==='number'&&typeof pos(o,i)==='number'

export function office():Office{
  const pool=Array.from({length:12},(_,i)=>i+1)
  const seats=Array.from(letters,()=>pool.splice(randomInt(pool.length),1)[0])
  const items:Item[]=['热敏纸','索引卡','棋钟','信封','透明塔','胶片','录音笔','磁铁','三键小键盘','软袋','眼镜袋','收音机']
    .map((name,n)=>({name,at:n+1}))
  for(const name of ['黑麦饼干','牛奶','小番茄'])items.push({name,at:'茶水间',food:true})
  items.push({name:'透明板',at:'硬件实验区'},{name:'围棋',at:'休息区'},{name:'白板笔',at:'会议室'})
  return {seats,positions:[...seats],power:Array(12).fill(false),items,mouse:false,speed:1,nose:0,illusion:'',witness:seats.map(()=>[])}
}

export function officeNext(o:Office,tick:number){
  if(!o.mouse)return tick+1440-minutes(tick)
}
// Visibility is fixed at occurrence, never re-evaluated from later positions.
function witnessed(o:Office,tick:number,who:number,message:string,where=pos(o,who)){
  for(const [j,history] of o.witness.entries()){
    if(j===who||j===0&&o.illusion||!visible(o,j,where))continue
    history.push(officeClock(tick)+' '+message)
    if(history.length>6)history.shift()
  }
  return message
}
export function officeTick(o:Office,tick:number):{public?:string,wake:number[]}{
  if(minutes(tick)===0&&!o.mouse){
    o.mouse=true
    return {public:witnessed(o,tick,1,'午夜，'+display(o.positions[1])+'的银灰色短发女子变回了一只灰色小老鼠。'),wake:[1]}
  }
  return {wake:[]}
}
function appearance(o:Office,viewer:number,j:number){
  switch(j){
    case 0:return '白雪公主，宽松白色睡衣，苹果吊坠项链'
    case 1:return o.mouse?'灰色小老鼠':(viewer===0?'有些眼熟的女子':'赛车手灰姑娘')+'，银灰短发、赛车服、水晶鞋'
    case 2:return '匹诺曹，像木头做的小男孩，背带裤、小黄帽'+(o.nose?'，鼻子长了 '+o.nose+' 厘米':'')
    case 3:return '双足轮足机器人'+(viewer===1?'，部分结构采用了你的设计':'')
  }
}
function state(o:Office,i:number){
  switch(i){
    case 0:return '穿白色睡衣，戴苹果吊坠项链'
    case 1:return (o.mouse?'灰色小老鼠，说鼠人语':'人形，银灰短发、赛车服')+'，带水晶鞋、鼠人语翻译器。时间感知 '+o.speed+' 倍'
    case 2:return '背带裤、小黄帽，鼻子比原来长 '+o.nose+' 厘米'
    case 3:return (o.body===undefined?'在灯内别墅':'已出灯')+'，机器人携灯位于'+display(o.positions[3])
  }
}

// The lamp moves with the robot. Its resident may also be visible separately.
export function officeView(o:Office,i:number,tick:number):object{
  const here=pos(o,i),carry=o.items.filter(t=>t.by===i).map(t=>t.name)
  const personal={时间:officeClock(tick),位置:display(here),自身:state(o,i),拿着:carry}
  if(i===0&&o.illusion)return {...personal,五感:o.illusion}
  const seen=o.positions.flatMap((where,j)=>i!==j&&visible(o,i,where)?
    [letters[j]+' · '+display(where)+' · '+appearance(o,i,j)]:[])
  if(i!==3&&o.body!==undefined&&visible(o,i,o.body))seen.push(display(o.body)+' · 戴墨镜的俊老头')
  const desk=typeof here==='number'?desks[here-1]:undefined
  const local=desk?{工位牌:desk.name,原陈设:desk.items,电脑:o.power[Number(here)-1]?'开机':'关机'}:
    Object.hasOwn(zones,here)?{原陈设:zones[here]}:'已离开项目组办公室，所在地点为'+display(here)
  const nearby=i===3?[...desks.map((_,n)=>n+1),...Object.keys(places)].filter(p=>inReach(o,p)).map(display):undefined
  return {...personal,近处:local,可拿取:o.items.filter(t=>t.at===here).map(t=>t.name),看见:seen,十米内:nearby,近期目睹:o.witness[i].slice()}
}

const personalGuide=[
  '亲吻（吊坠）；幻术（目标填自己的五感体验，空则解除）。',
  '化形（人或鼠）；时间（1至10倍）；飞行（地点）。',
  '关机也能读取。故意说谎或承认时分别用说谎、承认登记鼻子变化。',
  '灯内移动由机器人载灯，出灯后移动自身；驾驶（地点）操控机器人；出灯、回灯、传送（地点）、隔空取物（物品名）。'
]
export function officeGuide(i:number){
  return 'stage_action 的 op=act，text 填 JSON 字符串，字段为「动作」及可选的「目标」。例 {"动作":"观察"}。动作可用观察、移动（1至12号工位、会议室、茶水间、休息区、硬件实验区、门厅或室外地名）、拿起、放下、吃（物品名）、开机、关机、读取（当前电脑，省略目标列目录，目标填路径或带#页号的文件名）。'+personalGuide[i]+'其他可见动作可用做（目标填自己的动作描述），仅记述，不改上述状态。'
}
function destination(s:string):Place{
  if(!s||s.length>60)throw Error('需要地点')
  const m=s.match(/^(?:工位)?\s*(\d+)\s*(?:号)?(?:工位)?$/)
  if(!m)return s
  const n=Number(m[1])
  if(n<1||n>12)throw Error('工位范围为 1 到 12')
  return n
}
export function officeAct(o:Office,i:number,tick:number,text:string,read:(seat:number,path?:string)=>string):{result:unknown,public?:string}{
  let a
  try{a=JSON.parse(text)}catch{throw Error('动作需要 JSON 字符串。'+officeGuide(i))}
  if(!a||typeof a.动作!=='string'||a.目标!=null&&!['string','number'].includes(typeof a.目标))throw Error('需要动作名称，目标可填文字或数字')
  const op=a.动作,target=String(a.目标??'').trim(),here=pos(o,i)
  const view=()=>officeView(o,i,tick)
  const record=(message:string,at?:Place)=>witnessed(o,tick,i,letters[i]+' · '+message,at)
  const change=(message:string,at?:Place)=>({public:record(message,at),result:view()})
  if(op==='观察')return {result:view()}
  if(op==='做'&&target)return {public:record(target),result:'已记录动作描述'}
  if(op==='移动'||i===1&&op==='飞行'||i===3&&['传送','驾驶'].includes(op)){
    const to=destination(target)
    if(i===3&&op==='传送'&&(o.body===undefined||!inReach(o,to)))throw Error('出灯后可在神灯十米内传送自身')
    if(i===3&&op!=='驾驶'&&o.body!==undefined)o.body=to
    else o.positions[i]=to
    const subject=i===3&&(op==='驾驶'||o.body===undefined)?'双足轮足机器人':''
    if(i===3&&o.body!==undefined&&!inReach(o,o.body)){
      o.body=o.positions[3]
      return change(subject+'移动，戴墨镜的老头被拉回'+display(o.body))
    }
    return change(subject+(op==='飞行'?'飞到':op==='传送'?'传送到':'移到')+display(to),to)
  }
  if(op==='开机'||op==='关机'||op==='读取'){
    if(typeof here!=='number')throw Error('请先到电脑所在的工位')
    if(op==='读取'){
      if(!o.power[here-1]&&i!==2)throw Error('电脑未开机')
      return {result:read(here,target||undefined)}
    }
    o.power[here-1]=op==='开机'
    return change(display(here)+'的电脑'+op)
  }
  if(op==='拿起'||op==='放下'||op==='吃'||i===3&&op==='隔空取物'){
    const t=o.items.find(t=>t.name===target)
    if(!t)throw Error('未找到物品')
    if(op==='放下'){
      if(t.by!==i)throw Error('没有拿着该物品')
      delete t.by;t.at=here
    }else if(op==='吃'){
      if(!t.food||t.at!==here&&t.by!==i)throw Error('没有可吃的该物品')
      if(i===1&&!o.mouse)throw Error('人形时不能进食')
      o.items.splice(o.items.indexOf(t),1)
    }else{
      if(t.at===undefined||!(op==='隔空取物'?inReach(o,t.at):t.at===here))throw Error('物品不在可触及位置')
      delete t.at;t.by=i
    }
    return change(op+' · '+t.name)
  }
  if(i===0){
    if(op==='亲吻')return {public:record('亲吻苹果吊坠'),result:'没有发生变化'}
    if(op==='幻术'){o.illusion=target;return {result:view()}}
  }
  if(i===1){
    if(op==='化形'&&['鼠','人','人形','鼠形'].includes(target)){
      if(target.startsWith('人')&&minutes(tick)<360)throw Error('午夜到早上六点不能化形')
      o.mouse=target.startsWith('鼠')
      return change(o.mouse?'变回一只灰色小老鼠':'化为银灰短发的女子')
    }
    if(op==='时间'){
      const speed=Number(target.replace(/倍$/,''))
      if(!(speed>=1&&speed<=10))throw Error('感知范围为 1 至 10 倍')
      o.speed=speed
      return {result:view()}
    }
  }
  if(i===2&&(op==='说谎'||op==='承认')){
    o.nose=op==='承认'?0:o.nose+1
    return change(o.nose?'鼻子长了一厘米':'鼻子恢复原样')
  }
  if(i===3&&(op==='出灯'||op==='回灯')){
    if(op==='出灯'&&o.body!==undefined||op==='回灯'&&o.body===undefined)return {result:view()}
    if(op==='出灯')o.body=o.positions[3]
    else delete o.body
    return change('戴墨镜的老头在'+display(here)+(op==='出灯'?'出现':'消失'),here)
  }
  throw Error('没有对应动作。'+officeGuide(i))
}
