// Disposable CI contract fixture, not a genuine provider or operational session.
import { vi } from "vitest";
import { disposableIdentityMode } from "./request-identity.js";

export async function withHostedFixture<T>(users:Record<string,string>,fn:(headers:(role:string)=>Record<string,string>)=>Promise<T>){
  if(!disposableIdentityMode())throw new Error("Hosted HTTP fixture requires the disposable CI database.");
  const previous=process.env,origin="https://hosted-fixture.example.test",realFetch=globalThis.fetch;
  const associations=Object.entries(users).map(([role,userId])=>({role,userId,subject:crypto.randomUUID(),sessionId:crypto.randomUUID()}));
  const tokens=new Map(associations.map(row=>[row.role,"Bearer header."+Buffer.from(JSON.stringify({iss:origin+"/auth/v1",aud:"authenticated",role:"authenticated",sub:row.subject,session_id:row.sessionId,exp:Math.floor(Date.now()/1000)+600,is_anonymous:false})).toString("base64url")+".signature"]));
  process.env={...previous,CI:"false",PLPDE_SYNTHETIC_COSTING:"false",PLPDE_AUTH_PROVIDER_URL:origin,PLPDE_AUTH_PUBLISHABLE_KEY:"sb_publishable_fixture",PLPDE_AUTH_SUBJECT_MAP:JSON.stringify(associations.map(({subject,userId})=>({subject,userId})))};
  const mock=vi.spyOn(globalThis,"fetch").mockImplementation(async(input,init)=>{
    if(String(input)!==origin+"/auth/v1/user")return realFetch(input,init);
    const authorization=new Headers(init?.headers).get("authorization");
    const row=associations.find(item=>tokens.get(item.role)===authorization);
    return row?new Response(JSON.stringify({id:row.subject,is_anonymous:false,user_metadata:{role:"admin"}})):new Response("{}",{status:401});
  });
  try{return await fn(role=>{
    const token=tokens.get(role);
    if(!token)throw new Error("Unknown fixture role.");
    return {authorization:token,"x-actor-id":users.admin??""};
  });}finally{mock.mockRestore();process.env=previous;}
}
