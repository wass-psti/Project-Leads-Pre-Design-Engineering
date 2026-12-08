import { ValidationPipe,ServiceUnavailableException } from "@nestjs/common";
import type { INestApplication } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { afterAll,beforeAll,describe,expect,it,vi } from "vitest";
import { createHash } from "node:crypto";
import { unzipSync,strFromU8 } from "fflate";
import { PhotoScanner } from "../engineering/photo-scanner.js";
import { SitePhotoStorage } from "../engineering/site-photo-storage.js";
import { extractDocumentText } from "../collaboration/document-text.js";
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
  const procurementEndpoint=()=>"/leads/"+otherLead+"/handover";
  const procurementBoq=()=>"/leads/"+otherLead+"/boq";
  const procurementInput={description:"Procurement PLC",modelPartNo:"P-ACCEPT",quantity:"2",unit:"pc",note:"=1+2 <context>",buyingPrice:"200",buyingCurrencyCode:"PHP"};
  let procurementLineId="",procurementAttachmentId="",sales="";
  async function checkItem(workspace:Data,key:string){
    const item=rows(workspace.checklist).find(row=>row.key===key)!;
    return send(procurementEndpoint()+"/checklist/"+item.id,"PATCH",{leadVersion:workspace.leadVersion,isComplete:true});
  }
  function generationInput(workspace:Data,confirmed=true){return {leadVersion:workspace.leadVersion,confirmCurrentSuppliers:confirmed};}

  it("reconciles procurement with accepted quote and requires approved scope, reviewed PO and supplier confirmation",async()=>{
    let workspace=await send(procurementEndpoint());
    await send(procurementBoq()+"/lines","POST",{version:workspace.leadVersion,...procurementInput},201);
    const boq=await db.prisma.boqLine.findFirstOrThrow({where:{leadId:otherLead,archivedAt:null},include:{unit:true}});
    procurementLineId=boq.id;
    const supplier=await db.prisma.supplier.create({data:{name:"Procurement verified supplier",normalizedName:"procurement-verified-"+crypto.randomUUID()}});
    await db.prisma.boqLine.update({where:{id:boq.id},data:{supplierId:supplier.id}});
    // Disposable fixture uses the same stored snapshot shape as the real issue path.
    await db.prisma.quote.update({where:{id:otherQuote},data:{subtotal:"540",grandTotal:"540",costTotal:"400",
      customerSnapshot:{schemaVersion:1,currencyCode:"PHP",minorUnit:2,lines:[{boqLineId:boq.id,position:boq.position,description:boq.description,partNo:boq.modelPartNo,quantity:"2",unit:boq.unit.code,note:null}]},
      lines:{create:{boqLineId:boq.id,description:boq.description,quantity:"2",unit:boq.unit.code,note:boq.note,unitCost:"200",unitPrice:"270",lineTotal:"540"}}}});
    workspace=await send(procurementEndpoint());
    await send("/leads/"+otherLead+"/stage","POST",{version:workspace.leadVersion,stageKey:"po_received"},201);
    workspace=await send(procurementEndpoint());
    procurementAttachmentId=String(rows(workspace.attachments)[0]?.id??"");
    workspace=await send(procurementEndpoint()+"/purchase-orders","POST",{leadVersion:workspace.leadVersion,quoteId:otherQuote,poNo:"PO-PROCUREMENT-01",poDate:"2026-12-07",amount:"540",currencyCode:"PHP",attachmentId:procurementAttachmentId},201);
    const preview=record(record(workspace.procurement).preview);
    expect(rows(preview.rows)[0]).toMatchObject({partNo:"P-ACCEPT",note:procurementInput.note,supplier:"Procurement verified supplier",budgetUnitCost:"200.0000",budgetCost:"400.00"});
    expect(record(workspace.procurement).canGenerate).toBe(false);
    await send(procurementEndpoint()+"/procurement","POST",generationInput(workspace),400);
    expect(await send(procurementEndpoint())).toEqual(workspace);
    workspace=await checkItem(workspace,"scope_boq_approved");
    workspace=await checkItem(workspace,"po_checked");
    expect(record(workspace.procurement).canGenerate).toBe(true);
    await send(procurementEndpoint()+"/procurement","POST",generationInput(workspace,false),400);
    await send(procurementEndpoint()+"/procurement","POST",generationInput(workspace),403,manager);
    expect(await send(procurementEndpoint())).toEqual(workspace);
    const ordinary=record(record((await send(procurementEndpoint(),"GET",undefined,200,manager)).procurement).preview);
    expect(ordinary).not.toHaveProperty("budgetTotal");expect(rows(ordinary.rows)[0]).not.toHaveProperty("budgetCost");
    sales=String((await send("/users","POST",{name:"Procurement Sales",email:"procurement-sales-"+crypto.randomUUID()+"@example.test",roleKey:"sales_estimator"},201)).id);
    expect(record(record((await send(procurementEndpoint(),"GET",undefined,200,sales)).procurement).preview).budgetTotal).toBe("400.00");
  },30000);

  it("rolls back generation and deletes uncommitted object when the second scan fails",async()=>{
    const before=await send(procurementEndpoint());
    const scanner=app.get(PhotoScanner),storage=app.get(SitePhotoStorage);
    const original=scanner.scan.bind(scanner);
    let scans=0;
    const failure=vi.spyOn(scanner,"scan").mockImplementation(async bytes=>{scans++;if(scans===2)throw new ServiceUnavailableException("Injected disposable scanner failure.");await original(bytes);});
    const uploads=vi.spyOn(storage,"put");
    let key="";
    try{
      await send(procurementEndpoint()+"/procurement","POST",generationInput(before),503);
      expect(scans).toBe(2);expect(uploads).toHaveBeenCalledTimes(1);
      key=uploads.mock.calls[0]![0];
    }finally{failure.mockRestore();uploads.mockRestore();}
    expect(await db.prisma.storedFile.count({where:{storageKey:key}})).toBe(0);
    expect((await fetch(storage.downloadUrl(key,"rollback.pdf"))).ok).toBe(false);
    expect(await send(procurementEndpoint())).toEqual(before);
    expect(await db.prisma.auditLog.count({where:{entityId:String(record(before.handover).id),action:"handover.procurement.generated"}})).toBe(0);
  },90000);

  it("issues one complete procurement set under concurrent requests, verifies actual files and financial projection",async()=>{
    const before=await send(procurementEndpoint());
    const competing=await Promise.all([request(procurementEndpoint()+"/procurement","POST",generationInput(before)),request(procurementEndpoint()+"/procurement","POST",generationInput(before))]);
    expect(competing.map(row=>row.status).sort()).toEqual([201,409]);
    const after=await send(procurementEndpoint());
    expect(record(after.procurement).generation).toMatchObject({generatedBy:"Handover admin"});
    expect(rows(after.checklist).find(row=>row.key==="procurement_list_issued")).toMatchObject({isComplete:true,completedBy:{id:admin}});
    expect(rows(record(after.procurement).documents)).toHaveLength(2);
    const handoverId=String(record(after.handover).id);
    const attachments=await db.prisma.attachment.findMany({where:{ownerId:handoverId,ownerType:{in:["procurement_public","procurement_commercial"]}},include:{file:true}});
    expect(attachments).toHaveLength(4);
    expect(attachments.every(row=>row.file.status==="READY"&&row.file.scannedAt&&row.file.checksum)).toBe(true);
    const log=await db.prisma.auditLog.findFirstOrThrow({where:{entityId:handoverId,action:"handover.procurement.generated"}});
    expect(log.actorId).toBe(admin);
    expect(record(log.diff)).toMatchObject({quoteId:otherQuote,currentSuppliersConfirmed:true,model:{rows:[{sourceId:procurementLineId}]}});
    expect(String(record(log.diff).sourceHash)).toMatch(/^[0-9a-f]{64}$/);
    expect(rows(record(log.diff).files)).toHaveLength(4);
    for(const actor of [admin,sales,manager]){
      for(const format of ["pdf","xlsx"]){
        const file=await send(procurementEndpoint()+"/procurement/"+format,"GET",undefined,200,actor);
        const response=await fetch(String(file.url));expect(response.ok).toBe(true);
        const bytes=Buffer.from(await response.arrayBuffer());
        expect(createHash("sha256").update(bytes).digest("hex")).toBe(file.checksum);
        const content=format==="pdf"?await extractDocumentText(bytes,String(file.mimeType)):strFromU8(unzipSync(bytes)["xl/worksheets/sheet1.xml"]!);
        expect(content).toContain("P-ACCEPT");
        // PDF layout extraction interleaves adjacent columns before a wrapped cell continues.
        if(format==="pdf")expect(content).toMatch(/Procurement verified(?:[ \t]+supplier\b|[^\r\n]*\r?\n[ \t]+supplier\b)/);
        else expect(content).toContain("Procurement verified supplier");
        if(actor===manager){expect(content).not.toContain("400.00");expect(content).not.toContain("Budget cost");expect(String(file.filename)).not.toContain("-budget");}
        else{expect(content).toContain("400.00");expect(String(file.filename)).toContain("-budget");}
      }
    }
    const restricted=attachments.find(row=>row.ownerType==="procurement_commercial")!;
    await send("/collaboration/documents/lead/"+otherLead+"/"+restricted.id+"/download","GET",undefined,404,manager);
    await send(procurementEndpoint()+"/procurement","POST",generationInput(after),409);
    expect(await send(procurementEndpoint())).toEqual(after);
  },120000);

  it("invalidates generated evidence on BOQ change and PO edit while retaining historical files",async()=>{
    let workspace=await send(procurementEndpoint());
    const handoverId=String(record(workspace.handover).id);
    let line=await db.prisma.boqLine.findUniqueOrThrow({where:{id:procurementLineId}});
    await send(procurementBoq()+"/lines/"+line.id,"PATCH",{version:workspace.leadVersion,lineVersion:line.version,...procurementInput,note:"Revised scope"});
    workspace=await send(procurementEndpoint());
    expect(record(workspace.procurement).generation).toBeNull();
    expect(record(workspace.procurement).preview).toBeNull();
    expect(rows(workspace.checklist).find(row=>row.key==="scope_boq_approved")?.isComplete).toBe(false);
    expect(rows(workspace.checklist).find(row=>row.key==="procurement_list_issued")?.isComplete).toBe(false);
    await send(procurementEndpoint()+"/procurement/pdf","GET",undefined,404);
    line=await db.prisma.boqLine.findUniqueOrThrow({where:{id:procurementLineId}});
    await send(procurementBoq()+"/lines/"+line.id,"PATCH",{version:workspace.leadVersion,lineVersion:line.version,...procurementInput});
    workspace=await checkItem(await send(procurementEndpoint()),"scope_boq_approved");
    workspace=await send(procurementEndpoint()+"/procurement","POST",generationInput(workspace),201);
    const order=rows(workspace.orders)[0]!;
    workspace=await send(procurementEndpoint()+"/purchase-orders/"+order.id,"PATCH",{leadVersion:workspace.leadVersion,version:order.version,quoteId:otherQuote,poNo:"PO-PROCUREMENT-02",poDate:"2026-12-07",amount:"540",currencyCode:"PHP",attachmentId:procurementAttachmentId});
    expect(record(workspace.procurement).generation).toBeNull();
    expect(rows(workspace.checklist).find(row=>row.key==="procurement_list_issued")?.isComplete).toBe(false);
    await send(procurementEndpoint()+"/procurement/xlsx","GET",undefined,404,manager);
    expect(await db.prisma.attachment.count({where:{ownerId:handoverId,ownerType:{in:["procurement_public","procurement_commercial"]}}})).toBe(8);
    expect(await db.prisma.handover.findUnique({where:{leadId:otherLead},select:{procurementListGeneratedAt:true}})).toEqual({procurementListGeneratedAt:null});
  },120000);
});
