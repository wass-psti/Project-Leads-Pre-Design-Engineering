import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

// Server-only gateway. Provider tokens never enter client JavaScript or URLs.
export const accessCookie="__Host-plpde-access";
export const refreshCookie="__Host-plpde-refresh";
const cookieOptions={httpOnly:true,secure:true,sameSite:"strict" as const,path:"/"};
export function json(value:unknown,status=200){
  return NextResponse.json(value,{status,headers:{"cache-control":"no-store"}});
}
export function clearSession(response:NextResponse){
  for(const name of [accessCookie,refreshCookie])response.cookies.set(name,"",{...cookieOptions,maxAge:0});
  return response;
}
export function saveSession(response:NextResponse,session:ProviderSession){
  response.cookies.set(accessCookie,session.access_token,{...cookieOptions,maxAge:session.expires_in});
  response.cookies.set(refreshCookie,session.refresh_token,cookieOptions);
  return response;
}
function configuredOrigin(value:string|undefined,protocols:string[]){
  const url=new URL(value??"");
  if(!protocols.includes(url.protocol)||url.username||url.password||url.pathname!=="/"||url.search||url.hash)throw new Error("Invalid service configuration");
  return url.origin;
}
export function gatewayConfiguration(env=process.env){
  const origin=configuredOrigin(env.PLPDE_WEB_ORIGIN,["https:"]);
  const provider=configuredOrigin(env.PLPDE_AUTH_PROVIDER_URL,["https:"]);
  const api=configuredOrigin(env.PLPDE_INTERNAL_API_URL,["https:","http:"]);
  const key=env.PLPDE_AUTH_PUBLISHABLE_KEY??"";
  if(!/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)||env.CI==="true"||env.PLPDE_SYNTHETIC_COSTING==="true")throw new Error("Hosted session configuration unavailable");
  return {origin,provider,api,key};
}
export function sameOrigin(request:NextRequest,origin:string){return request.headers.get("origin")===origin;}
type Configuration=ReturnType<typeof gatewayConfiguration>;
export type ProviderSession={access_token:string;refresh_token:string;expires_in:number};
export function parseSession(value:unknown):ProviderSession|null{
  if(!value||typeof value!=="object")return null;
  const session=value as Partial<ProviderSession>;
  if(typeof session.access_token!=="string"||session.access_token.length>3800||
     !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(session.access_token)||
     typeof session.refresh_token!=="string"||!session.refresh_token||session.refresh_token.length>3800||
     typeof session.expires_in!=="number"||!Number.isInteger(session.expires_in)||session.expires_in<1||session.expires_in>86400)return null;
  return {access_token:session.access_token,refresh_token:session.refresh_token,expires_in:session.expires_in};
}
export async function providerToken(config:Configuration,grant:"password"|"refresh_token",body:Record<string,string>){
  return fetch(config.provider+"/auth/v1/token?grant_type="+grant,{method:"POST",headers:{apikey:config.key,"content-type":"application/json"},body:JSON.stringify(body),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(10000)});
}
export async function identity(config:Configuration,token:string){
  return fetch(config.api+"/api/v1/identity/session",{headers:{authorization:"Bearer "+token},cache:"no-store",redirect:"error",signal:AbortSignal.timeout(12000)});
}
export async function revokeSession(config:Configuration,token:string){
  return fetch(config.provider+"/auth/v1/logout?scope=local",{method:"POST",headers:{apikey:config.key,authorization:"Bearer "+token},cache:"no-store",redirect:"error",signal:AbortSignal.timeout(10000)});
}
