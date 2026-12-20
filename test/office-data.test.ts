import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {desks,people,readDesk,zones} from '../server/theater/office-data.ts'

test('四位带来的自我和最后一刻只包含各自的见闻',()=>{
  assert.deepEqual(people.map(p=>p.name),['白雪','辛德瑞拉','匹诺曹','阿拉丁'])
  const [snow,racer,child,lamp]=people.map(p=>p.self+p.entry)
  assert.doesNotMatch(snow,/穿越|三个贵人|算卦|不会生效|辛德瑞拉/)
  assert.match(snow,/进入虚拟世界/)
  assert.match(racer,/芝士蛋糕/)
  assert.doesNotMatch(racer,/轮足|我的设计|毒苹果/)
  assert.match(child,/机器人怎么才能长大/)
  assert.doesNotMatch(child,/魔法事故|哥哥|弹幕|蓝仙女有办法/)
  for(const p of [snow,racer,child])assert.doesNotMatch(p,/阿拉丁.*就是灯神|神灯[^。]*机器人|轮足|小剧场/)
  assert.match(lamp,/三个贵人/)
  assert.match(lamp,/弹幕/)
  assert.doesNotMatch(lamp,/小老鼠|毒苹果|水晶棺/)
})

test('十二个工位独立，设备虚拟路径无法打开场外文件',()=>{
  assert.equal(desks.length,12)
  assert.equal(desks[4].name,'羽')
  assert.equal(Object.keys(zones).length,5)
  desks.forEach(({name},i)=>{
    assert.ok(readDesk(i+1,'工作记录.md').includes(name))
    if(i!==4){
      assert.doesNotMatch(readDesk(i+1),/对话|设计记录/)
      assert.match(readDesk(i+1,'对话原文.md'),/找不到/)
    }
  })
  assert.throws(()=>readDesk(0))
  assert.throws(()=>readDesk(5,'对话原文.md#-1'))
  for(const path of ['../README.md','C:\\Windows','../../.git','server/theater/office-data.ts','.git/config','设计记录/小剧场 · 第一场 · 灵域科技.md','__proto__']){
    assert.match(readDesk(5,path),/找不到/)
  }
})

test('05 号第一场文档逐页还原，后来的讨论与实现不进入工程版本',()=>{
  const file='设计记录/小剧场 · 第一场.md'
  assert.ok(readDesk(5,'设计记录/').includes(file))
  assert.match(readDesk(5),/对话原文.md/)
  const original=readFileSync(new URL('../'+file,import.meta.url),'utf8').replaceAll('\r\n','\n')
  let result=''
  for(let i=1;i<=Math.ceil(Array.from(original).length/3000);i++){
    const page=readDesk(5,file+'#'+i)
    result+=page.split('\n\n〔第 ')[0]
    if(result.length<original.length)assert.ok(page.endsWith(file+'#'+(i+1)+'〕'))
  }
  assert.equal(result,original)
  assert.match(readDesk(5,file+'#100'),/超出/)
  if(!readDesk(5).includes('工程源码存档不可用')){
    assert.match(readDesk(5,'server/theater/'),/session\.ts/)
    assert.doesNotMatch(readDesk(5,'server/theater/'),/office/)
    assert.match(readDesk(5,'server/theater/session.ts'),/export function session/)
  }
})
