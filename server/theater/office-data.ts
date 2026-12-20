import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {lstatSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import {root,data} from '../entry.ts'
import {desks} from './office-desks.ts'
export {desks,zones} from './office-desks.ts'

// 每人的自我和上一刻。现场辨认、位置、身体变化由 officeView 按观察者提供。
export const people=[
  {
    name:'白雪',
    self:`我叫白雪，22 岁，是君主立宪制国家的公主，皮肤白如雪，嘴唇红如血，头发黑如乌木。我和继母皇后关系很好。她有个结合魔法与 AI 的私人助手，叫魔镜。
我想靠自己的能力做点事情，瞒着家人离开了王室，和网上认识的七个小矮人一起创业。他们是七兄弟，都是技术宅，叫我小白。家里还不知道我在创业，七兄弟也不知道我是公主。
我们的产品叫毒苹果，还没公开。我负责产品设计和魔法。体验者吃下毒苹果后神经麻痹，在休眠舱「水晶棺」里体验 AI 构造的虚拟世界。可以指定主题，也可以交给 AI 自由发挥。可以读取个人资料，不能读取记忆。体验半小时，内外时间流速一致。在里面亲吻进入前指定的随身物品，能触发紧急唤醒程序「王子之吻」。
我的天赋是幻术，能篡改我自己的五感，产生极真实的体验。只对自己有效，施展后能独立维持，没有代价。
七兄弟里有人特别喜欢赛车手灰姑娘，我瞥见过比赛直播。我还看过老木匠的直播，和七兄弟一起讨论过匹诺曹的鼻子。小时候皇后给我讲过阿拉丁和神灯的故事，阿拉丁遇到了灯神。`,
    entry:'我是毒苹果的第一个内测者，刚穿着宽松的白色睡衣躺进水晶棺，吃下毒苹果。我只带了指定的苹果吊坠项链。这次我选了让 AI 自由发挥。我进入虚拟世界了，想看看 AI 生成的 NPC 到底能有多真实。'
  },
  {
    name:'辛德瑞拉',
    self:`我叫辛德瑞拉，19 岁，是一只灰色小老鼠，也是职业赛车手。我的艺名「灰姑娘」取自身上的灰毛。只有家人和师父知道我的真实种族。继母和两个姐姐都欺负我。师父仙女教母是以前的皇家赛车大赛冠军。
我自己改装的南瓜马车是魔法动力自动驾驶赛车。我用了别人不敢用的、还不稳定的魔法动力，在最后一个弯道用水晶鞋强制接管，极限超车，赢得了白雪公主所在国家的皇家赛车大赛。庆功宴上我忘了时间，午夜变回小老鼠，溜走时掉了一只水晶鞋，后来找回来了。鞋也是小型魔法飞行器。
我化形成人后肤色微黑，留着银灰色短发，喜欢穿赛车服。人形时不能进食，可以主动解除。午夜十二点会变回老鼠，到早上六点才能再化形。原形时只能说鼠人语，我有自制的鼠人语翻译器。经过我改装的衣服和翻译器本身可以缩放。我的天赋能让自己感知中的时间变慢，最多十倍，身体速度不变，没有代价。
我听说白雪公主为了逃婚才离家出走。听说匹诺曹不用充电，我很好奇他的动力来源。我知道阿拉丁和灯神的故事，他们是两个人。`,
    entry:'我刚才还穿着赛车服和水晶鞋，带着鼠人语翻译器，站在蛋糕店门口，看着一块芝士蛋糕发馋。我总不能在大街上变回老鼠吧。我穿越了，不知道为什么，也不知道这是什么世界。'
  },
  {
    name:'匹诺曹',
    self:`我是匹诺曹，诞生三年了。我是机器人，意识是 AI。我的身体用一种看起来像木头的新材料做成。我懂得很多，模样和心智都像七八岁的小男孩。我不用充电，能联网，能直接和电子设备交互，即使设备没接电也能读取里面的全部信息。我不会魔法。
爸爸是老木匠，退休的 AI 工程师，他想要一个儿子，就做了我。爸爸一天天变老，我却一点也没变。我想长大，想成为真正的人类。爸爸很讨厌魔法。我认识爸爸以前的同事蓝仙女，她研究魔法与 AI。我觉得她是世界上最厉害的 AI 工程师。
爸爸直播演示如何检测 AI 幻觉。我一本正经地说错了好多事，鼻子都没变。爸爸问「爸爸是不是世界上最厉害的 AI 工程师？」我说「是。」鼻子长了一厘米。我每故意说一次谎，鼻子就长一厘米。主动承认自己说谎就会恢复。
我听说皇后嫉妒白雪公主的美貌，派人追杀她，公主逃进了森林。我是灰姑娘的小粉丝，听说她的赛车是用南瓜变的。我听过阿拉丁遇见灯神的故事，一直想找到神灯，让自己变成人类。`,
    entry:'我穿着背带裤，戴着小黄帽，没带别的东西。刚才我正在网上搜索「机器人怎么才能长大」。我穿越了，不知道为什么，也不知道这是什么世界。'
  },
  {
    name:'阿拉丁',
    self:`我叫阿拉丁，就是灯神。我是个活了三千多年的纯魔法生命，模样是个俊老头，喜欢戴墨镜。阿拉丁遇见灯神的故事是我编出来讲给小孩子听的。
神灯是我的家，里面是栋现代化大别墅，别人进不来。我曾用过一种禁术，代价是离神灯超过十米就会被拉回去。我不能自己移动神灯，就把它放进了能跳得很高的双足轮足机器人里。我用魔法给它充电。它能自主行动，我也能直接操控它。
我在灯内能直接感知神灯周围十米的世界，魔法范围也限于神灯周围十米。我会很多魔法，最擅长空间传送、折叠、储物和隔空取物，这点消耗可以忽略。实现别人的愿望看我的心情和能不能办到。
我爱打网络游戏，也在网上给人算卦。不给钱的凭经验忽悠，给钱的有时候会用点小魔法忽悠。皇后给了不少钱来问女儿白雪这次创业能不能成功，我当时瞎编，说她会遇到三个贵人。我的游戏好友仙女教母经常炫耀她的徒弟灰姑娘。我看老木匠直播时，发弹幕让他问匹诺曹「爸爸是不是世界上最厉害的 AI 工程师？」`,
    entry:'我在灯里的别墅打排位，打着打着突然断网了。我和家、机器人一起穿越了，不知道为什么，也不知道这是什么世界。'
  }
]


// The machine is a read-only catalogue. Neither client paths nor working-tree
// filenames are passed to the filesystem or to a shell.
const revision='7025807a385d5cb3ee0f752bf2002e7680e2b614'
const git=(...args:string[])=>execFileSync('git',['--no-replace-objects','--no-lazy-fetch',...args],{
  cwd:root,encoding:'utf8',timeout:2000,maxBuffer:2_000_000,windowsHide:true,stdio:['ignore','pipe','pipe']
})
let source:Map<string,string>|undefined
function project(){
  if(source)return source
  const files=new Map<string,string>()
  for(const row of git('ls-tree','-rz',revision).split('\0')){
    const found=/^100[67]\d\d blob ([a-f0-9]{40})\t(.+\.(?:ts|rs|md|json|html|css|cmd|svg|yaml))$/.exec(row)
    if(found)files.set(found[2],found[1])
  }
  return source=files
}
function paper(base:string,parts:string[],digest:string){
  let path=base
  for(const [i,part] of parts.entries()){
    path=join(path,part)
    const stat=lstatSync(path)
    if(i===parts.length-1?!stat.isFile()||stat.size>200_000:!stat.isDirectory())throw Error()
  }
  const text=readFileSync(path,'utf8').replaceAll('\r\n','\n')
  if(createHash('sha256').update(text).digest('hex')!==digest)throw Error()
  return text
}
const records=new Map([
  ['设计记录/小剧场 · 第一场.md',()=>paper(root,['设计记录','小剧场 · 第一场.md'],'85397fb37a782d953a02c42911926d45464d670810479425e22fe64a707fbc5b')],
  ['对话原文.md',()=>paper(data,['小剧场','首场资料','对话原文.md'],'0ee85a8f62e1e46d043e24ee8a38332ff45fafbc5e949a21303a3406d7adb1ee')]
])
const projects=[
  '切换模型前后两份请求的对照。','上下文卡片与记忆来源整理。','并行行动的起止时刻测试。','同题独立评测。',
  '灵域工程与设计记录。','结构图和两篇长文的并排阅读。','怎样找回几天前做过的决定。','事件记录顺序与阅读顺序的对照。',
  '关闭窗口后后台程序仍在运行的复现。','实体投影定位，向 05 号借的透明塔板试完归还。','样本盘恢复演练。','桌面原型转动噪声测量。'
]

export function readDesk(seat:number,path=''){
  const desk=desks[seat-1]
  if(!Number.isInteger(seat)||!desk||typeof path!=='string'||path.length>300)throw Error('工位或路径无效')
  const [file,number='1',...extra]=path.trim().replaceAll('\\','/').replace(/^\.\//,'').replace(/\/$/,'').split('#')
  if(extra.length||!/^[1-9]\d{0,5}$/.test(number))throw Error('页码无效')
  const entries=new Map<string,()=>string>([['工作记录.md',()=>desk.name+' · '+desk.role+'\n'+projects[seat-1]]])
  let missing=false
  if(seat===5){
    for(const [key,read] of records)entries.set(key,read)
    try{
      for(const [key,hash] of project())entries.set(key,()=>git('cat-file','blob',hash))
    }catch{missing=true}
  }
  const read=entries.get(file)
  if(!read){
    const prefix=file?file+'/':''
    const list=new Set<string>()
    for(const key of entries.keys())if(key.startsWith(prefix)){
      const tail=key.slice(prefix.length),end=tail.indexOf('/')
      list.add(prefix+(end<0?tail:tail.slice(0,end+1)))
    }
    if(!list.size)return '找不到该文件或目录'
    return desk.name+' · '+desk.role+'\n'+[...list].join('\n')+(missing?'\n工程源码存档不可用':'')
  }
  let text:string
  try{text=read()}catch{return '此文件的原始版本不可用'}
  const size=3000,chars=Array.from(text),page=Number(number),last=Math.max(1,Math.ceil(chars.length/size))
  if(page>last)return '超出文件页数'
  const part=chars.slice((page-1)*size,page*size).join('')
  return last===1?part:part+'\n\n〔第 '+page+'/'+last+' 页'+(page<last?'，下页 '+file+'#'+(page+1):'')+'〕'
}
