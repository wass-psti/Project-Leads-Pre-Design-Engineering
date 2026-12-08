import { describe, expect, it, vi } from "vitest";
import type { Prisma } from "@plpde/database";
import { authenticateHostedRequest, identityConfiguration, resolveHostedActor, verifyProviderIdentity } from "./provider-identity.js";

const subject = "11111111-1111-4111-8111-111111111111";
const userId = "22222222-2222-4222-8222-222222222222";
const sessionId = "33333333-3333-4333-8333-333333333333";
const origin = "https://identity.example.test";
const env = {PLPDE_AUTH_PROVIDER_URL:origin,PLPDE_AUTH_PUBLISHABLE_KEY:"sb_publishable_fixture",PLPDE_AUTH_SUBJECT_MAP:JSON.stringify([{subject,userId}])};
const config = identityConfiguration(env);
function bearer(changes:Record<string,unknown> = {}) {
  const claims = {iss:origin+"/auth/v1",aud:"authenticated",role:"authenticated",sub:subject,session_id:sessionId,exp:Math.floor(Date.now()/1000)+120,is_anonymous:false,...changes};
  return "Bearer header."+Buffer.from(JSON.stringify(claims)).toString("base64url")+".signature";
}
const provider = (body:unknown = {id:subject,is_anonymous:false},status=200) => vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify(body),{status}));
function database(key:string|null) {
  const findFirst=vi.fn().mockResolvedValue(key?{id:userId,role:{key}}:null);
  return {tx:{user:{findFirst}} as unknown as Pick<Prisma.TransactionClient,"user">,findFirst};
}
describe("Hosted identity — verified provider and explicit local enrollment",()=>{
  it("rejects synthetic CI, insecure origins and privileged API keys",()=>{
    for(const patch of [{CI:"true"},{PLPDE_SYNTHETIC_COSTING:"true"},{PLPDE_AUTH_PROVIDER_URL:"http://identity.example.test"},{PLPDE_AUTH_PROVIDER_URL:origin+"/evil"},{PLPDE_AUTH_PUBLISHABLE_KEY:"sb_secret_fixture"}]){
      expect(()=>identityConfiguration({...env,...patch})).toThrow("unavailable");
    }
  });
  it("rejects ambiguous and malformed identity associations",()=>{
    for(const map of ["{}", "[]",JSON.stringify([{subject,userId},{subject:sessionId,userId}]),JSON.stringify([{subject,userId},{subject,userId:sessionId}]),JSON.stringify([{subject:"email@example.test",userId}])]){
      expect(()=>identityConfiguration({...env,PLPDE_AUTH_SUBJECT_MAP:map})).toThrow("unavailable");
    }
  });
  it("requires the provider to validate the exact bearer token and disallows redirects",async()=>{
    const request=provider(),token=bearer();
    expect(await verifyProviderIdentity(config,token,request)).toEqual({issuer:origin+"/auth/v1",subject,sessionId});
    expect(request).toHaveBeenCalledWith(origin+"/auth/v1/user",expect.objectContaining({headers:{apikey:env.PLPDE_AUTH_PUBLISHABLE_KEY,authorization:token},redirect:"error",cache:"no-store"}));
  });
  it("rejects missing, expired, wrong-issuer, wrong-audience, anonymous and non-user credentials without provider calls",async()=>{
    const request=provider();
    for(const token of [undefined,"Bearer invalid",bearer({exp:0}),bearer({iss:"https://other.example.test/auth/v1"}),bearer({aud:"service_role"}),bearer({role:"service_role"}),bearer({session_id:null}),bearer({is_anonymous:true}),bearer({nbf:9999999999})]){
      await expect(verifyProviderIdentity(config,token,request)).rejects.toMatchObject({status:401});
    }
    expect(request).not.toHaveBeenCalled();
  });
  it("rejects provider-denied, anonymous, mismatched, deleted and banned users",async()=>{
    for(const request of [provider({},401),provider({id:userId,is_anonymous:false}),provider({id:subject,is_anonymous:true}),provider({id:subject,is_anonymous:false,deleted_at:"2026-01-01"}),provider({id:subject,is_anonymous:false,banned_until:"2099-01-01"})]){
      await expect(verifyProviderIdentity(config,bearer(),request)).rejects.toMatchObject({status:401});
    }
  });
  it("fails closed when the provider is unavailable",async()=>{
    await expect(verifyProviderIdentity(config,bearer(),provider({},503))).rejects.toMatchObject({status:503});
    await expect(verifyProviderIdentity(config,bearer(),vi.fn<typeof fetch>().mockRejectedValue(new Error("network")))).rejects.toMatchObject({status:503});
  });
  it("maps all four roles from the current local record, not provider metadata",async()=>{
    for(const role of ["admin","sales_estimator","engineer","viewer"]){
      const {tx,findFirst}=database(role);
      const request=provider({id:subject,is_anonymous:false,user_metadata:{role:"admin"},app_metadata:{role:"admin"}});
      expect(await authenticateHostedRequest(tx,env,bearer(),request)).toMatchObject({id:userId,role});
      expect(findFirst).toHaveBeenCalledWith(expect.objectContaining({where:{id:userId,status:"ACTIVE",archivedAt:null,role:{isActive:true,archivedAt:null}}}));
    }
  });
  it("rejects unenrolled, inactive, unknown-role and different-issuer identities",async()=>{
    const identity={issuer:origin+"/auth/v1",subject,sessionId};
    for(const role of [null,"superadmin"]){
      await expect(resolveHostedActor(database(role).tx,config,identity)).rejects.toMatchObject({status:403});
    }
    const {tx,findFirst}=database("admin");
    await expect(resolveHostedActor(tx,config,{...identity,subject:sessionId})).rejects.toMatchObject({status:403});
    await expect(resolveHostedActor(tx,config,{...identity,issuer:"https://other.example.test/auth/v1"})).rejects.toMatchObject({status:401});
    expect(findFirst).not.toHaveBeenCalled();
  });
});
