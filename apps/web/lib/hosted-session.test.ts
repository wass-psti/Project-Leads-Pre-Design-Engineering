import { test } from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { GET,POST } from "../app/api/session/route";
import { GET as proxyGet,POST as proxyPost } from "../app/api/v1/[...path]/route";
import { accessCookie,refreshCookie } from "./hosted-session-server";

const origin="https://web.example.test",api="http://api.internal",provider="https://auth.example.test";
const pair={access_token:"header.claims.signature",refresh_token:"fixture-refresh",expires_in:3600};
const actor={id:"fixture-user",role:"engineer"};
const original=process.env;
const configuration={...original,CI:"false",PLPDE_SYNTHETIC_COSTING:"false",PLPDE_WEB_ORIGIN:origin,PLPDE_INTERNAL_API_URL:api,PLPDE_AUTH_PROVIDER_URL:provider,PLPDE_AUTH_PUBLISHABLE_KEY:"sb_publishable_fixture"};
function request(method:string,body?:unknown,cookies="",requestOrigin=origin,path="/api/session"){
  return new NextRequest(origin+path,{method,headers:{origin:requestOrigin,cookie:cookies,...(body?{"content-type":"application/json"}:{})},...(body?{body:JSON.stringify(body)}:{})});
}
async function fixture<T>(handler:typeof fetch,fn:()=>Promise<T>){
  const previous=globalThis.fetch;process.env=configuration;globalThis.fetch=handler;
  try{return await fn();}finally{process.env=original;globalThis.fetch=previous;}
}
test("login verifies mapped identity before returning only actor and secure cookies",async()=>{
  const calls:string[]=[];
  await fixture(async(input,init)=>{
    calls.push(String(input));
    if(String(input).startsWith(provider)){assert.equal(init?.method,"POST");assert.equal(new Headers(init?.headers).get("apikey"),"sb_publishable_fixture");return Response.json(pair);}
    assert.equal(new Headers(init?.headers).get("authorization"),"Bearer "+pair.access_token);return Response.json(actor);
  },async()=>{
    const response=await POST(request("POST",{action:"login",email:"fixture@example.test",password:"fixture-password"}));
    assert.equal(response.status,200);assert.deepEqual(await response.json(),{authenticated:true,actor});
    for(const name of [accessCookie,refreshCookie]){const cookie=response.cookies.get(name);assert.equal(cookie?.httpOnly,true);assert.equal(cookie?.secure,true);assert.equal(cookie?.sameSite,"strict");assert.equal(cookie?.path,"/");}
    assert.deepEqual(calls,[provider+"/auth/v1/token?grant_type=password",api+"/api/v1/identity/session"]);
  });
});
test("restores existing session without returning token and rotates expired session",async()=>{
  await fixture(async(input,init)=>{
    if(String(input).startsWith(provider)){assert.equal(JSON.parse(String(init?.body)).refresh_token,pair.refresh_token);return Response.json({...pair,refresh_token:"rotated"});}
    return Response.json(actor);
  },async()=>{
    const restored=await GET(request("GET",undefined,accessCookie+"="+pair.access_token));
    assert.deepEqual(await restored.json(),{authenticated:true,actor});
    const rotated=await POST(request("POST",{action:"refresh"},refreshCookie+"="+pair.refresh_token));
    assert.equal(rotated.cookies.get(refreshCookie)?.value,"rotated");
    assert.deepEqual(await rotated.json(),{authenticated:true,actor});
  });
});
test("local sign-out revokes local provider session and clears both cookies",async()=>{
  await fixture(async(input)=>{assert.equal(String(input),provider+"/auth/v1/logout?scope=local");return new Response(null,{status:204});},async()=>{
    const response=await POST(request("POST",{action:"logout"},accessCookie+"="+pair.access_token));
    assert.deepEqual(await response.json(),{authenticated:false,providerRevoked:true});
    assert.equal(response.cookies.get(accessCookie)?.maxAge,0);assert.equal(response.cookies.get(refreshCookie)?.maxAge,0);
  });
});
test("rejects cross-origin mutations and does not contact provider",async()=>{
  await fixture(async()=>{throw new Error("unexpected fetch");},async()=>{
    assert.equal((await POST(request("POST",{action:"login"},"","https://other.example.test"))).status,403);
    assert.equal((await proxyPost(request("POST",{},accessCookie+"="+pair.access_token,"https://other.example.test"),{params:Promise.resolve({path:["leads"]})})).status,403);
  });
});
test("gateway derives bearer only from cookie, never forwards client actor or authorization",async()=>{
  await fixture(async(input,init)=>{
    assert.equal(String(input),api+"/api/v1/leads?search=test");
    const headers=new Headers(init?.headers);assert.equal(headers.get("authorization"),"Bearer "+pair.access_token);assert.equal(headers.get("x-actor-id"),null);assert.equal(headers.get("cookie"),null);
    return Response.json({items:[]});
  },async()=>{
    const req=new NextRequest(origin+"/api/v1/leads?search=test",{headers:{cookie:accessCookie+"="+pair.access_token,authorization:"Bearer forged","x-actor-id":"forged"}});
    const result=await proxyGet(req,{params:Promise.resolve({path:["leads"]})});assert.equal(result.status,200);assert.deepEqual(await result.json(),{items:[]});
  });
});
test("unmapped provider identity is rejected and cookies cleared",async()=>{
  await fixture(async(input)=>{
    if(String(input).includes("/token?"))return Response.json(pair);
    if(String(input).includes("/logout?"))return new Response(null,{status:204});
    return Response.json({}, {status:403});
  },async()=>{
    const response=await POST(request("POST",{action:"login",email:"fixture@example.test",password:"fixture-password"}));
    assert.equal(response.status,403);assert.equal(response.cookies.get(accessCookie)?.maxAge,0);
  });
});
