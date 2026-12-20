import type {Model} from '../store.ts'
import type {Counts} from './usage.ts'
export type Script={title:string,scene:string,system:string,seconds:number,phases?:{from:number,seconds:number}[],model:Model,retries:number,skipIdle:boolean,endTick?:number}
export type Seat={name:string,version?:string,fields?:Record<string,string>,entry?:string,model?:Model}
export type Production=Script&{id:string}
export type Phase='ready'|'opening'|'running'|'paused'|'ended'
export type Cast=Seat&{id:string,address:string}
export type Summary={id:string,title:string,created:number,phase:Phase,tick:number}
export type BranchAction={id:string,thought:string,kind:string,tick:number,order:number}
export type BranchSummary=Summary&{office:boolean,cast:Pick<Cast,'id'|'name'|'address'>[]}
export type Positions=(number|string)[]
export type Event={at:number,tick:number,kind:string,text:string,actor?:string,run?:string,public:boolean,positions?:Positions}
export type RetryRequest={actor:string,run:string,round:number}
type Action=Partial<Counts>&{actor:string,id:string,kind:string,thought:string,tick:number,status:string,model:string,effort:string,retryOf?:string,retryRound?:number,final?:string,error?:string,pending?:{question:string,token:string}}
export type Performance=Summary&{office?:{seats:number[],positions:Positions},retryRequired?:boolean,retryRequests?:RetryRequest[],retryBlocked?:string,script:Production,cast:Cast[],events:Event[],next?:number,reason?:string,skipIdle:boolean,queued:number,runs:Action[]}
export type TheaterView={models:Model[],people:{name:string,versions:{id:string,at:number,action?:string,thought?:string}[]}[],scripts:Production[],shows:Summary[],show?:Performance}
export type TheaterCommand={op:'theater'}&(
  |{do:'office'}
  |{do:'save',script:Script}
  |{do:'prepare',script:string,seats:Seat[]}
  |{do:'open'|'pause'|'resume'|'end'|'step',id:string,retryInterrupted?:boolean,retryRequests?:RetryRequest[]}
  |{do:'tool',id:string,actor:string,args:Record<string,unknown>}
  |{do:'answer',id:string,run:string,token:string,text:string|null}
  |{do:'idle',id:string,skip:boolean}
)
