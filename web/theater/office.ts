import type {Performance} from '../../server/theater/contract.ts'
import {desks,zones,point as xy,officeClock as stageTime} from '../../server/theater/office-desks.ts'
import {esc,modal} from '../ui'
import './office.css'

type Place=string|number
const two=(n:number)=>String(n).padStart(2,'0')
export {stageTime}
export const names=['白雪','辛德瑞拉','匹诺曹','轮足机器人']
const rooms=Object.keys(zones)
const series=(n:number,draw:(i:number)=>string)=>Array.from({length:n},(_,i)=>draw(i)).join('')
const place=(p:Place)=>typeof p==='number'?two(p)+' 号工位':p
export function inspectPlace(e:Event){
  const key=(e.target as Element).closest<SVGElement>('[data-place]')?.dataset.place
  if(!key)return
  e.preventDefault()
  const desk=desks[+key-1]
  const title=desk?place(+key)+'　·　'+desk.name+'　/　'+desk.role:key
  modal(title,'<div class="hint">开场布置</div><p>'+esc(desk?.items??zones[key])+'</p>')
}
export function arrival(s:Performance){
  return `<div class="arrival">
    <div class="overline">开场前　/　23:40</div>
    <h3>四位来客</h3>
    <p>十六楼，灵域项目组。员工都已下班，十二台电脑全部关机。北窗透进邻楼的灯光。</p>
    <div class="arrivals">${s.office!.seats.map((p,i)=>`<div class="who-${i}"><b>${esc(s.cast[i].address)}</b>${names[i]}<span>${place(p)}　·　${esc(desks[p-1].name)}</span></div>`).join('')}</div>
    <p class="hint">本场落点已保存。点击「开幕」并确认「同时唤醒」后，公开发言和现场变化会依次出现在这里。</p>
  </div>`
}

