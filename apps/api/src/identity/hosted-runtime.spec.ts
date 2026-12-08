import { describe,expect,it,vi } from "vitest";
import type { ExecutionContext,CallHandler } from "@nestjs/common";
import { lastValueFrom,of } from "rxjs";
import type { DatabaseService } from "../database/database.module.js";
import { HostedIdentityGuard,HostedIdentityInterceptor } from "./hosted-runtime.js";
import { currentHostedActor,disposableIdentityMode } from "./request-identity.js";
import type { HostedActor } from "./provider-identity.js";

const id="22222222-2222-4222-8222-222222222222",subject="11111111-1111-4111-8111-111111111111",sessionId="33333333-3333-4333-8333-333333333333";
const origin="https://identity.example.test";
const token="Bearer header."+Buffer.from(JSON.stringify({iss:origin+"/auth/v1",aud:"authenticated",role:"authenticated",sub:subject,session_id:sessionId,exp:Math.floor(Date.now()/1000)+120})).toString("base64url")+".signature";
function context(controller:string,handler:string,headers:Record<string,string>,params:Record<string,string>={}){
  const req={headers,params};
  const ctx={getClass:()=>({name:controller}),getHandler:()=>({name:handler}),switchToHttp:()=>({getRequest:()=>req})} as unknown as ExecutionContext;
  return {ctx,req};
}
async function hosted<T>(fn:()=>Promise<T>){
  const previous=process.env;
  process.env={...previous,CI:"false",PLPDE_SYNTHETIC_COSTING:"false",PLPDE_AUTH_PROVIDER_URL:origin,PLPDE_AUTH_PUBLISHABLE_KEY:"sb_publishable_fixture",PLPDE_AUTH_SUBJECT_MAP:JSON.stringify([{subject,userId:id}])};
  const request=vi.spyOn(globalThis,"fetch").mockImplementation(async()=>new Response(JSON.stringify({id:subject,is_anonymous:false})));
  try{return await fn();}finally{request.mockRestore();process.env=previous;}
}
function guard(role:string){
  return new HostedIdentityGuard({prisma:{user:{findFirst:vi.fn().mockResolvedValue({id,role:{key:role}})}}} as unknown as DatabaseService);
}
describe("Hosted request boundary",()=>{
  it("limits the disposable bypass to the existing CI database",()=>{
    const env={CI:"true",PLPDE_SYNTHETIC_COSTING:"true",DATABASE_URL:"postgresql://localhost/plpde"};
    expect(disposableIdentityMode(env)).toBe(true);
    expect(disposableIdentityMode({...env,DATABASE_URL:"postgresql://database.example/plpde"})).toBe(false);
    expect(disposableIdentityMode({...env,CI:"false"})).toBe(false);
  });
  it("rejects a selected actor without a verified token",()=>hosted(async()=>{
    const {ctx,req}=context("HandoverController","complete",{"x-actor-id":id});
    await expect(guard("admin").canActivate(ctx)).rejects.toMatchObject({status:401});
    expect(req.headers["x-actor-id"]).toBeUndefined();
  }));
  it("replaces actor impersonation and isolates trusted context to execution",()=>hosted(async()=>{
    const {ctx,req}=context("HandoverController","complete",{authorization:token,"x-actor-id":subject});
    expect(await guard("admin").canActivate(ctx)).toBe(true);
    expect(req.headers["x-actor-id"]).toBe(id);
    const next:CallHandler={handle:()=>of(currentHostedActor())};
    expect(await lastValueFrom(new HostedIdentityInterceptor().intercept(ctx,next))).toMatchObject({id,role:"admin"} satisfies Partial<HostedActor>);
    expect(currentHostedActor()).toBeUndefined();
  }));
  it("denies ordinary writes and unclassified operations",()=>hosted(async()=>{
    for(const [controller,method] of [["UsersController","update"],["HandoverController","complete"],["UnknownController","get"]] as const){
      await expect(guard("viewer").canActivate(context(controller,method,{authorization:token}).ctx)).rejects.toMatchObject({status:403});
    }
    expect(await guard("viewer").canActivate(context("HandoverController","procurementDocument",{authorization:token}).ctx)).toBe(true);
  }));
  it("enforces saved-view ownership for every role",()=>hosted(async()=>{
    for(const role of ["admin","sales_estimator","engineer","viewer"]){
      expect(await guard(role).canActivate(context("UsersController","saveView",{authorization:token},{id}).ctx)).toBe(true);
      await expect(guard(role).canActivate(context("UsersController","listSavedViews",{authorization:token},{id:subject}).ctx)).rejects.toMatchObject({status:403});
    }
  }));
  it("permits only existing commercial roles and leaves mail delivery deferred",()=>hosted(async()=>{
    expect(await guard("sales_estimator").canActivate(context("HandoverController","complete",{authorization:token}).ctx)).toBe(true);
    expect(await guard("sales_estimator").canActivate(context("QuoteController","returnDraft",{authorization:token}).ctx)).toBe(true);
    await expect(guard("sales_estimator").canActivate(context("QuoteController","approve",{authorization:token}).ctx)).rejects.toMatchObject({status:403});
    await expect(guard("sales_estimator").canActivate(context("HandoverController","reopen",{authorization:token}).ctx)).rejects.toMatchObject({status:403});
    await expect(guard("admin").canActivate(context("QuoteController","send",{authorization:token}).ctx)).rejects.toMatchObject({status:403});
  }));
  it("retains ordinary lead documents without exposing supplier documents or catalog mutation",()=>hosted(async()=>{
    for(const role of ["engineer","viewer"]){
      expect(await guard(role).canActivate(context("DocumentLibraryController","list",{authorization:token},{type:"lead"}).ctx)).toBe(true);
      for(const handler of ["list","download","preview"]){
        await expect(guard(role).canActivate(context("DocumentLibraryController",handler,{authorization:token},{type:"supplier"}).ctx)).rejects.toMatchObject({status:403});
      }
    }
    await expect(guard("engineer").canActivate(context("DocumentLibraryController","upload",{authorization:token},{type:"product"}).ctx)).rejects.toMatchObject({status:403});
    expect(await guard("engineer").canActivate(context("DocumentLibraryController","upload",{authorization:token},{type:"post"}).ctx)).toBe(true);
    expect(await guard("sales_estimator").canActivate(context("DocumentLibraryController","list",{authorization:token},{type:"supplier"}).ctx)).toBe(true);
  }));
});
