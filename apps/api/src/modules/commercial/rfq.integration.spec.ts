import { ValidationPipe } from "@nestjs/common";
import type { INestApplication } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { createHash } from "node:crypto";
import { afterAll,beforeAll,describe,expect,it } from "vitest";
import { AppModule } from "../../app.module.js";
import { DatabaseService } from "../../database/database.module.js";

type Data=Record<string,unknown>;
const record=(value:unknown)=>value as Data;
const rows=(value:unknown)=>value as Data[];
const enabled=process.env.CI==="true"&&Boolean(process.env.DATABASE_URL);
function pdfFixture(){
 const objects=["<< /Type /Catalog /Pages 2 0 R >>","<< /Type /Pages /Kids [3 0 R] /Count 1 >>","<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] >>"];
 let text="%PDF-1.4\n";const offsets=[0];
 for(const [i,object] of objects.entries()){offsets.push(Buffer.byteLength(text));text+=(i+1)+" 0 obj\n"+object+"\nendobj\n";}
 const xref=Buffer.byteLength(text);text+="xref\n0 4\n0000000000 65535 f \n"+offsets.slice(1).map(offset=>String(offset).padStart(10,"0")+" 00000 n \n").join("")+"trailer\n<< /Size 4 /Root 1 0 R >>\nstartxref\n"+xref+"\n%%EOF\n";
 return Buffer.from(text);
}

