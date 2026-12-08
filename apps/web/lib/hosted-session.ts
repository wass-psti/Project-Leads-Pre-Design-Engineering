// Browser coordination only. Tokens stay in HTTP-only cookies.
export const hostedSessionMode=(process.env.NEXT_PUBLIC_API_URL??"http://localhost:4000/api/v1").replace(/\/$/,"")==="/api/v1";
export type SessionActor={id:string;role:"admin"|"sales_estimator"|"engineer"|"viewer"};
export type SessionResult={authenticated:boolean;actor?:SessionActor;message?:string;providerRevoked?:boolean};
let pending:Promise<SessionResult>|undefined;
async function sessionRequest(action?:string,fields:Record<string,string>={}):Promise<SessionResult>{
  const response=await fetch("/api/session",action?{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action,...fields}),cache:"no-store"}:{cache:"no-store"});
  const result=await response.json().catch(()=>({authenticated:false}));
  if(response.status>=500)throw new Error(result.message??"Identity service unavailable.");
  return result as SessionResult;
}
async function coordinated<T>(fn:()=>Promise<T>){
  return typeof navigator!=="undefined"&&navigator.locks?navigator.locks.request("plpde-hosted-session",fn):fn();
}
export function restoreSession():Promise<SessionResult>{
  if(pending)return pending;
  pending=coordinated(async()=>{
    const current=await sessionRequest();
    return current.authenticated?current:sessionRequest("refresh");
  }).finally(()=>{pending=undefined;});
  return pending;
}
export function signIn(email:string,password:string){return coordinated(()=>sessionRequest("login",{email,password}));}
export function signOut(){return coordinated(()=>sessionRequest("logout"));}
export function rememberActor(actor:SessionActor|null){
  if(actor)window.localStorage.setItem("plpde.operatorId",actor.id);
  else window.localStorage.removeItem("plpde.operatorId");
}
