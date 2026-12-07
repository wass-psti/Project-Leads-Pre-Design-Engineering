import { createHash,randomUUID } from "node:crypto";
import { BadRequestException,ConflictException,Injectable,Logger,NotFoundException } from "@nestjs/common";
import type { Prisma } from "@plpde/database";
import { DatabaseService } from "../../database/database.module.js";
import { resolveActor,writeAudit } from "../lead-management/shared.js";
import { SitePhotoStorage } from "../engineering/site-photo-storage.js";
import { PhotoScanner } from "../engineering/photo-scanner.js";
import type { PhotoUpload } from "../engineering/site-photos.service.js";

export const datasheetLimit=5*1024*1024;
export function validateDatasheet(file?:PhotoUpload){
 if(!file||!Buffer.isBuffer(file.buffer)||file.size!==file.buffer.length||file.size<12||file.size>datasheetLimit||file.mimetype!=="application/pdf"||file.buffer.toString("ascii",0,5)!=="%PDF-")throw new BadRequestException("Select a PDF datasheet up to 5 MiB.");
 const filename=[...file.originalname.replace(/[\\/]/g,"_")].filter(character=>character.charCodeAt(0)>=32&&character.charCodeAt(0)!==127).join("").trim().slice(0,255);
 if(!filename)throw new BadRequestException("Datasheet filename required.");
 return {bytes:file.buffer,filename,checksum:createHash("sha256").update(file.buffer).digest("hex")};
}
const fileInclude={file:{select:{id:true,originalName:true,mimeType:true,sizeBytes:true,checksum:true,status:true,scannedAt:true,storageKey:true}}} satisfies Prisma.AttachmentInclude;
type Attachment=Prisma.AttachmentGetPayload<{include:typeof fileInclude}>;
function metadata(row:Attachment,current:string|null){
 return {id:row.id,fileId:row.file.id,filename:row.file.originalName,mimeType:row.file.mimeType,sizeBytes:Number(row.file.sizeBytes),checksum:row.file.checksum,scannedAt:row.file.scannedAt,fileVersion:row.fileVersion,current:row.file.id===current};
}
@Injectable()
export class DatasheetService{
 private readonly logger=new Logger(DatasheetService.name);
 constructor(private readonly database:DatabaseService,private readonly scanner:PhotoScanner,private readonly storage:SitePhotoStorage){}
 private async product(tx:Prisma.TransactionClient,id:string){
  const row=await tx.product.findFirst({where:{id,archivedAt:null,isActive:true},select:{id:true,version:true,datasheetFileId:true}});
  if(!row)throw new NotFoundException("Product unavailable.");
  return row;
 }
 private where(id:string){return {ownerType:"product",ownerId:id,kind:"DATASHEET" as const,archivedAt:null,file:{status:"READY" as const,archivedAt:null,scannedAt:{not:null}}};}
 async list(id:string,actorId?:string){
  const tx=this.database.prisma;await resolveActor(tx,actorId);const product=await this.product(tx,id);
  const rows=await tx.attachment.findMany({where:this.where(id),include:fileInclude,orderBy:{fileVersion:"desc"}});
  return rows.map(row=>metadata(row,product.datasheetFileId));
 }
 async upload(id:string,version:number,file:PhotoUpload|undefined,actorId?:string){
  if(!Number.isInteger(version)||version<1)throw new BadRequestException("Invalid product version.");
  const photo=validateDatasheet(file),tx=this.database.prisma;await resolveActor(tx,actorId);
  if((await this.product(tx,id)).version!==version)throw new ConflictException("Product changed. Reload before uploading.");
  await this.scanner.scan(photo.bytes);const scannedAt=new Date(),key="product-datasheets/"+id+"/"+randomUUID();
  await this.storage.put(key,photo.bytes,"application/pdf");
  try{
   return await tx.$transaction(async transaction=>{
    const actor=await resolveActor(transaction,actorId);
    const claimed=await transaction.product.updateMany({where:{id,version,archivedAt:null,isActive:true},data:{version:{increment:1},updatedById:actor}});
    if(!claimed.count)throw new ConflictException("Product changed. Reload before uploading.");
    const fileVersion=((await transaction.attachment.aggregate({where:{ownerType:"product",ownerId:id,kind:"DATASHEET"},_max:{fileVersion:true}}))._max.fileVersion??0)+1;
    const saved=await transaction.storedFile.create({data:{storageKey:key,originalName:photo.filename,mimeType:"application/pdf",sizeBytes:BigInt(photo.bytes.length),checksum:photo.checksum,status:"READY",scannedAt,uploadedById:actor,createdById:actor,updatedById:actor}});
    const row=await transaction.attachment.create({data:{ownerType:"product",ownerId:id,fileId:saved.id,kind:"DATASHEET",fileVersion,uploadedById:actor,createdById:actor,updatedById:actor},include:fileInclude});
    await transaction.product.update({where:{id},data:{datasheetFileId:saved.id}});
    await writeAudit(transaction,{actorId:actor,action:"catalog.datasheet.uploaded",entityType:"product",entityId:id,diff:{attachmentId:row.id,fileId:saved.id,fileVersion,checksum:photo.checksum}});
    return metadata(row,saved.id);
   });
  }catch(error){
   try{if(!await tx.storedFile.findUnique({where:{storageKey:key},select:{id:true}}))await this.storage.remove(key);}
   catch{this.logger.error("Datasheet object reconciliation required for "+key);}
   throw error;
  }
 }
 async download(id:string,attachmentId:string,actorId?:string){
  const tx=this.database.prisma;await resolveActor(tx,actorId);await this.product(tx,id);
  const row=await tx.attachment.findFirst({where:{...this.where(id),id:attachmentId},include:fileInclude});
  if(!row)throw new NotFoundException("Datasheet unavailable.");
  return {url:this.storage.downloadUrl(row.file.storageKey,row.file.originalName),expiresInSeconds:300};
 }
}
