import type { NextRequest } from "next/server";
import { accessCookie,clearSession,gatewayConfiguration,identity,json,parseSession,providerToken,refreshCookie,revokeSession,sameOrigin,saveSession } from "@/lib/hosted-session-server";
export const dynamic="force-dynamic";

export async function GET(request:NextRequest){
  try{
    const config=gatewayConfiguration();
    const access=request.cookies.get(accessCookie)?.value;
    if(!access)return json({authenticated:false},401);
    const result=await identity(config,access);
    if(!result.ok)return json({authenticated:false},result.status);
    return json({authenticated:true,actor:await result.json()});
  }catch{return json({message:"Identity service unavailable."},503);}
}
export async function POST(request:NextRequest){
  try{
    const config=gatewayConfiguration();
    if(!sameOrigin(request,config.origin))return json({message:"Invalid request origin."},403);
    const body=await request.json().catch(()=>null);
    if(!body||typeof body!=="object")return json({message:"Invalid session request."},400);
    if(body.action==="logout"){
      const access=request.cookies.get(accessCookie)?.value;
      const refresh=request.cookies.get(refreshCookie)?.value;
      let revoked=false;
      try{
        if(access)revoked=(await revokeSession(config,access)).ok;
        if(!revoked&&refresh){
          const response=await providerToken(config,"refresh_token",{refresh_token:refresh});
          const session=response.ok?parseSession(await response.json()):null;
          if(session)revoked=(await revokeSession(config,session.access_token)).ok;
        }
      }catch{/* Local logout still clears cookies. */}
      return clearSession(json({authenticated:false,providerRevoked:revoked}));
    }
    if(body.action!=="login"&&body.action!=="refresh")return json({message:"Invalid session action."},400);
    const refresh=request.cookies.get(refreshCookie)?.value;
    if(body.action==="refresh"&&!refresh)return json({authenticated:false},401);
    if(body.action==="login"&&(typeof body.email!=="string"||typeof body.password!=="string"||body.email.length>320||body.password.length>4096||!body.email.trim()||!body.password))return json({message:"Enter email and password."},400);
    const response=body.action==="login"
      ?await providerToken(config,"password",{email:body.email.trim(),password:body.password})
      :await providerToken(config,"refresh_token",{refresh_token:refresh!});
    if(!response.ok){
      const denied=[400,401,403].includes(response.status);
      const failure=json({message:denied?"Sign in again.":"Identity service unavailable."},denied?401:503);
      return denied&&body.action==="refresh"?clearSession(failure):failure;
    }
    const session=parseSession(await response.json());
    if(!session)return json({message:"Invalid identity response."},503);
    const verified=await identity(config,session.access_token).catch(()=>null);
    if(!verified)return saveSession(json({message:"Application identity service unavailable."},503),session);
    if(!verified.ok){
      if(verified.status===401||verified.status===403){
        await revokeSession(config,session.access_token).catch(()=>{});
        return clearSession(json({message:"This identity is not enrolled or is unavailable."},verified.status));
      }
      // Preserve the rotated pair on transient API failure so refresh rotation
      // does not permanently strand a valid provider session.
      return saveSession(json({message:"Application identity service unavailable."},503),session);
    }
    return saveSession(json({authenticated:true,actor:await verified.json()}),session);
  }catch{return json({message:"Identity service unavailable."},503);}
}