describe.skipIf(!enabled)("CP-PL-PDE-01E RFQ and datasheet acceptance",()=>{
 let app:INestApplication,db:DatabaseService,base="",admin="",engineer="",leadId="",supplierA="",supplierB="",contactA="",contactB="",productId="",otherProductId="",boqEndpoint="",firstLine="",secondLine="",rfqA:Data={},rfqB:Data={};
 async function send(path:string,method="GET",data?:Data,status=200,actor=admin){
   const response=await fetch(base+path,{method,headers:{...(data?{"content-type":"application/json"}:{}),...(actor?{"x-actor-id":actor}:{})},...(data?{body:JSON.stringify(data)}:{})});
   const result:unknown=await response.json();expect(response.status,JSON.stringify(result)).toBe(status);return record(result);
 }
 beforeAll(async()=>{
   const url=new URL(process.env.DATABASE_URL??"");if(!["localhost","127.0.0.1"].includes(url.hostname)||url.pathname!=="/plpde"||process.env.PLPDE_SYNTHETIC_COSTING!=="true"||process.env.RFQ_TEST_MAIL_URL!=="http://127.0.0.1:8025")throw new Error("RFQ acceptance requires disposable CI.");
   app=await NestFactory.create(AppModule,{logger:false});app.setGlobalPrefix("api/v1");app.useGlobalPipes(new ValidationPipe({transform:true,whitelist:true,forbidNonWhitelisted:true}));await app.listen(0,"127.0.0.1");base=await app.getUrl()+"/api/v1";db=app.get(DatabaseService);
   admin=String((await send("/users","POST",{name:"RFQ integration admin",email:"rfq-"+crypto.randomUUID()+"@example.test",roleKey:"admin"},201)).id);
   engineer=String((await send("/users","POST",{name:"RFQ integration engineer",email:"rfq-"+crypto.randomUUID()+"@example.test",roleKey:"engineer"},201)).id);
   const client=await send("/clients","POST",{name:"RFQ integration client",preferredCurrencyCode:"PHP"},201);
   leadId=String((await send("/leads","POST",{name:"RFQ integration lead",clientId:client.id,typeKey:"project",sourceKey:"email",assignees:[{userId:admin,roleOnLead:"lead engineer"}],designObjectives:"Controls",scopeIn:"PLC",scopeOut:"Civil",timelineStart:"2026-12-15",timelineEnd:"2027-01-15"},201)).id);
   async function supplier(name:string){const row=await send("/suppliers","POST",{name,brands:["RFQ brand"]},201);const contact=await send("/suppliers/"+row.id+"/contacts","POST",{name:"RFQ contact",email:name.replace(/\s+/g,"-").toLowerCase()+"@example.test",isPrimary:true,version:row.version},201);return {id:String(row.id),contact:String(rows(contact.contacts)[0]?.id)};}
   const a=await supplier("RFQ Supplier Alpha"),b=await supplier("RFQ Supplier Beta");supplierA=a.id;contactA=a.contact;supplierB=b.id;contactB=b.contact;
   const product=await send("/products","POST",{partNo:"RFQ-PLC-01",description:"RFQ PLC module",brand:"RFQ brand",unit:"pc",defaultSupplierId:supplierA},201);productId=String(product.id);
   otherProductId=String((await send("/products","POST",{partNo:"RFQ-OTHER-01",description:"Other product",unit:"pc"},201)).id);
   boqEndpoint="/leads/"+leadId+"/boq";
   const initial=await send(boqEndpoint);
   const added=await send(boqEndpoint+"/catalog","POST",{version:initial.version,productId,includePrice:false},201);firstLine=String(rows(added.lines)[0]?.id);
   const second=await send(boqEndpoint+"/lines","POST",{version:added.version,description:"RFQ cable",quantity:"2",unit:"length",note:" y "},201);secondLine=String(rows(second.lines)[1]?.id);
   await send(boqEndpoint+"/lines","POST",{version:second.version,description:"Already priced",quantity:"1",unit:"pc",buyingPrice:"25",buyingCurrencyCode:"PHP"},201);
 },30000);
 afterAll(async()=>{if(app)await app.close();});
 async function getRfq(id:unknown){return rows((await send("/rfqs")).rfqs).find(row=>row.id===id)!;}
 function draft(boq:Data,supplierId:string){return {leadId,leadVersion:boq.version,supplierId,replyDueDate:"2026-01-01",currencyRequestedCode:"PHP"};}
 it("FR-M1 default pending selection, draft edits and R5 projection denial",async()=>{
   const boq=await send(boqEndpoint);
   rfqA=await send("/rfqs","POST",draft(boq,supplierA),201);expect(rows(rfqA.lines).map(line=>line.boqLineId)).toEqual([firstLine,secondLine]);
   rfqB=await send("/rfqs","POST",{...draft(boq,supplierB),boqLineIds:[firstLine]},201);
   const edited=await send("/rfqs/"+rfqB.id,"PATCH",{...draft(boq,supplierB),version:rfqB.version,boqLineIds:[firstLine,secondLine]});rfqB=edited;
   expect(rows(rfqB.lines)).toHaveLength(2);
   await send("/rfqs/"+rfqB.id,"PATCH",{...draft(boq,supplierB),version:Number(rfqB.version)-1,boqLineIds:[firstLine]},409);
   await send("/rfqs","GET",undefined,403,engineer);expect((await send("/rfqs/access","GET",undefined,200,engineer)).commercial).toBe(false);
   await send("/rfqs/"+rfqA.id+"/document","GET",undefined,403,engineer);
 });
 it("FR-M2 sends generated spreadsheet bytes into actual disposable mailbox and preserves failure status",async()=>{
   const document=await send("/rfqs/"+rfqA.id+"/document");expect(String(document.content)).toContain("RFQ PLC module");expect(String(document.content)).toContain(" y ");
   const before=process.env.RFQ_TEST_MAIL_URL;delete process.env.RFQ_TEST_MAIL_URL;
   try{await send("/rfqs/"+rfqA.id+"/send","POST",{version:rfqA.version,contactId:contactA},503);}
   finally{if(before!==undefined)process.env.RFQ_TEST_MAIL_URL=before;}
   expect((await getRfq(rfqA.id)).status).toBe("DRAFT");
   rfqA=await send("/rfqs/"+rfqA.id+"/send","POST",{version:rfqA.version,contactId:contactA},201);expect(rfqA.status).toBe("SENT");expect(rfqA.overdue).toBe(true);
   await send("/rfqs/"+rfqA.id+"/send","POST",{version:rfqA.version,contactId:contactA},409);
   const mail=record(await(await fetch("http://127.0.0.1:8025/api/v1/messages")).json());
   const match=rows(mail.messages).find(message=>message.Subject===rfqA.rfqNo);expect(match).toBeTruthy();
   const details=record(await(await fetch("http://127.0.0.1:8025/api/v1/message/"+match?.ID)).json());
   const attachment=rows(details.Attachments).find(item=>item.FileName===document.filename);expect(attachment).toBeTruthy();
   const actual=await fetch("http://127.0.0.1:8025/api/v1/message/"+match?.ID+"/part/"+attachment?.PartID);expect(actual.ok).toBe(true);expect(await actual.text()).toBe(document.content);
   expect(rows(details.To).some(item=>item.Address==="rfq-supplier-alpha@example.test")).toBe(true);
   rfqB=await send("/rfqs/"+rfqB.id+"/send","POST",{version:rfqB.version,contactId:contactB},201);
 });
 it("FR-M3 manual and mapped replies are atomic, versioned and editable only while Sent",async()=>{
   const line=rows(rfqA.lines).find(row=>row.boqLineId===firstLine)!;
   rfqA=await send("/rfqs/"+rfqA.id+"/reply","PATCH",{version:rfqA.version,lines:[{id:line.id,version:line.version,quotedPrice:"90",quotedCurrencyCode:"PHP",quotedLeadTimeDays:5,supplierNote:"Available"}]});
   const other=rows(rfqA.lines).find(row=>row.boqLineId===secondLine)!;
   const data={version:rfqA.version,text:"ID\tPrice\tCurrency\tLead\tNote\n"+other.id+"\t10\tPHP\t8\tSupplier note",mapping:{id:0,quotedPrice:1,quotedCurrencyCode:2,quotedLeadTimeDays:3,supplierNote:4},hasHeader:true};
   expect(rows((await send("/rfqs/"+rfqA.id+"/reply/preview","POST",data,201)).rows)).toHaveLength(1);
   await send("/rfqs/"+rfqA.id+"/reply/import","POST",{...data,text:data.text+"\n"+other.id+"\t11\tPHP\t9\tDuplicate"},400);
   expect((await getRfq(rfqA.id)).version).toBe(rfqA.version);
   rfqA=await send("/rfqs/"+rfqA.id+"/reply/import","POST",data,201);
   await send(boqEndpoint+"/fx","POST",{fromCurrencyCode:"SGD",toCurrencyCode:"PHP",rate:"40",effectiveDate:"2026-11-03",source:"RFQ synthetic FX"},201);
   const bLines=rows(rfqB.lines).map(row=>({id:row.id,version:row.version,quotedPrice:"2",quotedCurrencyCode:row.boqLineId===firstLine?"SGD":"SAR",quotedLeadTimeDays:7}));
   rfqB=await send("/rfqs/"+rfqB.id+"/reply","PATCH",{version:rfqB.version,lines:bLines});
   rfqA=await send("/rfqs/"+rfqA.id+"/finalize","POST",{version:rfqA.version},201);rfqB=await send("/rfqs/"+rfqB.id+"/finalize","POST",{version:rfqB.version},201);
   expect(rfqA.status).toBe("REPLIED");
   await send("/rfqs/"+rfqA.id+"/reply","PATCH",{version:rfqA.version,lines:[{id:line.id,version:line.version,quotedPrice:"1"}]},409);
 });
 it("FR-M4 and FR-L3 compare original currencies, missing FX, lowest offers and scorecards",async()=>{
   const comparison=await send("/rfqs/compare/"+leadId);expect(comparison.currencyCode).toBe("PHP");
   const offers=rows(comparison.offers);
   expect(offers.find(row=>row.rfqId===rfqB.id&&row.boqLineId===firstLine)).toMatchObject({lowest:true,convertedPrice:"80.00",quotedCurrencyCode:"SGD",quotedPrice:"2"});
   expect(offers.find(row=>row.rfqId===rfqB.id&&row.boqLineId===secondLine)).toMatchObject({lowest:false,convertedPrice:null,quotedCurrencyCode:"SAR"});
   const scores=await send("/rfqs/scorecards");const a=(scores as unknown as Data[]).find(row=>row.supplierId===supplierA);
   expect(a).toMatchObject({sent:1,replied:1,replyRate:100,comparableOffers:2,lowestOffers:1,competitiveness:50});
 });
 it("FR-M5/K5 applies chosen prices through BOQ revisions, preserves unselected lines and syncs supplier history",async()=>{
   const boq=await send(boqEndpoint);const choice=rows(rfqB.lines).find(row=>row.boqLineId===firstLine)!;
   const result=await send("/rfqs/"+rfqB.id+"/apply","POST",{version:rfqB.version,leadVersion:boq.version,lineIds:[choice.id],syncCatalog:true},201);
   expect(result.updated).toBe(1);expect(rows(result.skipped)).toHaveLength(1);
   const workspace=record(result.workspace);const saved=rows(workspace.lines).find(row=>row.id===firstLine);
   expect(saved).toMatchObject({buyingPrice:"2",buyingCurrencyCode:"SGD",sellingTotal:"108.00",stalePrice:false});
   expect(rows(workspace.lines).find(row=>row.id===secondLine)?.buyingPrice).toBeNull();
   const mapping=await db.prisma.supplierProduct.findUniqueOrThrow({where:{supplierId_productId:{supplierId:supplierB,productId}}});
   expect(mapping.lastPrice?.toString()).toBe("2");expect(mapping.currencyCode).toBe("SGD");expect(mapping.priceDate).toBeTruthy();
   expect(await db.prisma.auditLog.count({where:{entityType:"boq_revision",entityId:leadId}})).toBe(4);
   expect((await getRfq(rfqB.id)).status).toBe("APPLIED");
   await send("/rfqs/"+rfqA.id+"/apply","POST",{version:rfqA.version,leadVersion:workspace.version,lineIds:[rows(rfqA.lines).find(row=>row.boqLineId===firstLine)?.id],syncCatalog:false},409);
   expect((await getRfq(rfqA.id)).status).toBe("REPLIED");
   await send("/rfqs/"+rfqA.id+"/cancel","POST",{version:rfqA.version},201);
 });
 it("FR-K1 native PDF datasheets are scanned, versioned, scoped and downloaded byte-for-byte",async()=>{
   const pdf=pdfFixture();
   async function upload(version:number,bytes:Buffer,status:number){const body=new FormData();body.append("datasheet",new Blob([new Uint8Array(bytes)],{type:"application/pdf"}),"catalog.pdf");const response=await fetch(base+"/products/"+productId+"/datasheets/"+version,{method:"POST",headers:{"x-actor-id":admin},body});const result:unknown=await response.json();expect(response.status,JSON.stringify(result)).toBe(status);return record(result);}
   const product=await db.prisma.product.findUniqueOrThrow({where:{id:productId}});
   const uploaded=await upload(product.version,pdf,201);expect(uploaded).toMatchObject({filename:"catalog.pdf",fileVersion:1,current:true,checksum:createHash("sha256").update(pdf).digest("hex")});
   await upload(product.version,pdf,409);
   const next=await upload(product.version+1,pdf,201);expect(next.fileVersion).toBe(2);
   await upload(product.version+2,Buffer.concat([pdf,Buffer.from("PLPDE_CI_SCAN_MARKER")]),400);
   const list=await send("/products/"+productId+"/datasheets","GET",undefined,200,engineer);expect((list as unknown as Data[]).map(row=>[row.fileVersion,row.current])).toEqual([[2,true],[1,false]]);
   const signed=await send("/products/"+productId+"/datasheets/"+uploaded.id+"/download","GET",undefined,200,engineer);
   expect(Buffer.from(await(await fetch(String(signed.url))).arrayBuffer())).toEqual(pdf);
   await send("/products/"+otherProductId+"/datasheets/"+uploaded.id+"/download","GET",undefined,404,engineer);
   const stored=await db.prisma.product.findUniqueOrThrow({where:{id:productId}});expect(stored.datasheetFileId).toBe(next.fileId);
 });
});
