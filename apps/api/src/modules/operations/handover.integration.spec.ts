import { ValidationPipe } from "@nestjs/common";
import type { INestApplication } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { afterAll,beforeAll,describe,expect,it } from "vitest";
import { createHash } from "node:crypto";
import { AppModule } from "../../app.module.js";
import { DatabaseService } from "../../database/database.module.js";

type Data=Record<string,unknown>;
const record=(value:unknown)=>value as Data;
const rows=(value:unknown)=>value as Data[];
const enabled=process.env.CI==="true"&&Boolean(process.env.DATABASE_URL);
describe.skipIf(!enabled)("CP-PL-PDE-01H.1 purchase order and handover",()=>{
  let app:INestApplication,db:DatabaseService,base="",admin="",manager="",leadId="",otherLead="",quoteId="",otherQuote="",endpoint="",attachmentId="",fileId="";
  const png=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg==","base64");
  async function request(path:string,method="GET",data?:Data,actor=admin){
    const response=await fetch(base+path,{method,headers:{...(data?{"content-type":"application/json"}:{}),...(actor?{"x-actor-id":actor}:{})},...(data?{body:JSON.stringify(data)}:{})});
    return {status:response.status,payload:record(await response.json())};
  }
  async function send(path:string,method="GET",data?:Data,status=200,actor=admin){
    const result=await request(path,method,data,actor);expect(result.status,JSON.stringify(result.payload)).toBe(status);return result.payload;
  }
  async function upload(id:string){
    const form=new FormData();form.append("document",new Blob([new Uint8Array(png)],{type:"image/png"}),"po-scan.png");
    const response=await fetch(base+"/collaboration/documents/lead/"+id+"/OTHER/0",{method:"POST",headers:{"x-actor-id":admin},body:form});
    const data=record(await response.json());expect(response.status,JSON.stringify(data)).toBe(201);return data;
  }
  function input(version:unknown,extra:Data={}):Data{
    return {leadVersion:version,quoteId,poNo:"PO-TEST-01",poDate:"2026-12-07",amount:"10",currencyCode:"USD",attachmentId,...extra};
  }
  beforeAll(async()=>{
    const url=new URL(process.env.DATABASE_URL??"");if(!["localhost","127.0.0.1"].includes(url.hostname)||url.pathname!=="/plpde"||process.env.PLPDE_SYNTHETIC_COSTING!=="true")throw new Error("Handover acceptance requires disposable CI.");
    app=await NestFactory.create(AppModule,{logger:false});app.setGlobalPrefix("api/v1");app.useGlobalPipes(new ValidationPipe({transform:true,whitelist:true,forbidNonWhitelisted:true}));await app.listen(0,"127.0.0.1");base=await app.getUrl()+"/api/v1";db=app.get(DatabaseService);
    async function user(roleKey:string){return String((await send("/users","POST",{name:"Handover "+roleKey,email:"handover-"+crypto.randomUUID()+"@example.test",roleKey},201)).id);}
    admin=await user("admin");manager=await user("engineer");
    const clientId=String((await send("/clients","POST",{name:"Handover client "+crypto.randomUUID(),preferredCurrencyCode:"PHP"},201)).id);
    async function lead(name:string){return String((await send("/leads","POST",{name,clientId,typeKey:"project",sourceKey:"email",assignees:[{userId:admin,roleOnLead:"lead engineer"}],designObjectives:"PLC upgrade",scopeIn:"Automation",scopeOut:"Civil",timelineStart:"2026-12-15",timelineEnd:"2027-01-15"},201)).id);}
    leadId=await lead("Handover primary");otherLead=await lead("Handover secondary");endpoint="/leads/"+leadId+"/handover";
    async function accepted(id:string){
      return (await db.prisma.quote.create({data:{leadId:id,quoteNo:"TEST-HO-"+crypto.randomUUID(),status:"ACCEPTED",currencyCode:"PHP",markupPctSnapshot:"35",fxSnapshot:{quoteCurrencyCode:"PHP",baseCurrencyCode:"PHP",calculationDate:"2026-12-07T00:00:00Z",rates:[{fromCurrencyCode:"USD",toCurrencyCode:"PHP",rate:"58",effectiveDate:"2026-12-01T00:00:00Z"}]},taxRuleSnapshot:{},taxRateSnapshot:"0",subtotal:"580",grandTotal:"580",costTotal:"400",sentAt:new Date(),acceptedAt:new Date()}})).id;
    }
    quoteId=await accepted(leadId);otherQuote=await accepted(otherLead);
  },30000);
  afterAll(async()=>{if(app)await app.close();});
  it("gates preparation by lead stage without creating records on read",async()=>{
    const before=await send(endpoint);expect(before.editable).toBe(false);expect(rows(before.checklist)).toHaveLength(6);
    await send(endpoint+"/purchase-orders","POST",input(before.leadVersion,{attachmentId:null}),409);
    expect(await db.prisma.handover.count({where:{leadId}})).toBe(0);
    await send("/leads/"+leadId+"/stage","POST",{version:before.leadVersion,stageKey:"po_received"},201);
    expect((await send(endpoint)).editable).toBe(true);
    const ordinary=await send(endpoint,"GET",undefined,200,manager);expect(ordinary.editable).toBe(false);expect(rows(ordinary.quotes)[0]).not.toHaveProperty("costTotal");expect(rows(ordinary.quotes)[0]).not.toHaveProperty("fxSnapshot");
  });
  it("associates scanned documents only from the originating lead and preserves bytes",async()=>{
    const own=await upload(leadId),other=await upload(otherLead);attachmentId=String(own.id);const otherAttachment=String(other.id);fileId=String(own.fileId);
    const workspace=await send(endpoint);expect(rows(workspace.attachments)).toHaveLength(1);expect(rows(workspace.attachments)[0]).toMatchObject({id:attachmentId,checksum:createHash("sha256").update(png).digest("hex")});
    const download=await send("/collaboration/documents/lead/"+leadId+"/"+attachmentId+"/download");
    expect(Buffer.from(await(await fetch(String(download.url))).arrayBuffer())).toEqual(png);
    await send(endpoint+"/purchase-orders","POST",input(workspace.leadVersion,{attachmentId:otherAttachment}),400);
    await send(endpoint+"/purchase-orders","POST",input(workspace.leadVersion,{quoteId:otherQuote}),400);
    expect((await send(endpoint)).leadVersion).toBe(workspace.leadVersion);
  },90000);
  it("rejects missing FX and unexplained variance; serializes competing PO creation",async()=>{
    const workspace=await send(endpoint);
    await send(endpoint+"/purchase-orders","POST",input(workspace.leadVersion,{currencyCode:"EUR"}),400);
    await send(endpoint+"/purchase-orders","POST",input(workspace.leadVersion,{amount:"11"}),400);
    await send(endpoint+"/purchase-orders","POST",input(workspace.leadVersion),403,manager);
    const results=await Promise.all([request(endpoint+"/purchase-orders","POST",input(workspace.leadVersion)),request(endpoint+"/purchase-orders","POST",input(workspace.leadVersion))]);
    expect(results.map(row=>row.status).sort()).toEqual([201,409]);
    const after=await send(endpoint),order=rows(after.orders)[0]!;
    expect(order).toMatchObject({quoteId,poNo:"PO-TEST-01",amount:"10",currencyCode:"USD",varianceVsQuote:"0",convertedAmount:"580",receivedFileId:fileId,attachmentId});
    expect(await db.prisma.purchaseOrder.count({where:{leadId}})).toBe(1);
    expect(await db.prisma.handoverChecklistItem.count({where:{handover:{leadId}}})).toBe(6);
  });
  it("persists manager and manual checklist attribution without fabricating automatic evidence",async()=>{
    let workspace=await send(endpoint);
    await send(endpoint+"/manager","PATCH",{leadVersion:workspace.leadVersion,projectManagerId:crypto.randomUUID()},400);
    workspace=await send(endpoint+"/manager","PATCH",{leadVersion:workspace.leadVersion,projectManagerId:manager});
    expect(record(workspace.handover).projectManagerId).toBe(manager);
    const checked=rows(workspace.checklist).find(row=>row.key==="po_checked")!,automatic=rows(workspace.checklist).find(row=>row.key==="procurement_list_issued")!;
    await send(endpoint+"/checklist/"+automatic.id,"PATCH",{leadVersion:workspace.leadVersion,isComplete:true},400);
    workspace=await send(endpoint+"/checklist/"+checked.id,"PATCH",{leadVersion:workspace.leadVersion,isComplete:true,notes:"Compared to quotation"});
    expect(rows(workspace.checklist).find(row=>row.id===checked.id)).toMatchObject({isComplete:true,completedBy:{id:admin},notes:"Compared to quotation"});
    expect(rows(workspace.orders)[0]?.verifiedAt).toBeTruthy();
    expect(await db.prisma.project.count({where:{leadId}})).toBe(0);
    expect(await send(endpoint)).toEqual(workspace);
  });
  it("updates a PO with signed variance and invalidates dependent verification",async()=>{
    const before=await send(endpoint),order=rows(before.orders)[0]!;
    const after=await send(endpoint+"/purchase-orders/"+order.id,"PATCH",input(before.leadVersion,{version:order.version,amount:"9",note:"Accepted deduction"}));
    expect(rows(after.orders)[0]).toMatchObject({varianceVsQuote:"-58",convertedAmount:"522",note:"Accepted deduction",verifiedAt:null});
    expect(rows(after.checklist).find(row=>row.key==="po_checked")?.isComplete).toBe(false);
    await send(endpoint+"/purchase-orders/"+order.id,"PATCH",input(after.leadVersion,{version:order.version}),409);
    await send(endpoint+"/purchase-orders","POST",input(after.leadVersion),409);
    expect(await send(endpoint)).toEqual(after);
  });
  it("rejects stale and prematurely supplied lead versions without modifying handover",async()=>{
    const before=await send(endpoint);
    for(const version of [Number(before.leadVersion)-1,Number(before.leadVersion)+1]){
      await send(endpoint+"/manager","PATCH",{leadVersion:version,projectManagerId:admin},409);
    }
    expect(await send(endpoint)).toEqual(before);
  });
  it("serializes a simultaneous stage transition and handover mutation",async()=>{
    const before=await send(endpoint);
    const results=await Promise.all([
      request("/leads/"+leadId+"/stage","POST",{version:before.leadVersion,stageKey:"engineering"}),
      request(endpoint+"/manager","PATCH",{leadVersion:before.leadVersion,projectManagerId:admin})
    ]);
    const stageWon=results[0]!.status===201;
    expect(results.map(row=>row.status)).toEqual(stageWon?[201,409]:[409,200]);
    const after=await send(endpoint);
    expect(after.leadVersion).toBe(Number(before.leadVersion)+1);
    expect(after.stageKey).toBe(stageWon?"engineering":"po_received");
    expect(record(after.handover).projectManagerId).toBe(stageWon?manager:admin);
    if(stageWon){
      await send(endpoint+"/manager","PATCH",{leadVersion:after.leadVersion,projectManagerId:admin},409);
      expect(await send(endpoint)).toEqual(after);
    }
  });
});
