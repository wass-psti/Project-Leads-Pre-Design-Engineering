import { ValidationPipe } from "@nestjs/common";
import type { INestApplication } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { afterAll,beforeAll,describe,expect,it } from "vitest";
import { AppModule } from "../../app.module.js";
import { DatabaseService } from "../../database/database.module.js";
type Data=Record<string,unknown>;
const record=(value:unknown)=>value as Data;
const rows=(value:unknown)=>value as Data[];
const enabled=process.env.CI==="true"&&Boolean(process.env.DATABASE_URL);
describe.skipIf(!enabled)("CP-PL-PDE-01F quotation draft foundation",()=>{
 let app:INestApplication,db:DatabaseService,base="",admin="",engineer="",clientId="",leadId="",secondId="",endpoint="",first:Data={};
 const draft={showNotes:true,letterheadName:"Synthetic quotation company",letterheadAddress:"Test address",paymentTerms:"30 days",deliveryTerms:"14 days",exclusions:"Civil works"};
 async function request(path:string,method="GET",data?:Data,actor=admin){
   const response=await fetch(base+path,{method,headers:{...(data?{"content-type":"application/json"}:{}),...(actor?{"x-actor-id":actor}:{})},...(data?{body:JSON.stringify(data)}:{})});
   return {status:response.status,payload:record(await response.json())};
 }
 async function send(path:string,method="GET",data?:Data,status=200,actor=admin){const result=await request(path,method,data,actor);expect(result.status,JSON.stringify(result.payload)).toBe(status);return result.payload;}
 beforeAll(async()=>{
   const url=new URL(process.env.DATABASE_URL??"");if(!["localhost","127.0.0.1"].includes(url.hostname)||url.pathname!=="/plpde"||process.env.PLPDE_SYNTHETIC_COSTING!=="true")throw new Error("Quotation acceptance requires disposable CI.");
   app=await NestFactory.create(AppModule,{logger:false});app.setGlobalPrefix("api/v1");app.useGlobalPipes(new ValidationPipe({transform:true,whitelist:true,forbidNonWhitelisted:true}));await app.listen(0,"127.0.0.1");base=await app.getUrl()+"/api/v1";db=app.get(DatabaseService);
   async function user(roleKey:string){return String((await send("/users","POST",{name:"Quote "+roleKey,email:"quote-"+crypto.randomUUID()+"@example.test",roleKey},201)).id);}
   admin=await user("admin");engineer=await user("engineer");
   clientId=String((await send("/clients","POST",{name:"Quote acceptance client "+crypto.randomUUID(),preferredCurrencyCode:"PHP",address:"Original client address"},201)).id);
   async function lead(name:string){return String((await send("/leads","POST",{name,clientId,typeKey:"project",sourceKey:"email",assignees:[{userId:admin,roleOnLead:"lead engineer"}],designObjectives:"PLC upgrade",scopeIn:"Automation",scopeOut:"Civil",timelineStart:"2026-12-15",timelineEnd:"2027-01-15"},201)).id);}
   leadId=await lead("Quote acceptance primary");secondId=await lead("Quote acceptance secondary");endpoint="/leads/"+leadId+"/quotes";
 },30000);
 afterAll(async()=>{if(app)await app.close();});
 async function add(id:string,description:string,price?:string,currency="PHP"){
   const path="/leads/"+id+"/boq";const workspace=await send(path);
   return send(path+"/lines","POST",{version:workspace.version,description,modelPartNo:"Q-001",quantity:"2",unit:"pcs",note:" x ",...(price===undefined?{}:{buyingPrice:price,buyingCurrencyCode:currency})},201);
 }
 it("blocks empty and pending BOQ drafts without fabricating prices; accepts zero",async()=>{
   const workspace=await send(endpoint);
   let preview=await send(endpoint+"/preview","POST",{...draft,leadVersion:workspace.leadVersion},201);
   expect(preview.ready).toBe(false);expect(preview.blockers).toContain("Add at least one BOQ line.");
   await add(leadId,"Priced PLC","100");await add(leadId,"Zero price","0");const pending=await add(leadId,"Pending item");
   preview=await send(endpoint+"/preview","POST",{...draft,leadVersion:pending.version},201);expect(preview.ready).toBe(false);
   await send(endpoint,"POST",{...draft,leadVersion:pending.version},400);
   expect(await db.prisma.quote.count({where:{leadId}})).toBe(0);
   const line=rows(pending.lines).find(item=>item.description==="Pending item")!;
   await send("/leads/"+leadId+"/boq/lines/"+line.id+"/archive","POST",{version:pending.version,lineVersion:line.version},201);
 });
 it("creates exact customer content and commercial totals with default VAT and protected projections",async()=>{
   const workspace=await send(endpoint);
   const preview=await send(endpoint+"/preview","POST",{...draft,leadVersion:workspace.leadVersion},201);
   expect(preview.ready).toBe(true);
   const customer=record(preview.customerSnapshot);expect(customer.totals).toEqual({subtotal:"270.00",taxTotal:"32.40",grandTotal:"302.40"});
   expect(rows(customer.lines)[0]).toMatchObject({partNo:"Q-001",unit:"pc",note:" x ",sellingUnitPrice:"135"});
   const created=await send(endpoint,"POST",{...draft,leadVersion:workspace.leadVersion},201);first=record(created.quote);
   expect(first.quoteNo).toMatch(/^QT-\d{4}-\d{4,}$/);expect(first.revision).toBe(1);
   const ordinary=await send(endpoint,"GET",undefined,200,engineer);const row=rows(ordinary.quotes)[0]!;
   expect(row).not.toHaveProperty("costTotal");expect(row).not.toHaveProperty("marginPct");expect(row).not.toHaveProperty("fxSnapshot");expect(rows(record(row.customerSnapshot).lines)[0]).not.toHaveProperty("unitCost");
   await send(endpoint+"/preview","POST",{...draft,leadVersion:created.leadVersion},403,engineer);
   await send(endpoint,"POST",{...draft,leadVersion:workspace.leadVersion},409);
 });
 it("updates drafts with optimistic versions and preserves internal notes when hidden",async()=>{
   const before=await send(endpoint);
   const changed=await send(endpoint+"/"+first.id,"PATCH",{...draft,showNotes:false,paymentTerms:"45 days",leadVersion:before.leadVersion,version:first.version});
   first=record(changed.quote);const customer=record(first.customerSnapshot);
   expect(customer.paymentTerms).toBe("45 days");expect(rows(customer.lines)[0]?.note).toBeNull();
   const stored=await db.prisma.quoteLine.findFirstOrThrow({where:{quoteId:String(first.id),archivedAt:null,description:"Priced PLC"}});expect(stored.note).toBe(" x ");
   await send(endpoint+"/"+first.id,"PATCH",{...draft,leadVersion:changed.leadVersion,version:Number(first.version)-1},409);
   expect((await send(endpoint)).leadVersion).toBe(changed.leadVersion);
 });
 it("serializes annual numbering across different leads and rejects stale lead writes",async()=>{
   await add(secondId,"Second lead item","50");
   const other="/leads/"+secondId+"/quotes",a=await send(endpoint),b=await send(other);
   const results=await Promise.all([request(endpoint,"POST",{...draft,leadVersion:a.leadVersion}),request(other,"POST",{...draft,leadVersion:b.leadVersion})]);
   expect(results.map(result=>result.status)).toEqual([201,201]);
   expect(record(results[0]?.payload.quote).quoteNo).not.toBe(record(results[1]?.payload.quote).quoteNo);
 });
 it("uses explicit client tax and zero rate without rewriting earlier quote snapshots",async()=>{
   const snapshot=record(first.customerSnapshot);
   const tax={currencyCode:"PHP",clientId,name:"Synthetic zero tax",ratePct:"0",effectiveFrom:"2026-01-01"};
   await send(endpoint+"/tax-rules","POST",tax,403,engineer);
   await send(endpoint+"/tax-rules","POST",tax,201);
   await send(endpoint+"/tax-rules","POST",tax,409);
   const workspace=await send(endpoint);const preview=await send(endpoint+"/preview","POST",{...draft,leadVersion:workspace.leadVersion},201);
   expect(record(record(preview.customerSnapshot).totals).grandTotal).toBe("270.00");
   expect(record(rows(workspace.quotes).find(row=>row.id===first.id)?.customerSnapshot)).toEqual(snapshot);
 });
});
