export type Ref={from:string,path:string,label:string}
export type Field=string|Ref
export type Part={role:'system'|'developer'|'user'|'assistant'|'raw',value:Field}
export type Spec={model:Field,effort:Field,parts:Part[],schema:string,pausedSchema?:string}
export type Block={id:string,name:string,kind:string,x:number,y:number,spec:Spec,sample:string,link?:string,pausedInfo?:unknown}
export type Graph={title?:string,nodes:Block[],edges:[string,string][]}
export type RecordItem={id:string,model:string,effort:string,sample:string}
export type Template={id:string,name:string,spec:Spec}
export type Desk={graphs:Graph[],library:Template[],current:number}

export const kinds={start:'起点',think:'思考',check:'判断',act:'操作',process:'加工',store:'存取',parallel:'并行',merge:'汇合',wait:'等待',sub:'子流程',end:'终点'}
export function block(kind:string,name:string,x:number,y:number):Block {
  return {id:crypto.randomUUID(),name,kind,x,y,spec:{model:'',effort:'',parts:[],schema:''},sample:''}
}