// Dimensions and the origin are in metres. Only public locations are drawn.
function layout(){
  const work=series(12,i=>{
    const [x,y]=xy(i+1)!,d=y<4?-1:1
    return `<g transform="translate(${x} ${y})">
      <text y="${1.42*d}">${two(i+1)}${i===4?' 羽':''}</text>
      <g transform="scale(1 ${-d})"><rect x="-.37" y="-.32" width=".74" height=".67" rx=".14" fill="#243f50"/>
      <rect x="-.92" y=".58" width="1.84" height=".91" rx=".08" fill="#274251"/>
      <path d="M-.49 1.26h.98" stroke="#7c9da6" stroke-width=".11"/>
      <rect x="-.34" y=".78" width=".68" height=".21" fill="#142534"/><circle cx=".57" cy=".87" r=".1"/></g></g>`
  })
  const plant=`<g fill="#285d58" stroke="#3d8274">${series(3,i=>`<ellipse rx=".18" ry=".53" transform="rotate(${60*i})"/>`)}</g>`
  return `<rect width="24" height="15" fill="#0b1b2a" stroke="none"/>
    <path d="M.2 .2H23.8" stroke="#82b7c9" stroke-width=".23"/>
    <path d="M.2 .2H23.8" stroke="#203949" stroke-width=".23" stroke-dasharray=".045 1.43"/>
    <path d="M0 9.1H24" stroke-dasharray=".12 .23" opacity=".58"/>
    <g fill="#213547"><rect x="7.3" y="3.65" width="1.4" height="1.7" rx=".1"/>
      <rect x="15.3" y="3.65" width="1.4" height="1.7" rx=".1"/>
      <path d="M7.57 4.13h.86v.75h-.86z M15.52 4h.96v1h-.96z M15.72 4.8l.52-.62"/></g>
    ${work}
    <path d="M0 10h4.2m1.4 0H7m1.5 0H10v5m-3.6 0v-5m7.6 5v-5h1.3m1.4 0h2.1m1.6 0H24m-6 0v5" stroke-width=".08"/>
    <path d="M4.2 10v1.3a1.3 1.3 0 0 0 1.3-1.3 M18.8 10v1.3a1.3 1.3 0 0 0 1.3-1.3" opacity=".55"/>
    <g fill="#1a3141">
      <rect x=".85" y="12.19" width="4.7" height="1.36" rx=".48"/>
      ${series(6,i=>[11.89,13.9].map(y=>`<rect x="${1.15+.72*i}" y="${y}" width=".52" height=".35" rx=".09"/>`).join(''))}
      <path d="M6.6 11.8h.8v2.14h2.4v.82H6.6z M7.8 14.15h.8v.41h-.8z"/>
      <path d="M14.4 13.6h2.84v1.11H14.4z M14.7 13.6v.75h2.26v-.75 M14.4 11.77h.86v.88h-.86z M16.36 11.77h.86v.88h-.86z"/>
      <ellipse cx="15.78" cy="13" rx=".67" ry=".27"/>
      <path d="M18.6 12h3.94v1.78H18.6z M19 12.33h1.24v1H19z M22.9 10.34h.83v4.35h-.83z M21.46 12.52h.75v.68h-.75z"/>
      <path d="M21.42 12.88l-1.17-.5v1z" fill="#447679"/>
    </g>
    <path d="M10 10h4v4.95h-4z" fill="#705337" opacity=".19" stroke="none"/>
    <path d="M12 13.31v1.34m-.3-.35.3.35.3-.35" stroke="#e6c494" stroke-width=".07"/>
    ${rooms.map(room=>`<text x="${xy(room)![0]}" y="10.92">${room}</text>`).join('')}
    <path d="M.65 8.72v-.33m0 .17h5m0-.17v.33" stroke="#7898a9"/><text x="6.43" y="8.57">5 m</text>
    ${[[.8,1.26],[23.15,1.26],[17.46,14.26]].map(([x,y])=>`<g transform="translate(${x} ${y})">${plant}</g>`).join('')}`
}
const plan=layout()
const details=[...desks.map((_,i)=>i+1),...rooms].map(p=>{
  const [x,y]=xy(p)!,desk=typeof p==='number'?desks[p-1]:null
  const title=desk?place(p)+' · '+desk.name+' · '+desk.role:place(p)
  const w=desk?1.94:3.46,h=desk?3.54:4.48
  return `<rect data-place="${p}" role="button" tabindex="0" aria-label="${esc(title)}" x="${x-w/2}" y="${y-h/2}" width="${w}" height="${h}" rx=".12"><title>${esc(title)}</title></rect>`
}).join('')
function markers(points:Place[],active:number){
  const robot=xy(points[3])
  const circle=robot?`<circle cx="${robot[0]}" cy="${robot[1]}" r="10" stroke="#62cbbb" fill="#5ed5c3" fill-opacity=".065" stroke-dasharray=".2 .18" stroke-width=".055"/>`:''
  return circle+points.map((p,i)=>{
    const at=xy(p)
    if(!at)return ''
    const all=points.flatMap((x,j)=>p===x?[j]:[]),a=2*Math.PI*all.indexOf(i)/all.length
    const x=at[0]+(all.length>1?.74*Math.cos(a):0), y=at[1]+(all.length>1?.74*Math.sin(a):0)
    return `<g class="who-${i}" transform="translate(${x} ${y})"><title>${names[i]} · ${esc(place(p))}</title>
      ${i===active?'<circle r=".69" fill="none" stroke="currentColor" stroke-width=".06"/>':''}
      <circle r=".5" fill="currentColor" stroke="#0b1b2a" stroke-width=".07"/>
      <text class="pin">${'甲乙丙丁'[i]}</text></g>`
  }).join('')
}
export function officePicture(s:Performance,tick:number,points:Place[],active:number){
  const state=s.phase==='ready'?'落点预览':tick<s.tick?'历史位置':'场内时刻'
  return `<div class="floor-head"><span>16F　·　灵域科技</span><span>${state}　<b>${stageTime(tick)}</b></span></div>
    <svg class="floor" viewBox="0 0 24 15" fill="none" aria-label="十六楼平面图，北窗朝上" role="group" stroke="#496675" stroke-width=".045" stroke-linejoin="round">${plan}${markers(points,active)}${details}</svg>
    <div class="people">${points.map((p,i)=>`<div class="who-${i}${i===active?' speaker':''}"><b>${esc(s.cast[i].address)}</b>${names[i]}<span>${esc(place(p))}</span></div>`).join('')}</div>
    <div class="map-key">${xy(points[3])?'机器人周围十米':'机器人在图外'}<span>点工位或区域查看开场布置</span></div>`
}
