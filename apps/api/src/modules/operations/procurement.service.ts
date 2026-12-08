import { createHash, randomUUID } from "node:crypto";
import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from "@nestjs/common";
import type { Prisma } from "@plpde/database";
import { projectProcurement, reconcileProcurement } from "@plpde/domain";
import type { ProcurementModel } from "@plpde/domain";
import { DatabaseService } from "../../database/database.module.js";
import { SitePhotoStorage } from "../engineering/site-photo-storage.js";
import { PhotoScanner } from "../engineering/photo-scanner.js";
import { writeAudit } from "../lead-management/shared.js";
import { renderProcurement } from "./procurement-document.js";

type Format="pdf"|"xlsx";
type Variant="public"|"commercial";
type ManifestFile={fileId:string;variant:Variant;format:Format;checksum:string};
type StagedFile=Awaited<ReturnType<typeof renderProcurement>>&{key:string;checksum:string;scannedAt:Date;variant:Variant;format:Format};
export type StagedProcurementFiles=StagedFile[];
type Manifest={schemaVersion:1;generatedAt:string;sourceHash:string;quoteId:string;poId:string;files:ManifestFile[];model:ProcurementModel};
const hash=(value:Buffer|string)=>createHash("sha256").update(value).digest("hex");
const json=(value:unknown)=>JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
const formats:Format[]=["pdf","xlsx"];
const variants:Variant[]=["public","commercial"];
const owner=(variant:Variant)=>"procurement_"+variant;
const mime=(format:Format)=>format==="pdf"?"application/pdf":"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const scanReady={status:"READY" as const,archivedAt:null,scannedAt:{not:null}};

@Injectable()
export class ProcurementService {
  private readonly logger=new Logger(ProcurementService.name);
  constructor(private readonly database:DatabaseService,private readonly scanner:PhotoScanner,private readonly storage:SitePhotoStorage){}

  private async prepare(tx:Prisma.TransactionClient,leadId:string){
    const [handover,orders,boq]=await Promise.all([
      tx.handover.findFirst({where:{leadId,archivedAt:null},include:{checklistItems:{where:{archivedAt:null,definition:{isActive:true,archivedAt:null}},include:{definition:true}}}}),
      tx.purchaseOrder.findMany({where:{leadId,archivedAt:null},include:{quote:{include:{lines:{where:{archivedAt:null}}}}}}),
      tx.boqLine.findMany({where:{leadId,archivedAt:null},include:{unit:true,supplier:true},orderBy:[{position:"asc"},{id:"asc"}]})
    ]);
    const blockers:string[]=[];
    const po=orders.length===1?orders[0]:undefined;
    const quote=po?.quote;
    if(!po||!quote||quote.leadId!==leadId||quote.status!=="ACCEPTED"||quote.archivedAt||!quote.sentAt){
      blockers.push("Register a purchase order linked to an accepted quotation.");
    }
    const scope=handover?.checklistItems.find(item=>item.definition.key==="scope_boq_approved"&&item.isComplete);
    if(!scope)blockers.push("Complete the scope and BOQ approval checklist item.");
    const review=handover?.checklistItems.find(item=>item.definition.key==="po_checked"&&item.isComplete);
    if(!review||!po?.verifiedAt||po.varianceVsQuote===null||(!po.varianceVsQuote.isZero()&&!po.note?.trim()))blockers.push("Complete purchase order verification.");
    const scan=po?.receivedFileId?await tx.attachment.findFirst({where:{ownerType:"library_lead",ownerId:leadId,fileId:po.receivedFileId,archivedAt:null,file:{...scanReady,mimeType:{in:["application/pdf","image/png","image/jpeg"]}}},select:{file:{select:{checksum:true}}}}):null;
    if(!scan?.file.checksum)blockers.push("Associate a scanned purchase order document.");
    let model:ProcurementModel|null=null;
    if(po&&quote&&quote.leadId===leadId&&quote.status==="ACCEPTED"&&!quote.archivedAt&&quote.sentAt){
      try{
        model=reconcileProcurement({id:quote.id,reference:quote.quoteNo+"-R"+quote.revision,currencyCode:quote.currencyCode,costTotal:quote.costTotal?.toString()??null,
          fxSnapshot:quote.fxSnapshot,customerSnapshot:quote.customerSnapshot,lines:quote.lines.map(line=>({boqLineId:line.boqLineId,description:line.description,quantity:line.quantity.toString(),unit:line.unit,note:line.note,unitCost:line.unitCost?.toString()??null}))},
          boq.map(line=>({id:line.id,version:line.version,position:line.position,description:line.description,partNo:line.modelPartNo,quantity:line.quantity.toString(),unit:line.unit.code,note:line.note,
            supplier:line.supplier?{id:line.supplier.id,name:line.supplier.name,active:line.supplier.status==="active"&&!line.supplier.archivedAt}:null,
            buyingPrice:line.buyingPrice?.toString()??null,buyingCurrencyCode:line.buyingCurrencyCode,priced:line.priceStatus==="PRICED"})));
      }catch{
        blockers.push("Current BOQ cannot be reconciled with the accepted quotation and its stored FX and budget. Review the approved content, prices and supplier assignments.");
      }
    }
    const sourceHash=po&&quote&&model?hash(JSON.stringify({model,quoteVersion:quote.version,fx:quote.fxSnapshot,
      po:{id:po.id,no:po.poNo,date:po.poDate,amount:po.amount.toString(),currency:po.currencyCode,file:po.receivedFileId,checksum:scan?.file.checksum??null,note:po.note,variance:po.varianceVsQuote?.toString()??null},
      scopeCompletedAt:scope?.completedAt??null,reviewedAt:po.verifiedAt})):null;
    return {handover,po,model,sourceHash,blockers};
  }

