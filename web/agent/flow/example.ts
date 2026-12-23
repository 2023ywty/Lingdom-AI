import {block,type Graph} from './types'
export function example():Graph {
  const start=block('start','开始',0,0),a=block('think','提炼反馈',0,136),
    b=block('think','提出改动',0,373),end=block('end','结束',0,510)
  a.spec={model:'gpt-6-luna',effort:'low',parts:[
    {role:'user',value:'在工作台里加了搜索工具，右边没动。我不知道它到底有没有加上。'}
  ],schema:JSON.stringify({type:'object',properties:{
    关注点:{type:'string'},强度:{type:'string',enum:['low','high']}
  },required:['关注点','强度'],additionalProperties:false},null,2)}
  a.sample=JSON.stringify({正文:'用户添加了搜索工具，却无法判断何时生效。',附加信息:{关注点:'让用户看见下一次请求里新增的工具。',强度:'high'}},null,2)
  const ref=(path:string)=>({from:a.id,label:a.name,path})
  b.spec={model:'gpt-6-luna',effort:ref('附加信息.强度'),schema:'',
    parts:[{role:'user',value:ref('正文')},{role:'user',value:ref('附加信息.关注点')},{role:'user',value:'用一句话描述具体改动。'}]}
  b.sample='添加搜索后，在请求预览里直接展开新增的工具声明，并标明从哪次请求开始生效。'
  return {title:'示例 · 从反馈到改动',nodes:[start,a,b,end],edges:[[start.id,a.id],[a.id,b.id],[b.id,end.id]]}
}
