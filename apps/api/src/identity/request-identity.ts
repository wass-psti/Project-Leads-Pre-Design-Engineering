import { AsyncLocalStorage } from "node:async_hooks";
import type { HostedActor } from "./provider-identity.js";

const context = new AsyncLocalStorage<HostedActor>();
export const currentHostedActor = () => context.getStore();
export const withHostedActor = <T>(actor:HostedActor, fn:()=>T):T => context.run(actor,fn);

// Retain only the pre-existing, explicitly disposable CI exception.
export function disposableIdentityMode(env:NodeJS.ProcessEnv=process.env){
  if(env.CI!=="true"||env.PLPDE_SYNTHETIC_COSTING!=="true"||!env.DATABASE_URL)return false;
  try{const url=new URL(env.DATABASE_URL);return ["localhost","127.0.0.1"].includes(url.hostname)&&url.pathname==="/plpde";}catch{return false;}
}