  private async current(tx:Prisma.TransactionClient,leadId:string){
    const prepared=await this.prepare(tx,leadId);
    const {handover,sourceHash,blockers}=prepared;
    const none={...prepared,generation:null,files:[] as {fileId:string;variant:Variant;format:Format;filename:string;checksum:string;storageKey:string}[]};
    if(!handover?.procurementListGeneratedAt||(!handover.completedAt&&(!sourceHash||blockers.length)))return none;
    const log=await tx.auditLog.findFirst({where:{entityType:"handover",entityId:handover.id,action:"handover.procurement.generated",archivedAt:null},orderBy:[{createdAt:"desc"},{id:"desc"}],include:{actor:{select:{name:true}}}});
    const manifest=log?.diff as unknown as Manifest|null|undefined;
    if(!manifest||manifest.schemaVersion!==1||manifest.generatedAt!==handover.procurementListGeneratedAt.toISOString()||(!handover.completedAt&&manifest.sourceHash!==sourceHash)||
        !Array.isArray(manifest.files)||manifest.files.length!==4||new Set(manifest.files.map(file=>file.variant+":"+file.format)).size!==4)return none;
    const attachments=await tx.attachment.findMany({where:{ownerId:handover.id,ownerType:{in:variants.map(owner)},fileId:{in:manifest.files.map(file=>file.fileId)},archivedAt:null,file:scanReady},include:{file:true}});
    const files=manifest.files.map(item=>{
      const row=attachments.find(candidate=>candidate.ownerType===owner(item.variant)&&candidate.fileId===item.fileId&&candidate.file.checksum===item.checksum&&candidate.file.mimeType===mime(item.format));
      return row?{fileId:item.fileId,variant:item.variant,format:item.format,filename:row.file.originalName,checksum:item.checksum,storageKey:row.file.storageKey}:null;
    });
    if(files.some(file=>!file))return none;
    return {...prepared,...(handover.completedAt?{model:manifest.model,sourceHash:manifest.sourceHash,blockers:[]}:{}),generation:{generatedAt:manifest.generatedAt,generatedBy:log?.actor?.name??null},files:files.filter(file=>file!==null)};
  }

  async status(tx:Prisma.TransactionClient,leadId:string,commercial:boolean){
    const state=await this.current(tx,leadId);
    const variant:Variant=commercial?"commercial":"public";
    return {canGenerate:!state.handover?.completedAt&&!!state.model&&!state.blockers.length&&!state.generation,
      blockers:state.blockers,preview:state.model?projectProcurement(state.model,commercial):null,
      generation:state.generation,documents:state.files.filter(file=>file.variant===variant).map(({format,filename,checksum})=>({format,filename,checksum}))};
  }

  // Internal conversion evidence; never serialize this commercial manifest to ordinary callers.
  async conversionEvidence(tx:Prisma.TransactionClient,leadId:string){
    const state=await this.current(tx,leadId);
    if(!state.generation||!state.model||!state.sourceHash||!state.po||state.files.length!==4)throw new ConflictException("Generate current procurement documents before handover.");
    return {quoteId:state.model.quoteId,poId:state.po.id,sourceHash:state.sourceHash,generatedAt:state.generation.generatedAt,
      boq:state.model.rows.map(row=>({id:row.sourceId,version:row.sourceVersion})),documents:state.files.map(({fileId,variant,format,checksum})=>({fileId,variant,format,checksum}))};
  }

