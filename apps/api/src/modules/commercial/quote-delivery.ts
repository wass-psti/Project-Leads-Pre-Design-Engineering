import { createHash,randomUUID } from "node:crypto";
import { BadRequestException, Injectable, Logger, NotFoundException, ServiceUnavailableException } from "@nestjs/common";
import type { Prisma } from "@plpde/database";
import { DatabaseService } from "../../database/database.module.js";
import { SitePhotoStorage } from "../engineering/site-photo-storage.js";
import { PhotoScanner } from "../engineering/photo-scanner.js";
import { renderQuotation } from "./quote-document.js";
import type { CustomerContent } from "./quote-document.js";

type File={filename:string;mimeType:string;bytes:Buffer;key:string;checksum:string;scannedAt:Date};
const hash=(bytes:Buffer)=>createHash("sha256").update(bytes).digest("hex");
const mailbox="http://127.0.0.1:8025";
function testMailEnabled(){
 try{const db=new URL(process.env.DATABASE_URL??"");return process.env.CI==="true"&&process.env.PLPDE_SYNTHETIC_COSTING==="true"&&["localhost","127.0.0.1"].includes(db.hostname)&&db.pathname==="/plpde"&&process.env.RFQ_TEST_MAIL_URL===mailbox;}
 catch{return false;}
}
async function mailFetch(path:string,init?:RequestInit){
 let response:Response;
 try{response=await fetch(mailbox+path,{...init,signal:AbortSignal.timeout(5000),redirect:"error"});}
 catch{throw new ServiceUnavailableException("Disposable quotation mailbox could not be reached.");}
 if(!response.ok)throw new ServiceUnavailableException("Disposable quotation mailbox rejected the request.");
 return response;
}
@Injectable()
export class QuoteDelivery{
 private readonly logger=new Logger(QuoteDelivery.name);
 constructor(private readonly database:DatabaseService,private readonly scanner:PhotoScanner,private readonly storage:SitePhotoStorage){}
 assertRecipient(email:string){
  if(!testMailEnabled())throw new ServiceUnavailableException("Quotation email is not configured for this disposable environment.");
  if(!/^[^\s@]+@(?:[a-z0-9-]+\.)*example\.test$/i.test(email))throw new BadRequestException("Choose a synthetic example.test client email.");
 }
 async stage(id:string,reference:string,customer:CustomerContent,files:File[]){
  for(const format of ["pdf","docx"]){
   const file=await renderQuotation(reference,customer,format);
   if(file.bytes.length>5*1024*1024)throw new BadRequestException("Generated quotation exceeds the 5 MiB document limit.");
   await this.scanner.scan(file.bytes);
   const staged={...file,key:"quotes/"+id+"/"+randomUUID()+"."+format,checksum:hash(file.bytes),scannedAt:new Date()};
   files.push(staged);await this.storage.put(staged.key,staged.bytes,staged.mimeType);
  }
 }
 async persist(tx:Prisma.TransactionClient,id:string,files:File[],actor:string){
  let pdfId="";
  for(const file of files){
   const saved=await tx.storedFile.create({data:{storageKey:file.key,originalName:file.filename,mimeType:file.mimeType,sizeBytes:BigInt(file.bytes.length),checksum:file.checksum,status:"READY",scannedAt:file.scannedAt,uploadedById:actor,createdById:actor,updatedById:actor}});
   await tx.attachment.create({data:{ownerType:"quote",ownerId:id,fileId:saved.id,kind:"QUOTATION",fileVersion:1,uploadedById:actor,createdById:actor,updatedById:actor}});
   if(file.mimeType==="application/pdf")pdfId=saved.id;
  }
  if(!pdfId)throw new Error("No quotation PDF generated.");
  return pdfId;
 }
 async cleanup(files:File[]){
  for(const file of files){
   try{if(!await this.database.prisma.storedFile.findUnique({where:{storageKey:file.key},select:{id:true}}))await this.storage.remove(file.key);}
   catch{this.logger.error("Quotation object reconciliation required for "+file.key);}
  }
 }
 async deliver(email:string,reference:string,files:File[]){
  this.assertRecipient(email);
  const pdf=files.find(file=>file.mimeType==="application/pdf");
  if(!pdf)throw new Error("No quotation PDF generated.");
  await mailFetch("/api/v1/send",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({From:{Name:"PLPDE test quotations",Email:"quotations@example.test"},To:[{Email:email}],Subject:reference,Text:"Please find attached quotation "+reference+".",Attachments:[{Filename:pdf.filename,ContentType:pdf.mimeType,Content:pdf.bytes.toString("base64")}]})});
  const inbox=await (await mailFetch("/api/v1/messages?limit=100")).json() as {messages:{ID:string;Subject:string}[]};
  for(const message of inbox.messages.filter(item=>item.Subject===reference)){
   const details=await (await mailFetch("/api/v1/message/"+encodeURIComponent(message.ID))).json() as {To:{Address:string}[];Attachments:{FileName:string;PartID:string}[]};
   if(!details.To.some(item=>item.Address.toLowerCase()===email.toLowerCase()))continue;
   const attachment=details.Attachments.find(item=>item.FileName===pdf.filename);
   if(!attachment)continue;
   const bytes=Buffer.from(await (await mailFetch("/api/v1/message/"+encodeURIComponent(message.ID)+"/part/"+encodeURIComponent(attachment.PartID))).arrayBuffer());
   if(hash(bytes)===pdf.checksum)return {messageId:message.ID,recipient:email,filename:pdf.filename,checksum:pdf.checksum,delivery:"CAPTURED_BY_DISPOSABLE_MAILBOX"};
  }
  throw new ServiceUnavailableException("Quotation attachment could not be verified in the disposable mailbox.");
 }
 async download(quoteId:string,format:string){
  if(!["pdf","docx"].includes(format))throw new BadRequestException("Select PDF or DOCX.");
  const mimeType=format==="pdf"?"application/pdf":"application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  const row=await this.database.prisma.attachment.findFirst({where:{ownerType:"quote",ownerId:quoteId,kind:"QUOTATION",archivedAt:null,file:{mimeType,status:"READY",scannedAt:{not:null},archivedAt:null}},include:{file:true}});
  if(!row)throw new NotFoundException("Original issued quotation document is unavailable.");
  return {filename:row.file.originalName,mimeType,url:this.storage.downloadUrl(row.file.storageKey,row.file.originalName),checksum:row.file.checksum,expiresInSeconds:300};
 }
}
export type StagedQuoteFiles=File[];
