import { createHash,randomUUID } from "node:crypto";
import { BadRequestException,ConflictException,Injectable,Logger,NotFoundException } from "@nestjs/common";
import type { Prisma } from "@plpde/database";
import { DatabaseService } from "../../database/database.module.js";
import { resolveActor,writeAudit } from "../lead-management/shared.js";
import { PhotoScanner } from "../engineering/photo-scanner.js";
import { SitePhotoStorage } from "../engineering/site-photo-storage.js";
import type { PhotoUpload } from "../engineering/site-photos.service.js";
import { extractDocumentText } from "./document-text.js";

export const documentLimit=5*1024*1024;
const kinds=["DATASHEET","DRAWING","QUOTATION","PHOTO","CORRESPONDENCE","OTHER"] as const;
type AttachmentKind=typeof kinds[number];
const types=["lead","client","supplier","product","post"] as const;
type Owner=typeof types[number];
const include={file:{select:{id:true,originalName:true,mimeType:true,sizeBytes:true,checksum:true,scannedAt:true,storageKey:true,extractedText:true}}} satisfies Prisma.AttachmentInclude;
type Row=Prisma.AttachmentGetPayload<{include:typeof include}>;
function metadata(row:Row){
 return {id:row.id,fileId:row.fileId,category:row.kind,filename:row.file.originalName,mimeType:row.file.mimeType,sizeBytes:Number(row.file.sizeBytes),checksum:row.file.checksum,scannedAt:row.file.scannedAt,fileVersion:row.fileVersion,createdAt:row.createdAt,contentIndexed:row.file.extractedText!==null};
}
function validate(file?:PhotoUpload){
 if(!file||!Buffer.isBuffer(file.buffer)||file.size!==file.buffer.length||file.size<8||file.size>documentLimit)throw new BadRequestException("Select a supported file up to 5 MiB.");
 const filename=[...file.originalname.replace(/[\\/]/g,"_")].filter(c=>c.charCodeAt(0)>=32&&c.charCodeAt(0)!==127).join("").trim().slice(0,255);
 const signature=file.buffer.subarray(0,8).toString("hex");
 const pdf=file.mimetype==="application/pdf"&&/\.pdf$/i.test(filename)&&file.buffer.toString("ascii",0,5)==="%PDF-";
 const office=signature.startsWith("504b0304")&&(file.mimetype==="application/vnd.openxmlformats-officedocument.wordprocessingml.document"&&/\.docx$/i.test(filename)||file.mimetype==="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"&&/\.xlsx$/i.test(filename));
 const image=file.mimetype==="image/png"&&/\.png$/i.test(filename)&&signature==="89504e470d0a1a0a"||file.mimetype==="image/jpeg"&&/\.jpe?g$/i.test(filename)&&signature.startsWith("ffd8ff");
 if(!pdf&&!office&&!image)throw new BadRequestException("Select PDF, DOCX, XLSX, PNG or JPEG with matching file signature.");
 return {filename,mimeType:file.mimetype,bytes:file.buffer,checksum:createHash("sha256").update(file.buffer).digest("hex")};
}
@Injectable()
export class DocumentLibraryService{
 private readonly logger=new Logger(DocumentLibraryService.name);
 constructor(private readonly database:DatabaseService,private readonly storage:SitePhotoStorage,private readonly scanner:PhotoScanner){}
 private async owner(tx:Prisma.TransactionClient,type:string,id:string){
  if(!types.includes(type as Owner))throw new BadRequestException("Unknown library entity.");
  const where={id,archivedAt:null},select={id:true};
  const row=type==="lead"?await tx.lead.findFirst({where,select}):type==="client"?await tx.client.findFirst({where,select}):type==="supplier"?await tx.supplier.findFirst({where,select}):type==="product"?await tx.product.findFirst({where,select}):await tx.post.findFirst({where:{...where,lead:{archivedAt:null}},select});
  if(!row)throw new NotFoundException("Document library owner unavailable.");
  return "library_"+type;
 }
 private where(ownerType:string,ownerId:string){return {ownerType,ownerId,archivedAt:null,file:{status:"READY" as const,archivedAt:null,scannedAt:{not:null}}};}
 async list(type:string,id:string,actorId?:string,query?:string){
  const tx=this.database.prisma;await resolveActor(tx,actorId);const ownerType=await this.owner(tx,type,id);
  const rows=await tx.attachment.findMany({where:this.where(ownerType,id),include,orderBy:[{fileVersion:"desc"},{createdAt:"desc"}]});
  const search=query?.normalize("NFC").toLocaleLowerCase().trim()??"";
  return rows.filter(row=>!search||(row.file.originalName+" "+row.kind+" "+(row.file.extractedText??"")).normalize("NFC").toLocaleLowerCase().includes(search)).map(metadata);
 }
 async upload(type:string,id:string,kind:string,expectedVersion:number,file:PhotoUpload|undefined,actorId?:string){
  if(!kinds.includes(kind as AttachmentKind)||!Number.isInteger(expectedVersion)||expectedVersion<0)throw new BadRequestException("Invalid category or document version.");
  const document=validate(file),tx=this.database.prisma;await resolveActor(tx,actorId);const ownerType=await this.owner(tx,type,id);
  await this.scanner.scan(document.bytes);
  const extractedText=await extractDocumentText(document.bytes,document.mimeType);
  const key=ownerType+"/"+id+"/"+randomUUID(),scannedAt=new Date();
  try{
   await this.storage.put(key,document.bytes,document.mimeType);
   return await tx.$transaction(async transaction=>{
    const actor=await resolveActor(transaction,actorId);await this.owner(transaction,type,id);
    // Each owner/category/filename is an explicit document series; serialize concurrent replacements.
    const series=ownerType+":"+id+":"+kind+":"+document.filename;
    await transaction.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${series})::bigint)::text AS locked`;
    const latest=await transaction.attachment.findFirst({where:{...this.where(ownerType,id),kind:kind as AttachmentKind,file:{originalName:document.filename,status:"READY",archivedAt:null,scannedAt:{not:null}}},orderBy:{fileVersion:"desc"}});
    if((latest?.fileVersion??0)!==expectedVersion)throw new ConflictException("Document version changed. Select the current version before uploading.");
    const saved=await transaction.storedFile.create({data:{storageKey:key,originalName:document.filename,mimeType:document.mimeType,sizeBytes:BigInt(document.bytes.length),checksum:document.checksum,extractedText,status:"READY",scannedAt,uploadedById:actor,createdById:actor,updatedById:actor}});
    const row=await transaction.attachment.create({data:{ownerType,ownerId:id,fileId:saved.id,kind:kind as AttachmentKind,fileVersion:expectedVersion+1,uploadedById:actor,createdById:actor,updatedById:actor},include});
    await writeAudit(transaction,{actorId:actor,action:"collaboration.document.uploaded",entityType:"attachment",entityId:row.id,diff:{ownerType,ownerId:id,fileVersion:row.fileVersion,checksum:document.checksum}});
    return metadata(row);
   });
  }catch(error){
   try{if(!await tx.storedFile.findUnique({where:{storageKey:key},select:{id:true}}))await this.storage.remove(key);}
   catch{this.logger.error("Document object reconciliation required for "+key);}
   throw error;
  }
 }
 async download(type:string,id:string,attachmentId:string,preview:boolean,actorId?:string){
  const tx=this.database.prisma;await resolveActor(tx,actorId);const ownerType=await this.owner(tx,type,id);
  const row=await tx.attachment.findFirst({where:{...this.where(ownerType,id),id:attachmentId},include});
  if(!row)throw new NotFoundException("Document unavailable for this entity.");
  const inline=preview&&["application/pdf","image/png","image/jpeg"].includes(row.file.mimeType);
  if(preview&&!inline)throw new BadRequestException("Preview is available for PDF and images.");
  return {url:this.storage.downloadUrl(row.file.storageKey,row.file.originalName,inline),expiresInSeconds:300};
 }
 async matches(postId:string,actorId?:string){
  const tx=this.database.prisma;await resolveActor(tx,actorId);await this.owner(tx,"post",postId);
  const post=await tx.post.findUniqueOrThrow({where:{id:postId},select:{body:true}});
  const products=await tx.product.findMany({where:{archivedAt:null,isActive:true},select:{id:true,partNo:true,brand:true,description:true,datasheetFileId:true}});
  const text=post.body.toLocaleLowerCase();
  return products.filter(product=>product.datasheetFileId&&product.partNo.trim()&&text.includes(product.partNo.toLocaleLowerCase())).map(({id,partNo,brand,description})=>({id,partNo,brand,description}));
 }
 async associate(postId:string,productId:string,actorId?:string){
  return this.database.prisma.$transaction(async tx=>{
   const actor=await resolveActor(tx,actorId),ownerType=await this.owner(tx,"post",postId);
   await tx.$queryRaw`SELECT id FROM "posts" WHERE id=${postId}::uuid FOR UPDATE`;
   const product=await tx.product.findFirst({where:{id:productId,archivedAt:null,isActive:true},select:{datasheetFileId:true}});
   if(!product?.datasheetFileId)throw new BadRequestException("Product has no current datasheet.");
   const file=await tx.storedFile.findFirst({where:{id:product.datasheetFileId,status:"READY",scannedAt:{not:null},archivedAt:null}});
   if(!file)throw new NotFoundException("Scanned datasheet unavailable.");
   const series=ownerType+":"+postId+":DATASHEET:"+file.originalName;
   await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${series})::bigint)::text AS locked`;
   const existing=await tx.attachment.findFirst({where:{ownerType,ownerId:postId,fileId:file.id,archivedAt:null},include});
   if(existing)return metadata(existing);
   const version=((await tx.attachment.aggregate({where:{ownerType,ownerId:postId,kind:"DATASHEET",file:{originalName:file.originalName}},_max:{fileVersion:true}}))._max.fileVersion??0)+1;
   const row=await tx.attachment.create({data:{ownerType,ownerId:postId,fileId:file.id,kind:"DATASHEET",fileVersion:version,uploadedById:actor,createdById:actor,updatedById:actor},include});
   await writeAudit(tx,{actorId:actor,action:"collaboration.datasheet.associated",entityType:"attachment",entityId:row.id,diff:{postId,productId,fileId:file.id}});
   return metadata(row);
  });
 }
}