  async generate(tx:Prisma.TransactionClient,leadId:string,handoverId:string,actor:string,confirmed:boolean,staged:StagedProcurementFiles){
    if(!confirmed)throw new BadRequestException("Confirm current supplier assignments before generating procurement documents.");
    const state=await this.current(tx,leadId);
    if(state.generation)throw new ConflictException("Procurement documents are already current.");
    if(state.blockers.length||!state.model||!state.po||!state.sourceHash||state.handover?.id!==handoverId)throw new BadRequestException({message:"Procurement is not ready.",missing:state.blockers});
    const model=state.model;
    // Generate all four artifacts before recording any checklist completion.
    for(const variant of variants){
      for(const format of formats){
        const document=await renderProcurement(model,variant==="commercial",format);
        if(document.bytes.length>5*1024*1024)throw new BadRequestException("Generated procurement document exceeds the 5 MiB limit.");
        await this.scanner.scan(document.bytes);
        const file={...document,variant,format,key:"procurement/"+handoverId+"/"+randomUUID()+"."+format,checksum:hash(document.bytes),scannedAt:new Date()};
        staged.push(file);
        await this.storage.put(file.key,file.bytes,file.mimeType);
      }
    }
    // Supplier records and PO attachments may change independently of the lead
    // version. Reconcile again before committing the generated evidence.
    const latest=await this.prepare(tx,leadId);
    if(latest.sourceHash!==state.sourceHash||latest.blockers.length)throw new ConflictException("Procurement source changed during generation. Reload and reconcile.");
    const files:ManifestFile[]=[];
    for(const file of staged){
      const saved=await tx.storedFile.create({data:{storageKey:file.key,originalName:file.filename,mimeType:file.mimeType,sizeBytes:BigInt(file.bytes.length),checksum:file.checksum,status:"READY",scannedAt:file.scannedAt,uploadedById:actor,createdById:actor,updatedById:actor}});
      await tx.attachment.create({data:{ownerType:owner(file.variant),ownerId:handoverId,fileId:saved.id,kind:"OTHER",fileVersion:1,uploadedById:actor,createdById:actor,updatedById:actor}});
      files.push({fileId:saved.id,variant:file.variant,format:file.format,checksum:file.checksum});
    }
    const generatedAt=new Date();
    const manifest:Manifest={schemaVersion:1,generatedAt:generatedAt.toISOString(),sourceHash:state.sourceHash,quoteId:model.quoteId,poId:state.po.id,files,model};
    await writeAudit(tx,{actorId:actor,action:"handover.procurement.generated",entityType:"handover",entityId:handoverId,diff:json({...manifest,currentSuppliersConfirmed:true})});
    await tx.handover.update({where:{id:handoverId},data:{procurementListGeneratedAt:generatedAt,updatedById:actor,version:{increment:1}}});
    await tx.handoverChecklistItem.updateMany({where:{handoverId,archivedAt:null,definition:{isActive:true,archivedAt:null,autoCheckRule:"procurement_list_generated"}},
      data:{isComplete:true,completedAt:generatedAt,completedById:actor,notes:"PDF and XLSX generated and scanned.",updatedById:actor,version:{increment:1}}});
  }

  async download(tx:Prisma.TransactionClient,leadId:string,commercial:boolean,format:string){
    if(format!=="pdf"&&format!=="xlsx")throw new BadRequestException("Select PDF or XLSX.");
    const state=await this.current(tx,leadId);
    const file=state.files.find(row=>row.variant===(commercial?"commercial":"public")&&row.format===format);
    if(!file)throw new NotFoundException("Current procurement document is unavailable. Generate or reconcile the procurement list first.");
    return {filename:file.filename,mimeType:mime(format),checksum:file.checksum,url:this.storage.downloadUrl(file.storageKey,file.filename),expiresInSeconds:300};
  }

  async cleanup(staged:StagedProcurementFiles){
    for(const file of staged){
      try{if(!await this.database.prisma.storedFile.findUnique({where:{storageKey:file.key},select:{id:true}}))await this.storage.remove(file.key);}
      catch{this.logger.error("Procurement object reconciliation required for "+file.key);}
    }
  }
}
