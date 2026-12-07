import { ValidationPipe } from "@nestjs/common";
import type { INestApplication } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { afterAll,beforeAll,describe,expect,it } from "vitest";
import { createHash } from "node:crypto";
import { Document,Packer,Paragraph } from "docx";
import { CollaborationScheduler } from "./collaboration-scheduler.js";
import { renderQuotation } from "../commercial/quote-document.js";
import { extractDocumentText } from "./document-text.js";
import { AppModule } from "../../app.module.js";
import { DatabaseService } from "../../database/database.module.js";
type Data=Record<string,unknown>;
const record=(value:unknown)=>value as Data;
const rows=(value:unknown)=>value as Data[];
const enabled=process.env.CI==="true"&&Boolean(process.env.DATABASE_URL);
describe.skipIf(!enabled)("CP-PL-PDE-01G collaboration foundation",()=>{
 let app:INestApplication,db:DatabaseService,base="",author="",member="",clientId="",leadId="",otherLead="",activity="",tasks="",root:Data={},reply:Data={},parent:Data={},child:Data={};
 async function send(path:string,method="GET",data?:Data,status=200,actor=author){
  const response=await fetch(base+path,{method,headers:{...(data?{"content-type":"application/json"}:{}),...(actor?{"x-actor-id":actor}:{})},...(data?{body:JSON.stringify(data)}:{})});
  const value:unknown=await response.json();expect(response.status,JSON.stringify(value)).toBe(status);return value;
 }
 beforeAll(async()=>{
  const url=new URL(process.env.DATABASE_URL??"");if(!["localhost","127.0.0.1"].includes(url.hostname)||url.pathname!=="/plpde")throw new Error("Collaboration acceptance requires disposable CI.");
  app=await NestFactory.create(AppModule,{logger:false});app.setGlobalPrefix("api/v1");app.useGlobalPipes(new ValidationPipe({transform:true,whitelist:true,forbidNonWhitelisted:true}));await app.listen(0,"127.0.0.1");base=await app.getUrl()+"/api/v1";db=app.get(DatabaseService);
  async function user(roleKey:string){return String(record(await send("/users","POST",{name:"Collaboration "+roleKey,email:"collaboration-"+crypto.randomUUID()+"@example.test",roleKey},201)).id);}
  author=await user("admin");member=await user("engineer");
  const client=record(await send("/clients","POST",{name:"Collaboration client "+crypto.randomUUID(),preferredCurrencyCode:"PHP"},201));
  clientId=String(client.id);
  async function lead(name:string){return String(record(await send("/leads","POST",{name,clientId,typeKey:"project",sourceKey:"email",assignees:[{userId:author,roleOnLead:"lead engineer"},{userId:member,roleOnLead:"contributor"}],designObjectives:"PLC upgrade",scopeIn:"Automation",scopeOut:"Civil",timelineStart:"2026-12-15",timelineEnd:"2027-01-15"},201)).id);}
  leadId=await lead("Collaboration primary");otherLead=await lead("Collaboration secondary");activity="/leads/"+leadId+"/activity";tasks="/leads/"+leadId+"/work-tasks";
 },30000);
 afterAll(async()=>{if(app)await app.close();});
 it("creates threads, deduplicated everyone mentions, replies and Unicode search",async()=>{
  root=record(await send(activity,"POST",{body:"Hulat sa panel dimensions",mentionIds:[member,member],everyone:true,languageHint:"ceb"},201));
  expect(rows(root.mentions)).toHaveLength(2);
  const inbox=record(await send("/collaboration/notifications","GET",undefined,200,member));expect(rows(inbox.items).filter(row=>row.entityId===root.id&&row.type==="mention")).toHaveLength(1);
  reply=record(await send(activity,"POST",{body:"Awaiting client confirmation",parentPostId:root.id},201,member));
  expect(reply.parentPostId).toBe(root.id);
  await send("/leads/"+otherLead+"/activity","POST",{body:"Cross-lead reply",parentPostId:root.id},404,member);
  const search=record(await send(activity+"?q=AWAITING"));expect(rows(search.posts).map(row=>row.id)).toEqual([root.id,reply.id]);
  const ceb=record(await send(activity+"?q=hulat"));expect(rows(ceb.posts).map(row=>row.id)).toContain(root.id);
  expect(rows(record(await send("/collaboration/notifications")).items).filter(row=>row.entityId===reply.id&&row.type==="reply")).toHaveLength(1);
 });
 it("enforces edit window, optimistic edit versions, persistent pin and idempotent reactions",async()=>{
  const version=root.version;root=record(await send(activity+"/"+root.id,"PATCH",{body:"Hulat sa updated panel dimensions",version},200));expect(root.editedAt).toBeTruthy();
  await send(activity+"/"+root.id,"PATCH",{body:"Stale",version},409);
  await send(activity+"/"+root.id,"PATCH",{body:"Other author",version:root.version},409,member);
  await send(activity+"/"+root.id+"/reaction","POST",{emoji:"like",active:true},201,member);
  const reacted=record(await send(activity+"/"+root.id+"/reaction","POST",{emoji:"like",active:true},201,member));expect(rows(reacted.reactions)).toHaveLength(1);
  root=record(await send(activity+"/"+root.id+"/pin","POST",{version:root.version,pinned:true},201));expect(root.pinned).toBe(true);
  await db.prisma.post.update({where:{id:String(root.id)},data:{createdAt:new Date(Date.now()-16*60000)}});
  await send(activity+"/"+root.id,"PATCH",{body:"Too late",version:root.version},409);
  const count=await db.prisma.post.count({where:{leadId}});const summary=record(await send(activity+"/"+root.id+"/summary"));expect(summary.label).toMatch(/Assistive/);expect(summary.blockers).toEqual(["Hulat sa updated panel dimensions","Awaiting client confirmation"]);expect(await db.prisma.post.count({where:{leadId}})).toBe(count);
 });
 it("converts a post once, creates subtasks and rejects cross-lead or cyclic relationships",async()=>{
  parent=record(await send(tasks,"POST",{title:"Confirm dimensions",description:"Customer input",assignedToId:member,dueDate:"2020-01-01",status:"OPEN",sourcePostId:root.id},201));
  expect(parent.sourcePostId).toBe(root.id);
  await send(tasks,"POST",{title:"Duplicate conversion",status:"OPEN",sourcePostId:root.id},409);
  child=record(await send(tasks,"POST",{title:"Panel review",status:"OPEN",parentTaskId:parent.id,dependsOnTaskId:parent.id},201));
  await send(tasks+"/"+parent.id,"PATCH",{title:"Confirm dimensions",status:"OPEN",version:parent.version,dependsOnTaskId:child.id},400);
  await send("/leads/"+otherLead+"/work-tasks","POST",{title:"Cross lead",status:"OPEN",parentTaskId:parent.id},400);
  const workload=rows(await send("/collaboration/workload","GET",undefined,200,member));expect(workload.find(row=>row.id===parent.id)).toMatchObject({overdue:true});
 });
 it("preserves checklist behavior, completion, source association and assignment read-state",async()=>{
  const inbox=record(await send("/collaboration/notifications","GET",undefined,200,member));const assigned=rows(inbox.items).find(row=>row.entityId===parent.id&&row.type==="assignment")!;expect(assigned).toBeTruthy();
  const read=record(await send("/collaboration/notifications/"+assigned.id,"PATCH",{read:true},200,member));expect(rows(read.items).find(row=>row.id===assigned.id)?.readAt).toBeTruthy();
  await send("/collaboration/notifications/"+assigned.id,"PATCH",{read:false},404,author);
  const unread=record(await send("/collaboration/notifications/"+assigned.id,"PATCH",{read:false},200,member));expect(rows(unread.items).find(row=>row.id===assigned.id)?.readAt).toBeNull();
  const done=record(await send("/leads/"+leadId+"/tasks/"+parent.id,"PATCH",{version:parent.version,status:"DONE"}));expect(done.status).toBe("DONE");
  const stored=await db.prisma.task.findUniqueOrThrow({where:{id:String(parent.id)}});expect(stored.completedAt).toBeTruthy();expect(stored.sourcePostId).toBe(root.id);
  expect(rows(await send("/collaboration/workload","GET",undefined,200,member)).some(row=>row.id===parent.id)).toBe(false);
 });
 it("honors notification preferences and projects stage changes without duplicate posts",async()=>{
  await send("/collaboration/notifications/preferences","PATCH",{mention:false,reply:true,assignment:true,stage:true,due:true},200,member);
  const post=record(await send(activity,"POST",{body:"Muted mention",mentionIds:[member]},201));expect(await db.prisma.notification.count({where:{entityId:String(post.id),userId:member}})).toBe(0);
  const lead=record(await send("/leads/"+leadId));await send("/leads/"+leadId+"/stage","POST",{version:lead.version,stageKey:"engineering"},201);
  const feed=record(await send(activity));expect(rows(feed.system).filter(row=>String(row.body).includes("→ Engineering"))).toHaveLength(1);
  expect(await db.prisma.notification.count({where:{entityType:"lead",entityId:leadId,userId:member,type:"stage"}})).toBe(1);
  expect(await db.prisma.notification.count({where:{userId:member,channel:{not:"in_app"}}})).toBe(0);
 });

 it("uploads, scans, searches, versions and retrieves actual document bytes across all five owner types",async()=>{
  const supplier=record(await send("/suppliers","POST",{name:"Collaboration synthetic supplier "+crypto.randomUUID(),brands:[]},201));
  const product=record(await send("/products","POST",{partNo:"COLLAB-DOC-001",description:"Collaboration part",unit:"pc"},201));
  const doc=await Packer.toBuffer(new Document({sections:[{children:[new Paragraph("Hulat sa kumpirmasyon — collaboration search fixture")]}]}));
  const replacement=await Packer.toBuffer(new Document({sections:[{children:[new Paragraph("Revised collaboration fixture")]}]}));
  const prefix="/collaboration/documents/";
  async function upload(owner:string,version:number,bytes:Buffer,status=201){
   const form=new FormData();form.append("document",new Blob([new Uint8Array(bytes)],{type:"application/vnd.openxmlformats-officedocument.wordprocessingml.document"}),"scope.docx");
   const response=await fetch(base+prefix+owner+"/DRAWING/"+version,{method:"POST",headers:{"x-actor-id":author},body:form});const value:unknown=await response.json();expect(response.status,JSON.stringify(value)).toBe(status);return record(value);
  }
  for(const owner of ["lead/"+leadId,"client/"+clientId,"supplier/"+supplier.id,"product/"+product.id,"post/"+root.id]){
   const first=await upload(owner,0,doc);expect(first).toMatchObject({fileVersion:1,checksum:createHash("sha256").update(doc).digest("hex"),contentIndexed:true});
   expect(rows(await send(prefix+owner+"?q=kumpirmasyon")).map(row=>row.id)).toContain(first.id);
   const stored=await db.prisma.storedFile.findUniqueOrThrow({where:{id:String(first.fileId)}});expect(stored.status).toBe("READY");expect(stored.scannedAt).toBeTruthy();expect(stored.checksum).toBe(first.checksum);expect(stored.sizeBytes).toBe(BigInt(doc.length));
   expect(await db.prisma.attachment.findFirst({where:{id:String(first.id),ownerType:"library_"+owner.split("/")[0],ownerId:owner.split("/")[1]!,fileId:stored.id}})).toBeTruthy();
   const link=record(await send(prefix+owner+"/"+first.id+"/download"));expect(link.expiresInSeconds).toBe(300);expect(Buffer.from(await(await fetch(String(link.url))).arrayBuffer())).toEqual(doc);
   if(owner==="lead/"+leadId){
    await upload(owner,0,replacement,409);const second=await upload(owner,1,replacement);expect(second.fileVersion).toBe(2);
    expect(rows(await send(prefix+owner)).map(row=>row.fileVersion)).toEqual([2,1]);expect(Buffer.from(await(await fetch(String(link.url))).arrayBuffer())).toEqual(doc);
    await send(prefix+"lead/"+otherLead+"/"+first.id+"/download","GET",undefined,404);
    await upload(owner,2,Buffer.concat([doc,Buffer.from("PLPDE_CI_SCAN_MARKER")]),400);
   }
  }
  const pdf=await renderQuotation("SYNTHETIC-DATASHEET",{schemaVersion:1,leadName:"Hulat sa kumpirmasyon",clientName:"Synthetic client",clientAddress:"Test",contactName:null,letterheadName:"Test",letterheadAddress:"",designObjectives:"Collaboration PDF search",scopeIn:null,scopeOut:null,currencyCode:"PHP",taxName:"VAT",taxRate:"0",validityDate:"2027-01-06",showNotes:false,paymentTerms:null,deliveryTerms:null,exclusions:null,lines:[{description:"Fixture",partNo:"COLLAB-DOC-001",quantity:"1",unit:"pc",note:null,sellingUnitPrice:"0",lineTotal:"0.00"}],totals:{subtotal:"0.00",taxTotal:"0.00",grandTotal:"0.00"}},"pdf");
  const pdfForm=new FormData();pdfForm.append("document",new Blob([new Uint8Array(pdf.bytes)],{type:"application/pdf"}),"searchable.pdf");
  const uploaded=await fetch(base+prefix+"lead/"+leadId+"/OTHER/0",{method:"POST",headers:{"x-actor-id":author},body:pdfForm});expect(uploaded.status).toBe(201);const pdfRow=record(await uploaded.json());expect(pdfRow.contentIndexed).toBe(true);
  expect(rows(await send(prefix+"lead/"+leadId+"?q=Collaboration%20PDF%20search")).map(row=>row.id)).toContain(pdfRow.id);
  const preview=record(await send(prefix+"lead/"+leadId+"/"+pdfRow.id+"/preview"));const response=await fetch(String(preview.url));expect(response.ok).toBe(true);expect(response.headers.get("content-disposition")).toMatch(/^inline/);expect(Buffer.from(await response.arrayBuffer())).toEqual(pdf.bytes);
  const datasheetForm=new FormData();datasheetForm.append("datasheet",new Blob([new Uint8Array(pdf.bytes)],{type:"application/pdf"}),"catalog-fixture.pdf");
  const datasheetResponse=await fetch(base+"/products/"+product.id+"/datasheets/"+product.version,{method:"POST",headers:{"x-actor-id":author},body:datasheetForm});expect(datasheetResponse.status).toBe(201);const datasheet=record(await datasheetResponse.json());
  const discussion=record(await send(activity,"POST",{body:"Please check COLLAB-DOC-001"},201));
  const postPrefix=prefix+"post/"+discussion.id;
  expect(rows(await send(postPrefix+"/catalog-matches")).map(row=>row.id)).toContain(product.id);
  const linked=record(await send(postPrefix+"/catalog/"+product.id,"POST",undefined,201));expect(linked.fileId).toBe(datasheet.fileId);
  const again=record(await send(postPrefix+"/catalog/"+product.id,"POST",undefined,201));expect(again.id).toBe(linked.id);
  const signed=record(await send(postPrefix+"/"+linked.id+"/download"));expect(Buffer.from(await(await fetch(String(signed.url))).arrayBuffer())).toEqual(pdf.bytes);
 },90000);
 it("processes scheduled due notifications once and exports authoritative calendar events",async()=>{
  const scheduled=record(await send(tasks,"POST",{title:"Calendar acceptance task",assignedToId:member,startDate:"2020-01-01",dueDate:"2020-01-03",status:"OPEN",dependsOnTaskId:parent.id},201));
  await send(tasks,"POST",{title:"Invalid dates",startDate:"2027-01-03",dueDate:"2027-01-01",status:"OPEN"},400);
  const count=()=>db.prisma.notification.count({where:{userId:member,type:"due",entityType:"task",entityId:String(scheduled.id)}});
  await expect.poll(count,{timeout:8000,interval:200}).toBe(1);
  await app.get(CollaborationScheduler).runDue(new Date());await app.get(CollaborationScheduler).runDue(new Date());expect(await count()).toBe(1);
  const pastVisit=await db.prisma.siteVisit.create({data:{leadId,scheduledAt:new Date("2020-01-02T02:00:00Z"),status:"PLANNED"}});
  const pastTender=record(await send("/leads/"+leadId+"/tenders","POST",{status:"PREPARING",deadline:"2020-01-03T10:00:00+08:00"},201));
  const risk=await db.prisma.engineeringRegisterItem.create({data:{leadId,kind:"RISK",title:"Due risk fixture",ownerId:member,dueDate:new Date("2020-01-04T00:00:00Z")}});
  const supplier=record(await send("/suppliers","POST",{name:"Due RFQ "+crypto.randomUUID(),brands:[]},201));
  const rfq=await db.prisma.rfq.create({data:{leadId,supplierId:String(supplier.id),rfqNo:"DUE-"+crypto.randomUUID(),status:"SENT",sentById:member,replyDueDate:new Date("2020-01-04"),sentAt:new Date("2020-01-01")}});
  const deliverable=await db.prisma.designDeliverable.create({data:{leadId,title:"Due design fixture",kind:"Drawing",dueDate:new Date("2020-01-04")}});
  await db.prisma.lead.update({where:{id:leadId},data:{dueDate:new Date("2020-01-04")}});
  const quote=await db.prisma.quote.create({data:{leadId,quoteNo:"DUE-"+crypto.randomUUID(),status:"SENT",currencyCode:"PHP",markupPctSnapshot:"35",fxSnapshot:{},taxRuleSnapshot:{},taxRateSnapshot:"12",sentAt:new Date("2020-01-01"),sentById:member,validityDate:new Date("2099-01-01")}});
  const follow=await db.prisma.quoteFollowUp.create({data:{leadId,quoteId:quote.id,scheduledAt:new Date("2020-01-04T02:00:00Z")}});
  const operationalCount=(entityId:string,userId:string)=>db.prisma.notification.count({where:{userId,type:"due",entityId}});
  await expect.poll(()=>operationalCount(pastVisit.id,member),{timeout:8000,interval:200}).toBe(1);
  await app.get(CollaborationScheduler).runDue(new Date());await app.get(CollaborationScheduler).runDue(new Date());
  expect(await operationalCount(pastVisit.id,member)).toBe(1);expect(await operationalCount(String(pastTender.id),member)).toBe(1);expect(await operationalCount(risk.id,member)).toBe(1);expect(await operationalCount(risk.id,author)).toBe(0);
  expect(await operationalCount(rfq.id,member)).toBe(1);expect(await operationalCount(rfq.id,author)).toBe(0);expect(await operationalCount(deliverable.id,member)).toBe(1);expect(await operationalCount(leadId,member)).toBe(1);expect(await operationalCount(follow.id,member)).toBe(1);
  await send("/collaboration/notifications/preferences","PATCH",{mention:false,reply:true,assignment:true,stage:true,due:false},200,member);
  const muted=await db.prisma.siteVisit.create({data:{leadId,scheduledAt:new Date("2020-01-05T02:00:00Z"),status:"PLANNED"}});
  await app.get(CollaborationScheduler).runDue(new Date());expect(await operationalCount(muted.id,member)).toBe(0);expect(await operationalCount(muted.id,author)).toBe(1);
  await send("/collaboration/notifications/preferences","PATCH",{mention:false,reply:true,assignment:true,stage:true,due:true},200,member);
  const visit=await db.prisma.siteVisit.create({data:{leadId,scheduledAt:new Date("2027-01-03T02:00:00Z"),status:"PLANNED"}});
  const tender=record(await send("/leads/"+leadId+"/tenders","POST",{status:"PREPARING",deadline:"2027-01-04T10:00:00+08:00"},201));
  const data=record(await send("/leads/"+leadId+"/timeline"));
  expect(rows(data.tasks).find(row=>row.id===scheduled.id)).toMatchObject({startDate:"2020-01-01T00:00:00.000Z",dueDate:"2020-01-03T00:00:00.000Z",dependsOnTaskId:parent.id});
  expect(rows(data.events).map(row=>row.id)).toEqual(expect.arrayContaining(["task-"+scheduled.id,"visit-"+visit.id,"tender-"+tender.id,"follow-"+follow.id]));
  const exportResult=record(await send("/leads/"+leadId+"/timeline/ics"));const content=String(exportResult.content);expect(content).toContain("BEGIN:VCALENDAR\r\n");expect(content).toContain("DTSTART;VALUE=DATE:20200101");expect(content).toContain("DTEND;VALUE=DATE:20200104");expect(content).toContain("DTSTART:20270103T020000Z");expect(content.match(new RegExp("UID:task-"+scheduled.id,"g"))).toHaveLength(1);
 });
 it("generates editable scope and site report templates and derives knowledge only from closed leads",async()=>{
  const scope=record(await send("/leads/"+leadId+"/templates/scope"));const bytes=Buffer.from(String(scope.contentBase64),"base64");expect(bytes.subarray(0,2).toString()).toBe("PK");expect(await extractDocumentText(bytes,String(scope.mimeType))).toContain("PLC upgrade");
  const report=record(await send("/leads/"+leadId+"/templates/site-visit"));expect(Buffer.from(String(report.contentBase64),"base64").subarray(0,2).toString()).toBe("PK");
  const lesson=record(await send(activity,"POST",{body:"Lesson: Hulat sa kumpirmasyon antes design"},201));expect(rows(await send("/collaboration/knowledge?q=kumpirmasyon")).some(row=>row.id===lesson.id)).toBe(false);
  const configuration=record(await send("/configuration/lead-intake"));const lost=rows(configuration.lostReasons)[0]!;
  const lead=record(await send("/leads/"+leadId));await send("/leads/"+leadId+"/stage","POST",{version:lead.version,stageKey:"lost",lostReasonId:lost.id},201);
  expect(rows(await send("/collaboration/knowledge?q=kumpirmasyon")).find(row=>row.id===lesson.id)).toMatchObject({leadId,text:"Lesson: Hulat sa kumpirmasyon antes design"});
 });
});
