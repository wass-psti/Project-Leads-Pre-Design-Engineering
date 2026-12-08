import { ValidationPipe } from "@nestjs/common";
import type { INestApplication } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { afterAll,beforeAll,describe,expect,it } from "vitest";
import { AppModule } from "../../app.module.js";
import { DatabaseService } from "../../database/database.module.js";
import { QuoteScheduler } from "./quote-scheduler.js";

type Data=Record<string,unknown>;
const record=(value:unknown)=>value as Data;
const rows=(value:unknown)=>value as Data[];
const enabled=process.env.CI==="true"&&Boolean(process.env.DATABASE_URL);
const sha=(bytes:Buffer)=>createHash("sha256").update(bytes).digest("hex");
const pdfText=(bytes:Buffer)=>execFileSync("pdftotext",["-layout","-","-"],{input:bytes,encoding:"utf8"});
const wordText=(bytes:Buffer)=>execFileSync("python3",["-c","import sys,io,zipfile,xml.etree.ElementTree as E; z=zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())); root=E.fromstring(z.read('word/document.xml')); print(' '.join(x.text or '' for x in root.iter('{http://schemas.openxmlformats.org/wordprocessingml/2006/main}t')))"],{input:bytes,encoding:"utf8"});
describe.skipIf(!enabled)("CP-PL-PDE-01F issuance and scheduled acceptance",()=>{
 let app:INestApplication,db:DatabaseService,base="",admin="",sales="",engineer="",clientId="",leadId="",otherLead="",contactId="",endpoint="",first:Data={},second:Data={},issuedPdf:Buffer,issuedWord:Buffer,firstSnapshot:Data;
 const draft={showNotes:true,letterheadName:"Synthetic quotation company",letterheadAddress:"Company address",paymentTerms:"30 days",deliveryTerms:"14 days",exclusions:"Civil works"};
 async function send(path:string,method="GET",data?:Data,status=200,actor=admin){
  const response=await fetch(base+path,{method,headers:{...(data?{"content-type":"application/json"}:{}),...(actor?{"x-actor-id":actor}:{})},...(data?{body:JSON.stringify(data)}:{})});
  const result:unknown=await response.json();expect(response.status,JSON.stringify(result)).toBe(status);return record(result);
 }
 async function workspace(){return send(endpoint);}
 async function quote(id:unknown){return rows((await workspace()).quotes).find(row=>row.id===id)!;}
 async function action(row:Data,name:string,extra:Data={},status=201,actor=admin){const current=await workspace();return send(endpoint+"/"+row.id+"/"+name,"POST",{version:row.version,leadVersion:current.leadVersion,...extra},status,actor);}
 async function file(id:unknown,format:string){const result=await send(endpoint+"/"+id+"/document/"+format);const response=await fetch(String(result.url));expect(response.ok).toBe(true);const bytes=Buffer.from(await response.arrayBuffer());expect(sha(bytes)).toBe(result.checksum);return bytes;}
 beforeAll(async()=>{
  const url=new URL(process.env.DATABASE_URL??"");if(!["localhost","127.0.0.1"].includes(url.hostname)||url.pathname!=="/plpde"||process.env.PLPDE_SYNTHETIC_COSTING!=="true"||process.env.RFQ_TEST_MAIL_URL!=="http://127.0.0.1:8025"||process.env.QUOTE_SCHEDULER_ENABLED!=="true")throw new Error("Quotation issuance requires disposable CI.");
  app=await NestFactory.create(AppModule,{logger:false});app.setGlobalPrefix("api/v1");app.useGlobalPipes(new ValidationPipe({transform:true,whitelist:true,forbidNonWhitelisted:true}));await app.listen(0,"127.0.0.1");base=await app.getUrl()+"/api/v1";db=app.get(DatabaseService);
  async function user(roleKey:string){return String((await send("/users","POST",{name:"Issue "+roleKey,email:"issue-"+crypto.randomUUID()+"@example.test",roleKey},201)).id);}
  admin=await user("admin");sales=await user("sales_estimator");engineer=await user("engineer");
  clientId=String((await send("/clients","POST",{name:"Issuance client "+crypto.randomUUID(),preferredCurrencyCode:"PHP",address:"Original address"},201)).id);
  contactId=String((await send("/clients/"+clientId+"/contacts","POST",{name:"Synthetic client contact",email:"quote-issue@example.test",isPrimary:true},201)).id);
  async function lead(name:string){return String((await send("/leads","POST",{name,clientId,contactId,typeKey:"project",sourceKey:"email",assignees:[{userId:admin,roleOnLead:"lead engineer"}],designObjectives:"PLC upgrade",scopeIn:"Automation",scopeOut:"Civil",timelineStart:"2026-12-15",timelineEnd:"2027-01-15"},201)).id);}
  leadId=await lead("Quotation issuance primary");otherLead=await lead("Quotation issuance other");endpoint="/leads/"+leadId+"/quotes";
  const path="/leads/"+leadId+"/boq",initial=await send(path);
  await send(path+"/lines","POST",{version:initial.version,description:"Issued PLC",modelPartNo:"ISSUE-001",quantity:"2",unit:"pc",note:"Visible customer context",buyingPrice:"100",buyingCurrencyCode:"PHP"},201);
 },30000);
 afterAll(async()=>{
  if(app){try{if(admin&&endpoint)await send(endpoint+"/policy","POST",{approvalThreshold:null,followUpDays:[3,7,14],marginFloorPct:"20"},201);}finally{await app.close();}}
 });
 it("FR-G6 approval threshold, version-bound approval and failed dispatch rollback",async()=>{
  await send(endpoint+"/policy","POST",{approvalThreshold:"200",followUpDays:[3,7,14],marginFloorPct:"20"},201);
  await send("/leads/"+leadId+"/stage","POST",{version:(await workspace()).leadVersion,stageKey:"quoted"},409);
  first=record((await send(endpoint,"POST",{...draft,leadVersion:(await workspace()).leadVersion},201)).quote);
  await action(first,"send",{contactId},409);
  first=record((await action(first,"request-approval")).quote);expect(first.status).toBe("PENDING_APPROVAL");
  await action(first,"approve",{},403,sales);
  first=record((await action(first,"approve")).quote);expect(first.status).toBe("DRAFT");
  const before=process.env.RFQ_TEST_MAIL_URL;delete process.env.RFQ_TEST_MAIL_URL;
  try{await action(first,"send",{contactId},503);}finally{if(before!==undefined)process.env.RFQ_TEST_MAIL_URL=before;}
  expect((await quote(first.id)).status).toBe("DRAFT");
  expect(await db.prisma.attachment.count({where:{ownerType:"quote",ownerId:String(first.id)}})).toBe(0);
 });
 it("FR-G1/G3/G5/G7 issues actual scanned PDF and Word, verifies mailbox bytes and customer-only text",async()=>{
  const issued=await action(first,"send",{contactId});first=record(issued.quote);expect(first.status).toBe("SENT");firstSnapshot=record(first.customerSnapshot);
  issuedPdf=await file(first.id,"pdf");issuedWord=await file(first.id,"docx");
  const texts=[pdfText(issuedPdf),wordText(issuedWord)];
  for(const text of texts){expect(text).toContain("ISSUE-001");expect(text).toContain("Visible customer context");expect(text).toContain("302.40");expect(text).toContain("Original address");expect(text).not.toMatch(/buying price|unit cost|margin|markup|fx snapshot/i);}
  const evidence=record(issued.delivery);expect(evidence.checksum).toBe(sha(issuedPdf));expect(evidence.delivery).toBe("CAPTURED_BY_DISPOSABLE_MAILBOX");
  const mail=record(await(await fetch("http://127.0.0.1:8025/api/v1/message/"+evidence.messageId)).json());
  const attachment=rows(mail.Attachments).find(row=>row.FileName===evidence.filename)!;
  const actual=Buffer.from(await(await fetch("http://127.0.0.1:8025/api/v1/message/"+evidence.messageId+"/part/"+attachment.PartID)).arrayBuffer());expect(actual).toEqual(issuedPdf);
  const stored=await db.prisma.attachment.findMany({where:{ownerType:"quote",ownerId:String(first.id)},include:{file:true}});
  expect(stored).toHaveLength(2);expect(stored.every(row=>row.file.status==="READY"&&row.file.scannedAt!==null)).toBe(true);
  expect(await db.prisma.post.count({where:{leadId,kind:"SYSTEM",body:{contains:String(first.quoteNo)}}})).toBe(1);
  const quoted=await send("/leads/"+leadId+"/stage","POST",{version:(await workspace()).leadVersion,stageKey:"quoted"},201);expect(record(quoted.stage).key).toBe("quoted");
  await send("/leads/"+leadId+"/stage","POST",{version:(await workspace()).leadVersion,stageKey:"po_received"},409);
  const state=await workspace();expect(rows(state.followUps).filter(row=>row.quoteId===first.id)).toHaveLength(3);
  await action(first,"send",{contactId},409);
  await send(endpoint+"/"+first.id,"PATCH",{...draft,leadVersion:state.leadVersion,version:first.version},409);
  const ordinary=await send(endpoint,"GET",undefined,200,engineer);expect(rows(ordinary.quotes)[0]).not.toHaveProperty("marginTotal");
  const download=await send(endpoint+"/"+first.id+"/document/pdf","GET",undefined,200,engineer);expect(download.checksum).toBe(sha(issuedPdf));
 },90000);
 it("FR-G8 timer emits one durable reminder and logs customer-contact completion",async()=>{
  const follow=await db.prisma.quoteFollowUp.findFirstOrThrow({where:{quoteId:String(first.id),status:"SCHEDULED"},orderBy:{scheduledAt:"asc"}});
  // Only a disposable fixture's schedule is accelerated; the issued quotation remains immutable.
  await db.prisma.quoteFollowUp.update({where:{id:follow.id},data:{scheduledAt:new Date(Date.now()-1000)}});
  const count=()=>db.prisma.auditLog.count({where:{entityType:"quote_follow_up",entityId:follow.id,action:"quote.followup.reminded"}});
  await expect.poll(count,{timeout:8000,interval:200}).toBe(1);
  await app.get(QuoteScheduler).runDue(new Date());await app.get(QuoteScheduler).runDue(new Date());expect(await count()).toBe(1);
  const current=await db.prisma.quoteFollowUp.findUniqueOrThrow({where:{id:follow.id}});
  await send(endpoint+"/follow-ups/"+follow.id+"/complete","POST",{version:current.version,notes:"Client acknowledged receipt."},201);
  expect(await db.prisma.quoteFollowUp.findUniqueOrThrow({where:{id:follow.id}})).toMatchObject({status:"COMPLETED",notes:"Client acknowledged receipt."});
  await send(endpoint+"/follow-ups/"+follow.id+"/complete","POST",{version:current.version,notes:"Duplicate"},409);
 });
 it("FR-G2/G3 immutable historical bytes and supersession only when replacement is issued",async()=>{
  await send(endpoint+"/policy","POST",{approvalThreshold:null,followUpDays:[3,7,14],marginFloorPct:"20"},201);
  const client=await db.prisma.client.findUniqueOrThrow({where:{id:clientId}});
  await send("/clients/"+clientId,"PATCH",{version:client.version,name:client.name,address:"Revised client address",preferredCurrencyCode:"PHP"});
  const path="/leads/"+leadId+"/boq",before=await send(path),line=rows(before.lines)[0]!;
  await send(path+"/lines/"+line.id,"PATCH",{version:before.version,lineVersion:line.version,description:"Issued PLC updated",modelPartNo:"ISSUE-001",quantity:"2",unit:"pc",note:"Visible customer context",buyingPrice:"120",buyingCurrencyCode:"PHP"});
  second=record((await send(endpoint+"/"+first.id+"/revise","POST",{...draft,leadVersion:(await workspace()).leadVersion},201)).quote);
  expect(second.quoteNo).toBe(first.quoteNo);expect(second.revision).toBe(2);expect((await quote(first.id)).status).toBe("SENT");
  const beforeIssue=record((await send("/clients/"+clientId)).metrics);expect(beforeIssue.quoteCount).toBe(1);expect(rows(beforeIssue.quoteValuesByCurrency)[0]?.quotedValue).toBe("302.4000");
  expect((await quote(first.id)).customerSnapshot).toEqual(firstSnapshot);expect(await file(first.id,"pdf")).toEqual(issuedPdf);expect(await file(first.id,"docx")).toEqual(issuedWord);
  second=record((await action(second,"send",{contactId})).quote);expect(second.status).toBe("SENT");expect((await quote(first.id)).status).toBe("SUPERSEDED");
  expect(pdfText(await file(second.id,"pdf"))).toContain("Revised client address");
  expect(record(second.customerSnapshot).totals).toEqual({subtotal:"324.00",taxTotal:"38.88",grandTotal:"362.88"});
  expect(await file(first.id,"pdf")).toEqual(issuedPdf);
  const afterIssue=record((await send("/clients/"+clientId)).metrics);expect(afterIssue.quoteCount).toBe(1);expect(rows(afterIssue.quoteValuesByCurrency)[0]?.quotedValue).toBe("362.8800");
  second=record((await action(second,"decision",{status:"ACCEPTED",note:"Customer accepted"})).quote);expect(second.status).toBe("ACCEPTED");
  expect((await db.prisma.quote.findUniqueOrThrow({where:{id:String(second.id)}})).acceptedAt).toBeTruthy();
  expect(await db.prisma.quoteFollowUp.count({where:{quoteId:String(second.id),status:"SCHEDULED"}})).toBe(0);
  const accepted=record((await send("/clients/"+clientId)).metrics);expect(accepted.quoteCount).toBe(1);expect(accepted.acceptedQuoteCount).toBe(1);expect(accepted.quoteWinRateCount).toBe(100);
  const poStage=await send("/leads/"+leadId);expect(record(poStage.stage).key).toBe("po_received");
  expect(await db.prisma.stageHistory.count({where:{leadId,toStage:{key:"po_received"}}})).toBe(1);
  const idempotent=await send("/leads/"+leadId+"/stage","POST",{version:(await workspace()).leadVersion,stageKey:"po_received"},201);expect(idempotent.version).toBe(poStage.version);
 },90000);
 it("FR-G4 actual timer expires past-validity quotations and cancels outstanding follow-ups",async()=>{
  const legacy=await db.prisma.quote.create({data:{leadId:otherLead,quoteNo:"EXP-"+crypto.randomUUID(),status:"SENT",currencyCode:"PHP",markupPctSnapshot:"35",fxSnapshot:{},taxRuleSnapshot:{},taxRateSnapshot:"12",sentAt:new Date(Date.now()-86400000*5),sentById:admin,validityDate:new Date("2020-01-01")}});
  const follow=await db.prisma.quoteFollowUp.create({data:{leadId:otherLead,quoteId:legacy.id,assignedToId:admin,scheduledAt:new Date(Date.now()+86400000)}});
  await expect.poll(async()=>(await db.prisma.quote.findUniqueOrThrow({where:{id:legacy.id}})).status,{timeout:8000,interval:200}).toBe("EXPIRED");
  expect((await db.prisma.quoteFollowUp.findUniqueOrThrow({where:{id:follow.id}})).status).toBe("CANCELLED");
  expect(await db.prisma.auditLog.count({where:{entityType:"quote",entityId:legacy.id,action:"quote.expired"}})).toBe(1);
 });
 it("FR-G9 persists tender submission and bid bond status, verifies scanned file integrity and ownership",async()=>{
  const path="/leads/"+leadId+"/tenders";
  const created=await send(path,"POST",{status:"PREPARING",deadline:"2027-01-03T10:00:00+08:00",bidBondStatus:"Requested",notes:"Tender documents"},201,engineer);
  async function upload(version:number,bytes:Buffer,status:number){const body=new FormData();body.append("document",new Blob([new Uint8Array(bytes)],{type:"application/pdf"}),"bid.pdf");const response=await fetch(base+path+"/"+created.id+"/documents/"+version,{method:"POST",headers:{"x-actor-id":engineer},body});const result:unknown=await response.json();expect(response.status,JSON.stringify(result)).toBe(status);return record(result);}
  const uploaded=await upload(Number(created.version),issuedPdf,201);expect(uploaded.checksum).toBe(sha(issuedPdf));expect(uploaded.fileVersion).toBe(1);
  await upload(Number(created.version),issuedPdf,409);
  await upload(Number(created.version)+1,Buffer.concat([issuedPdf,Buffer.from("PLPDE_CI_SCAN_MARKER")]),400);
  const current=await db.prisma.preBidSubmission.findUniqueOrThrow({where:{id:String(created.id)}});
  const submitted=await send(path+"/"+created.id,"PATCH",{version:current.version,status:"SUBMITTED",deadline:"2027-01-03T10:00:00+08:00",submittedAt:"2026-12-07T14:00:00+08:00",bidBondStatus:"Submitted"},200,engineer);expect(submitted.status).toBe("SUBMITTED");
  const download=await send(path+"/"+created.id+"/documents/"+uploaded.id+"/download","GET",undefined,200,engineer);expect(Buffer.from(await(await fetch(String(download.url))).arrayBuffer())).toEqual(issuedPdf);
  await send("/leads/"+otherLead+"/tenders/"+created.id+"/documents/"+uploaded.id+"/download","GET",undefined,404,engineer);
  expect((await db.prisma.preBidSubmission.findUniqueOrThrow({where:{id:String(created.id)}})).documentFileId).toBe(uploaded.fileId);
 },30000);

 it("requires explicit foreign tax and FX, evaluates base-currency approval, invalidates stale draft exports and records rejection",async()=>{
  const q="/leads/"+otherLead+"/quotes",b="/leads/"+otherLead+"/boq";
  const orig=await db.prisma.quote.findUniqueOrThrow({where:{id:String(first.id)}});
  const initial=await send(b);
  const added=await send(b+"/lines","POST",{version:initial.version,description:"Foreign currency PLC",quantity:"2",unit:"pc",buyingPrice:"150",buyingCurrencyCode:"PHP"},201);
  // Disposable, unseeded currency: never share the SAR missing-FX fixture with BOQ/RFQ tests.
  await db.prisma.currency.create({data:{code:"CAD",name:"Canadian dollar (quotation CI fixture)",minorUnit:2}});
  const foreign=await send(b+"/currency","PATCH",{version:added.version,currencyCode:"CAD"});
  const unavailable=await send(q+"/preview","POST",{...draft,leadVersion:foreign.version},201);
  expect(unavailable.ready).toBe(false);expect(unavailable.blockers).toContain("Configure a tax rule for CAD.");expect(unavailable.blockers).toContain("1 BOQ line(s) need an effective FX rate.");
  const source="Quote isolated CAD fixture";
  try{
   await send(q+"/tax-rules","POST",{currencyCode:"CAD",clientId,name:"Explicit zero tax",ratePct:"0",effectiveFrom:"2026-01-01"},201);
   await send(b+"/fx","POST",{fromCurrencyCode:"CAD",toCurrencyCode:"PHP",rate:"15",effectiveDate:"2026-11-07",source},201);
   await send(q+"/policy","POST",{approvalThreshold:"300",followUpDays:[],marginFloorPct:"30"},201);
   const read=()=>send(q);
   async function change(row:Data,name:string,extra:Data={},status=201){return send(q+"/"+row.id+"/"+name,"POST",{version:row.version,leadVersion:(await read()).leadVersion,...extra},status);}
   const preview=await send(q+"/preview","POST",{...draft,leadVersion:(await read()).leadVersion},201);expect(record(record(preview.customerSnapshot).totals).grandTotal).toBe("27.00");expect(record(preview.commercial).marginWarning).toBe(true);
   let row=record((await send(q,"POST",{...draft,leadVersion:(await read()).leadVersion},201)).quote);
   await change(row,"send",{contactId},409);
   row=record((await change(row,"request-approval")).quote);row=record((await change(row,"approve")).quote);
   await send(b+"/fx","POST",{fromCurrencyCode:"CAD",toCurrencyCode:"PHP",rate:"20",effectiveDate:"2026-12-01",source},201);
   await send(q+"/"+row.id+"/document/pdf","GET",undefined,409);
   await change(row,"send",{contactId},409);
   row=record((await send(q+"/"+row.id,"PATCH",{...draft,leadVersion:(await read()).leadVersion,version:row.version})).quote);
   expect(record(record(row.customerSnapshot).totals).grandTotal).toBe("20.25");
   await change(row,"send",{contactId},409);
   row=record((await change(row,"request-approval")).quote);row=record((await change(row,"approve")).quote);
   row=record((await change(row,"send",{contactId})).quote);expect(row.status).toBe("SENT");
   expect((await db.prisma.quote.findUniqueOrThrow({where:{id:String(row.id)}})).fxSnapshot).toMatchObject({baseCurrencyCode:"PHP",quoteCurrencyCode:"CAD"});
   row=record((await change(row,"decision",{status:"REJECTED",note:"Customer declined"})).quote);expect(row.status).toBe("REJECTED");
   expect(await db.prisma.quoteFollowUp.count({where:{quoteId:String(row.id)}})).toBe(0);
   expect((await db.prisma.quote.findUniqueOrThrow({where:{id:String(first.id)}})).fxSnapshot).toEqual(orig.fxSnapshot);
   expect(await file(first.id,"pdf")).toEqual(issuedPdf);
  }finally{
   // Retire the isolated fixture rates while retaining historical quote references.
   await db.prisma.fxRate.updateMany({where:{source,fromCurrencyCode:"CAD",toCurrencyCode:"PHP"},data:{archivedAt:new Date()}});
   await db.prisma.currency.update({where:{code:"CAD"},data:{isActive:false,archivedAt:new Date()}});
   await send(q+"/policy","POST",{approvalThreshold:null,followUpDays:[3,7,14],marginFloorPct:"20"},201);
  }
 },90000);
});
