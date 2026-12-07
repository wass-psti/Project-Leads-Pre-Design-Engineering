import { createHash,randomUUID } from "node:crypto";
import { BadRequestException,ConflictException,Injectable,Logger,NotFoundException } from "@nestjs/common";
import type { Prisma } from "@plpde/database";
import { DatabaseService } from "../../database/database.module.js";
import { resolveActor,writeAudit } from "../lead-management/shared.js";
import { SitePhotoStorage } from "../engineering/site-photo-storage.js";
import { PhotoScanner } from "../engineering/photo-scanner.js";
import type { PhotoUpload } from "../engineering/site-photos.service.js";
import type { TenderDto,UpdateTenderDto } from "./tender.dto.js";

export const tenderFileLimit=5*1024*1024;
const fileInclude={file:{select:{id:true,originalName:true,mimeType:true,sizeBytes:true,checksum:true,scannedAt:true,storageKey:true,status:true}}} satisfies Prisma.AttachmentInclude;
type File=Prisma.AttachmentGetPayload<{include:typeof fileInclude}>;
function metadata(row:File,current:string|null){
 return {id:row.id,fileId:row.fileId,filename:row.file.originalName,mimeType:row.file.mimeType,sizeBytes:Number(row.file.sizeBytes),checksum:row.file.checksum,scannedAt:row.file.scannedAt,fileVersion:row.fileVersion,current:row.fileId===current};
}
function validatedFile(file?:PhotoUpload){
 if(!file||!Buffer.isBuffer(file.buffer)||file.size!==file.buffer.length||file.size<12||file.size>tenderFileLimit)throw new BadRequestException("Select a document up to 5 MiB.");
 const filename=[...file.originalname.replace(/[\\/]/g,"_")].filter(character=>character.charCodeAt(0)>=32&&character.charCodeAt(0)!==127).join("").trim().slice(0,255);
 const pdf=file.mimetype==="application/pdf"&&file.buffer.toString("ascii",0,5)==="%PDF-"&&/\.pdf$/i.test(filename);
 const office=(file.mimetype==="application/vnd.openxmlformats-officedocument.wordprocessingml.document"&&/\.docx$/i.test(filename)||file.mimetype==="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"&&/\.xlsx$/i.test(filename))&&file.buffer.subarray(0,4).equals(Buffer.from([0x50,0x4b,3,4]));
 if(!pdf&&!office)throw new BadRequestException("Select a PDF, DOCX or XLSX document with a matching file signature.");
 return {bytes:file.buffer,filename,mimeType:file.mimetype,checksum:createHash("sha256").update(file.buffer).digest("hex")};
}
@Injectable()
export class TenderService{
 private readonly logger=new Logger(TenderService.name);
 constructor(private readonly database:DatabaseService,private readonly scanner:PhotoScanner,private readonly storage:SitePhotoStorage){}
 private async lead(tx:Prisma.TransactionClient,leadId:string){
  if(!await tx.lead.findFirst({where:{id:leadId,archivedAt:null},select:{id:true}}))throw new NotFoundException("Lead not found.");
 }
 private async tender(tx:Prisma.TransactionClient,leadId:string,id:string){
  const row=await tx.preBidSubmission.findFirst({where:{id,leadId,archivedAt:null}});
  if(!row)throw new NotFoundException("Tender record unavailable.");
  return row;
 }
 private fileWhere(id:string){return {ownerType:"pre_bid",ownerId:id,kind:"OTHER" as const,archivedAt:null,file:{status:"READY" as const,archivedAt:null,scannedAt:{not:null}}};}
 private fields(input:TenderDto,before?:{submittedAt:Date|null}){
  const submittedAt=input.submittedAt===undefined?before?.submittedAt??null:input.submittedAt?new Date(input.submittedAt):null;
  if(input.status!=="PREPARING"&&!submittedAt)throw new BadRequestException("Record the actual submission date for a submitted or decided tender.");
  return {deadline:input.deadline?new Date(input.deadline):null,status:input.status,bidBondStatus:input.bidBondStatus?.trim()||null,notes:input.notes??null,submittedAt};
 }
 async list(leadId:string,actorId?:string){
  const tx=this.database.prisma;await resolveActor(tx,actorId);await this.lead(tx,leadId);
  const rows=await tx.preBidSubmission.findMany({where:{leadId,archivedAt:null},orderBy:[{deadline:"asc"},{createdAt:"desc"}]});
  const attachments=await tx.attachment.findMany({where:{ownerType:"pre_bid",ownerId:{in:rows.map(row=>row.id)},kind:"OTHER",archivedAt:null,file:{status:"READY",archivedAt:null,scannedAt:{not:null}}},include:fileInclude,orderBy:{fileVersion:"desc"}});
  return rows.map(row=>({...row,overdue:row.status==="PREPARING"&&row.deadline!==null&&row.deadline.getTime()<Date.now(),documents:attachments.filter(file=>file.ownerId===row.id).map(file=>metadata(file,row.documentFileId))}));
 }
 async create(leadId:string,input:TenderDto,actorId?:string){
  return this.database.prisma.$transaction(async tx=>{
   const actor=await resolveActor(tx,actorId);await this.lead(tx,leadId);
   const row=await tx.preBidSubmission.create({data:{leadId,...this.fields(input),createdById:actor,updatedById:actor}});
   await writeAudit(tx,{actorId:actor,action:"tender.created",entityType:"pre_bid",entityId:row.id,diff:{leadId,status:row.status}});
   return row;
  });
 }
 async update(leadId:string,id:string,input:UpdateTenderDto,actorId?:string){
  return this.database.prisma.$transaction(async tx=>{
   const actor=await resolveActor(tx,actorId);await this.lead(tx,leadId);const before=await this.tender(tx,leadId,id);
   const changed=await tx.preBidSubmission.updateMany({where:{id,leadId,version:input.version,archivedAt:null},data:{...this.fields(input,before),version:{increment:1},updatedById:actor}});
   if(!changed.count)throw new ConflictException("Tender changed. Reload before saving.");
   const row=await this.tender(tx,leadId,id);
   await writeAudit(tx,{actorId:actor,action:"tender.updated",entityType:"pre_bid",entityId:id,diff:{beforeStatus:before.status,afterStatus:row.status,deadline:row.deadline?.toISOString()??null,bidBondStatus:row.bidBondStatus,submittedAt:row.submittedAt?.toISOString()??null}});
   return row;
  });
 }
 async upload(leadId:string,id:string,version:number,file:PhotoUpload|undefined,actorId?:string){
  if(!Number.isInteger(version)||version<1)throw new BadRequestException("Invalid tender version.");
  const document=validatedFile(file),tx=this.database.prisma;await resolveActor(tx,actorId);await this.lead(tx,leadId);
  if((await this.tender(tx,leadId,id)).version!==version)throw new ConflictException("Tender changed. Reload before upload.");
  await this.scanner.scan(document.bytes);const scannedAt=new Date(),key="tender-documents/"+id+"/"+randomUUID();
  await this.storage.put(key,document.bytes,document.mimeType);
  try{
   return await tx.$transaction(async transaction=>{
    const actor=await resolveActor(transaction,actorId);
    const changed=await transaction.preBidSubmission.updateMany({where:{id,leadId,version,archivedAt:null},data:{version:{increment:1},updatedById:actor}});
    if(!changed.count)throw new ConflictException("Tender changed. Reload before upload.");
    const fileVersion=((await transaction.attachment.aggregate({where:{ownerType:"pre_bid",ownerId:id,kind:"OTHER"},_max:{fileVersion:true}}))._max.fileVersion??0)+1;
    const saved=await transaction.storedFile.create({data:{storageKey:key,originalName:document.filename,mimeType:document.mimeType,sizeBytes:BigInt(document.bytes.length),checksum:document.checksum,status:"READY",scannedAt,uploadedById:actor,createdById:actor,updatedById:actor}});
    const row=await transaction.attachment.create({data:{ownerType:"pre_bid",ownerId:id,fileId:saved.id,kind:"OTHER",fileVersion,uploadedById:actor,createdById:actor,updatedById:actor},include:fileInclude});
    await transaction.preBidSubmission.update({where:{id},data:{documentFileId:saved.id}});
    await writeAudit(transaction,{actorId:actor,action:"tender.document.uploaded",entityType:"pre_bid",entityId:id,diff:{fileId:saved.id,attachmentId:row.id,fileVersion,checksum:document.checksum}});
    return metadata(row,saved.id);
   });
  }catch(error){
   try{if(!await tx.storedFile.findUnique({where:{storageKey:key},select:{id:true}}))await this.storage.remove(key);}
   catch{this.logger.error("Tender object reconciliation required for "+key);}
   throw error;
  }
 }
 async download(leadId:string,id:string,attachmentId:string,actorId?:string){
  const tx=this.database.prisma;await resolveActor(tx,actorId);await this.lead(tx,leadId);await this.tender(tx,leadId,id);
  const row=await tx.attachment.findFirst({where:{...this.fileWhere(id),id:attachmentId},include:fileInclude});
  if(!row)throw new NotFoundException("Tender document unavailable.");
  return {url:this.storage.downloadUrl(row.file.storageKey,row.file.originalName),expiresInSeconds:300};
 }
}
