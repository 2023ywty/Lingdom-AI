export type BoxInfo={id:string,name:string,created:number,status:'running'|'stopped'|'missing'|'offline',image:string,files:number,bytes:number}
export type BoxList={boxes:BoxInfo[],engine:string,error?:string,image:string,installed:boolean}
export type BoxFile={path:string,dir:boolean,bytes:number}
export type BoxText={path:string,text:string,version:string}
export type BoxChange={path:string,kind:'added'|'changed'|'deleted',bytes:number}
export type BoxOutput={exit:number,stdout:string,stderr:string,truncated:boolean,ms:number}
export type BoxSource={actor:string,show:string,run:string,call:string}
export const guestTools=['files','view_image','write_file','apply_patch','terminal','environment','http_request'] as const
export type GuestTool=typeof guestTools[number]
export type BoxScope={directory:string,variables:Record<string,string|null>}
export type BoxEvent=Partial<BoxSource>&{at:number,do:string,operation?:string,directory?:string,path?:string,command?:string,exit?:number,error?:string,ms?:number,receipt?:string}
export type BoxOps={
  list:[{},BoxList]
  create:[{name:string},BoxInfo]
  start:[{id:string},BoxInfo]
  stop:[{id:string},BoxInfo]
  files:[{id:string,path:string},BoxFile[]]
  read:[{id:string,path:string},BoxText]
  write:[{id:string,path:string,text:string,version?:string},BoxText]
  exec:[{id:string,command:string},BoxOutput]
  tool:[{id:string,tool:GuestTool,args:Record<string,unknown>,scope?:BoxScope},Record<string,unknown>&{scope?:BoxScope}]
  changes:[{id:string},BoxChange[]]
  history:[{id:string},BoxEvent[]]
  receipt:[{id:string,receipt:string},BoxOutput&{at:number,command:string}]
}
export type BoxCommand={[K in keyof BoxOps]: {op:'sandbox',do:K}&BoxOps[K][0]}[keyof BoxOps]
