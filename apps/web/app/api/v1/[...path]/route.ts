import type { NextRequest } from "next/server";
import { accessCookie,gatewayConfiguration,json,sameOrigin } from "@/lib/hosted-session-server";
export const dynamic="force-dynamic";
const maximumBody=10*1024*1024;
async function proxy(request:NextRequest,context:{params:Promise<{path:string[]}>}){
  try{
    const config=gatewayConfiguration();
    const read=request.method==="GET"||request.method==="HEAD";
    if(!read&&!sameOrigin(request,config.origin))return json({message:"Invalid request origin."},403);
    const token=request.cookies.get(accessCookie)?.value;
    if(!token)return json({message:"Sign in again."},401);
    const {path}=await context.params;
    if(!path.length||path.some(segment=>!segment||segment==="."||segment===".."||! /^[A-Za-z0-9_.-]+$/.test(segment)))return json({message:"Invalid API path."},400);
    const headers=new Headers({authorization:"Bearer "+token});
    const contentType=request.headers.get("content-type");
    if(contentType)headers.set("content-type",contentType);
    // Bound buffering even when the client uses chunked transfer.
    let body:ArrayBuffer|undefined;
    if(!read&&request.body){
      const reader=request.body.getReader(),chunks:Uint8Array[]=[];
      let length=0;
      try{
        for(;;){
          const {done,value}=await reader.read();
          if(done)break;
          length+=value.length;
          if(length>maximumBody)return json({message:"Request exceeds upload limit."},413);
          chunks.push(value);
        }
      }finally{await reader.cancel().catch(()=>{});}
      const bytes=new Uint8Array(length);let offset=0;
      for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
      body=bytes.buffer;
    }
    const result=await fetch(config.api+"/api/v1/"+path.map(encodeURIComponent).join("/")+request.nextUrl.search,{
      method:request.method,headers,...(body?{body}:{}),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(90000)
    });
    const output=new Headers({"cache-control":"no-store"});
    for(const name of ["content-type","content-disposition"]){const value=result.headers.get(name);if(value)output.set(name,value);}
    return new Response(result.status===204||request.method==="HEAD"?null:result.body,{status:result.status,headers:output});
  }catch{return json({message:"Application API unavailable."},503);}
}
export {proxy as GET,proxy as POST,proxy as PATCH,proxy as PUT,proxy as DELETE,proxy as HEAD};
