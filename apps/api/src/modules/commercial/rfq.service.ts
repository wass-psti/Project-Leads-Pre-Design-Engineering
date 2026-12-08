import { randomUUID } from "node:crypto";
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import type { Prisma } from "@plpde/database";
import { convertCurrency, MissingFxRateError, roundMoney } from "@plpde/domain";
import { DatabaseService } from "../../database/database.module.js";
import { writeAudit } from "../lead-management/shared.js";
import { BoqService } from "./boq.service.js";
import { decimalText, parseClipboard } from "./boq-helpers.js";
import { deliverSyntheticRfq, rfqDocument } from "./rfq-document.js";
import type { RecordVersionDto } from "./catalog.dto.js";
import type { ApplyRfqDto,RfqDraftDto,RfqImportDto,RfqReplyDto,RfqReplyLineDto,SendRfqDto,UpdateRfqDraftDto } from "./rfq.dto.js";

const include={lines:{where:{archivedAt:null},orderBy:{createdAt:"asc" as const}},supplier:{select:{id:true,name:true,status:true,contacts:{where:{archivedAt:null},select:{id:true,name:true,email:true,isPrimary:true}}}},lead:{select:{id:true,name:true,leadNo:true,version:true,stage:{select:{key:true}},handover:{select:{completedAt:true,archivedAt:true}}}}} satisfies Prisma.RfqInclude;
type Rfq=Prisma.RfqGetPayload<{include:typeof include}>;
const json=(value:unknown)=>JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
const day=(value?:string|null)=>value?new Date(value.slice(0,10)+"T00:00:00Z"):null;
function present(row:Rfq){
  const {stage,handover,...lead}=row.lead;
  return {...row,lead,locked:stage.key==="handed_over"||!!(handover?.completedAt&&!handover.archivedAt),overdue:row.status==="SENT"&&row.replyDueDate!==null&&row.replyDueDate.toISOString().slice(0,10)<new Date().toISOString().slice(0,10)};
}

@Injectable()
export class RfqService{
 constructor(private readonly database:DatabaseService,private readonly boq:BoqService){}
 private async access(tx:Prisma.TransactionClient,actorId?:string){
   const access=await this.boq.access(tx,actorId);
   if(!access.commercial)throw new ForbiddenException("RFQ data requires the commercial costing context.");
   return access;
 }
 async availability(actorId?:string){return {commercial:(await this.boq.access(this.database.prisma,actorId)).commercial};}
 private async get(tx:Prisma.TransactionClient,id:string){
   const row=await tx.rfq.findFirst({where:{id,archivedAt:null},include});
   if(!row)throw new NotFoundException("RFQ not found.");
   return row;
 }
 async list(actorId?:string){
   const tx=this.database.prisma;await this.access(tx,actorId);
   const [rfqs,leads,suppliers,currencies]=await Promise.all([
     tx.rfq.findMany({where:{archivedAt:null},include,orderBy:{createdAt:"desc"}}),
     tx.lead.findMany({where:{archivedAt:null},select:{id:true,name:true,leadNo:true},orderBy:{name:"asc"}}),
     tx.supplier.findMany({where:{archivedAt:null,status:"active"},select:{id:true,name:true},orderBy:{name:"asc"}}),
     tx.currency.findMany({where:{archivedAt:null,isActive:true},select:{code:true},orderBy:{code:"asc"}})
   ]);
   return {rfqs:rfqs.map(present),leads,suppliers,currencies};
 }
 private async draft(tx:Prisma.TransactionClient,input:RfqDraftDto){
   const lead=await tx.lead.findFirst({where:{id:input.leadId,archivedAt:null},select:{version:true}});
   if(!lead)throw new NotFoundException("Lead not found.");
   if(lead.version!==input.leadVersion)throw new ConflictException("BOQ changed. Reload source items.");
   if(!await tx.supplier.findFirst({where:{id:input.supplierId,archivedAt:null,status:"active"}}))throw new BadRequestException("Supplier unavailable.");
   const currencyRequestedCode=input.currencyRequestedCode?.trim().toUpperCase()||null;
   if(currencyRequestedCode&&!await tx.currency.findFirst({where:{code:currencyRequestedCode,isActive:true,archivedAt:null}}))throw new BadRequestException("Unknown currency.");
   const available=await tx.boqLine.findMany({where:{leadId:input.leadId,archivedAt:null},include:{unit:true},orderBy:{position:"asc"}});
   const pending=available.filter(line=>line.buyingPrice===null);
   const selected=input.boqLineIds?available.filter(line=>input.boqLineIds?.includes(line.id)):pending.length?pending:available;
   if(!selected.length||selected.length>200||(input.boqLineIds&&(selected.length!==input.boqLineIds.length||new Set(input.boqLineIds).size!==input.boqLineIds.length)))throw new BadRequestException("Select 1 to 200 distinct active BOQ items from this lead.");
   return {selected,header:{supplierId:input.supplierId,replyDueDate:day(input.replyDueDate),currencyRequestedCode,notes:input.notes??null}};
 }
 private async saveDraftLines(tx:Prisma.TransactionClient,id:string,selected:Awaited<ReturnType<RfqService["draft"]>>["selected"],actor:string|null){
   await tx.rfqLine.createMany({data:selected.map(line=>({rfqId:id,boqLineId:line.id,description:line.description,quantity:line.quantity,unit:line.unit.code,note:line.note,createdById:actor,updatedById:actor}))});
   await writeAudit(tx,{actorId:actor,action:"rfq.draft.saved",entityType:"rfq",entityId:id,diff:json({sourceVersions:Object.fromEntries(selected.map(line=>[line.id,line.version]))})});
 }
 async create(input:RfqDraftDto,actorId?:string){
   return this.database.prisma.$transaction(async tx=>{
     const access=await this.access(tx,actorId),draft=await this.draft(tx,input);
     const row=await tx.rfq.create({data:{...draft.header,leadId:input.leadId,rfqNo:"RFQ-"+randomUUID(),createdById:access.actor,updatedById:access.actor}});
     await this.saveDraftLines(tx,row.id,draft.selected,access.actor);
     return present(await this.get(tx,row.id));
   },{isolationLevel:"RepeatableRead"});
 }
 private async claim(tx:Prisma.TransactionClient,id:string,version:number,allowed:Rfq["status"][],actor:string|null){
   const changed=await tx.rfq.updateMany({where:{id,version,archivedAt:null,status:{in:allowed}},data:{version:{increment:1},updatedById:actor}});
   if(!changed.count)throw new ConflictException("RFQ version or lifecycle status changed.");
 }
 async update(id:string,input:UpdateRfqDraftDto,actorId?:string){
   return this.database.prisma.$transaction(async tx=>{
     const access=await this.access(tx,actorId),before=await this.get(tx,id);
     if(before.leadId!==input.leadId)throw new BadRequestException("Cannot move an RFQ to a different lead.");
     await this.claim(tx,id,input.version,["DRAFT"],access.actor);
     const draft=await this.draft(tx,input);
     await tx.rfq.update({where:{id},data:draft.header});
     await tx.rfqLine.updateMany({where:{rfqId:id,archivedAt:null},data:{archivedAt:new Date(),version:{increment:1},updatedById:access.actor}});
     await this.saveDraftLines(tx,id,draft.selected,access.actor);
     return present(await this.get(tx,id));
   });
 }
 async document(id:string,actorId?:string){
   const tx=this.database.prisma;await this.access(tx,actorId);return rfqDocument(await this.get(tx,id));
 }
 async send(id:string,input:SendRfqDto,actorId?:string){
   return this.database.prisma.$transaction(async tx=>{
     const access=await this.access(tx,actorId);await this.claim(tx,id,input.version,["DRAFT"],access.actor);
     const row=await this.get(tx,id);
     const contact=await tx.supplierContact.findFirst({where:{id:input.contactId,supplierId:row.supplierId,archivedAt:null,supplier:{archivedAt:null,status:"active"}}});
     if(!contact?.email)throw new BadRequestException("Select an active supplier contact with an email.");
     if(!row.replyDueDate)throw new BadRequestException("Record the reply due date before dispatch.");
     const filename=await deliverSyntheticRfq(contact.email,row);
     await tx.rfq.update({where:{id},data:{status:"SENT",sentAt:new Date(),sentById:access.actor}});
     await writeAudit(tx,{actorId:access.actor,action:"rfq.sent.synthetic",entityType:"rfq",entityId:id,diff:{contactId:contact.id,filename,transport:"disposable_mailpit"}});
     return present(await this.get(tx,id));
   },{timeout:15000});
 }
 private async replyData(tx:Prisma.TransactionClient,row:Rfq,lines:RfqReplyLineDto[]){
   if(new Set(lines.map(line=>line.id)).size!==lines.length)throw new BadRequestException("Duplicate reply rows.");
   const results=[];
   for(const input of lines){
     const before=row.lines.find(line=>line.id===input.id);
     if(!before||before.version!==input.version)throw new ConflictException("Reply row missing or changed.");
     const quotedPrice=input.quotedPrice===undefined?before.quotedPrice?.toString()??null:input.quotedPrice?.trim()?decimalText(input.quotedPrice,"Quoted price",true):null;
     const quotedCurrencyCode=input.quotedCurrencyCode===undefined?before.quotedCurrencyCode:input.quotedCurrencyCode?.trim().toUpperCase()||null;
     if(quotedPrice!==null&&!quotedCurrencyCode)throw new BadRequestException("Select a currency for every quoted price.");
     if(quotedCurrencyCode&&!await tx.currency.findFirst({where:{code:quotedCurrencyCode,archivedAt:null,isActive:true}}))throw new BadRequestException("Unknown quoted currency.");
     if(input.quotedLeadTimeDays!=null&&(!Number.isInteger(input.quotedLeadTimeDays)||input.quotedLeadTimeDays<0||input.quotedLeadTimeDays>3650))throw new BadRequestException("Invalid quoted lead time.");
     if((input.supplierNote?.length??0)>2000)throw new BadRequestException("Supplier note exceeds 2000 characters.");
     results.push({id:input.id,version:input.version,data:{quotedPrice,quotedCurrencyCode,quotedLeadTimeDays:input.quotedLeadTimeDays===undefined?before.quotedLeadTimeDays:input.quotedLeadTimeDays,supplierNote:input.supplierNote===undefined?before.supplierNote:input.supplierNote}});
   }
   return results;
 }
 private async saveReply(tx:Prisma.TransactionClient,row:Rfq,lines:RfqReplyLineDto[],actor:string|null){
   const results=await this.replyData(tx,row,lines);
   for(const result of results){
     const changed=await tx.rfqLine.updateMany({where:{id:result.id,rfqId:row.id,version:result.version,archivedAt:null},data:{...result.data,updatedById:actor,version:{increment:1}}});
     if(!changed.count)throw new ConflictException("Reply row changed.");
   }
   await writeAudit(tx,{actorId:actor,action:"rfq.reply.saved",entityType:"rfq",entityId:row.id,diff:json(results)});
 }
 async reply(id:string,input:RfqReplyDto,actorId?:string){
   return this.database.prisma.$transaction(async tx=>{
     const access=await this.access(tx,actorId);await this.claim(tx,id,input.version,["SENT"],access.actor);
     await this.saveReply(tx,await this.get(tx,id),input.lines,access.actor);return present(await this.get(tx,id));
   });
 }
 private importLines(row:Rfq,input:RfqImportDto){
   const keys=["id","quotedPrice","quotedCurrencyCode","quotedLeadTimeDays","supplierNote"];
   const columns=Object.values(input.mapping);
   if(Object.keys(input.mapping).some(key=>!keys.includes(key))||columns.some(i=>!Number.isInteger(i)||i<0||i>=80)||new Set(columns).size!==columns.length||["id","quotedPrice","quotedCurrencyCode"].some(key=>!Object.hasOwn(input.mapping,key)))throw new BadRequestException("Map RFQ line ID, quoted price and currency to distinct columns.");
   const rows=parseClipboard(input.text).slice(input.hasHeader?1:0);
   if(!rows.length||rows.length>200)throw new BadRequestException("Paste 1 to 200 reply rows.");
   return rows.map((cells,index)=>{
     const data:Record<string,string>={};
     for(const [key,column] of Object.entries(input.mapping)){
       if(cells[column]===undefined)throw new BadRequestException("Missing mapped column on row "+(index+1));
       data[key]=cells[column]??"";
     }
     const line=row.lines.find(line=>line.id===data.id?.trim());
     if(!line)throw new BadRequestException("Unknown RFQ line on row "+(index+1));
     const leadTime=data.quotedLeadTimeDays;
     if(leadTime&& !/^\d+$/.test(leadTime.trim()))throw new BadRequestException("Invalid lead time on row "+(index+1));
     return {id:line.id,version:line.version,quotedPrice:data.quotedPrice,quotedCurrencyCode:data.quotedCurrencyCode,...(leadTime!==undefined?{quotedLeadTimeDays:leadTime.trim()?Number(leadTime):null}:{}),...(data.supplierNote!==undefined?{supplierNote:data.supplierNote}:{})} as RfqReplyLineDto;
   });
 }
 async previewImport(id:string,input:RfqImportDto,actorId?:string){
   const tx=this.database.prisma;await this.access(tx,actorId);const row=await this.get(tx,id);
   if(row.status!=="SENT"||row.version!==input.version)throw new ConflictException("Only the current Sent RFQ accepts reply imports.");
   return {rows:await this.replyData(tx,row,this.importLines(row,input))};
 }
 async importReply(id:string,input:RfqImportDto,actorId?:string){
   return this.database.prisma.$transaction(async tx=>{
     const access=await this.access(tx,actorId);await this.claim(tx,id,input.version,["SENT"],access.actor);const row=await this.get(tx,id);
     await this.saveReply(tx,row,this.importLines(row,input),access.actor);return present(await this.get(tx,id));
   });
 }
 async finalize(id:string,input:RecordVersionDto,actorId?:string){
   return this.database.prisma.$transaction(async tx=>{
     const access=await this.access(tx,actorId);await this.claim(tx,id,input.version,["SENT"],access.actor);const row=await this.get(tx,id);
     if(!row.lines.some(line=>line.quotedPrice!==null&&line.quotedCurrencyCode))throw new BadRequestException("Record at least one quoted price.");
     await tx.rfq.update({where:{id},data:{status:"REPLIED",replyReceivedAt:new Date()}});
     await writeAudit(tx,{actorId:access.actor,action:"rfq.replied",entityType:"rfq",entityId:id,diff:{status:"REPLIED"}});
     return present(await this.get(tx,id));
   });
 }
 async cancel(id:string,input:RecordVersionDto,actorId?:string){
   return this.database.prisma.$transaction(async tx=>{
     const access=await this.access(tx,actorId);await this.claim(tx,id,input.version,["DRAFT","SENT","REPLIED"],access.actor);
     await tx.rfq.update({where:{id},data:{status:"CANCELLED"}});
     await writeAudit(tx,{actorId:access.actor,action:"rfq.cancelled",entityType:"rfq",entityId:id,diff:{status:"CANCELLED"}});
     return present(await this.get(tx,id));
   });
 }
 async compare(leadId:string,actorId?:string){
   const tx=this.database.prisma;await this.access(tx,actorId);
   const lead=await tx.lead.findFirst({where:{id:leadId,archivedAt:null},select:{quoteCurrencyCode:true}});
   if(!lead)throw new NotFoundException("Lead not found.");
   const {context}=await this.boq.context(tx,lead.quoteCurrencyCode);
   const rfqs=await tx.rfq.findMany({where:{leadId,archivedAt:null,status:{in:["REPLIED","APPLIED"]}},include});
   const items=rfqs.flatMap(rfq=>rfq.lines.filter(line=>line.boqLineId!==null&&line.quotedPrice!==null&&line.quotedCurrencyCode!==null).map(line=>{
     let converted:ReturnType<typeof convertCurrency>|null=null;
     try{converted=convertCurrency(line.quotedPrice!.toString(),line.quotedCurrencyCode!,context.quoteCurrencyCode,context.rates,context.calculationDate,context.baseCurrencyCode);}
     catch(error){if(!(error instanceof MissingFxRateError))throw error;}
     return {rfqId:rfq.id,rfqNo:rfq.rfqNo,lineId:line.id,boqLineId:line.boqLineId,description:line.description,supplierId:rfq.supplierId,supplier:rfq.supplier.name,quotedPrice:line.quotedPrice!.toString(),quotedCurrencyCode:line.quotedCurrencyCode,leadTimeDays:line.quotedLeadTimeDays,converted};
   }));
   const offers=items.map(item=>({
     rfqId:item.rfqId,rfqNo:item.rfqNo,lineId:item.lineId,boqLineId:item.boqLineId,description:item.description,supplierId:item.supplierId,supplier:item.supplier,quotedPrice:item.quotedPrice,quotedCurrencyCode:item.quotedCurrencyCode,leadTimeDays:item.leadTimeDays,
     convertedPrice:item.converted?roundMoney(item.converted,context.currencyMinorUnit).toFixed(context.currencyMinorUnit):null,
     lowest:item.converted!==null&&!items.some(other=>other.boqLineId===item.boqLineId&&other.converted!==null&&other.converted.lt(item.converted!))
   }));
   return {currencyCode:context.quoteCurrencyCode,offers};
 }
 async scorecards(actorId?:string){
   const tx=this.database.prisma;await this.access(tx,actorId);
   const rows=await tx.supplier.findMany({where:{archivedAt:null},select:{id:true,name:true,rfqs:{where:{archivedAt:null,sentAt:{not:null}},select:{sentAt:true,replyReceivedAt:true,leadId:true,lead:{select:{archivedAt:true}}}}}});
   const ids=[...new Set(rows.flatMap(row=>row.rfqs.filter(rfq=>!rfq.lead.archivedAt).map(rfq=>rfq.leadId)))];
   const offers:Awaited<ReturnType<RfqService["compare"]>>["offers"]=[];
   for(const leadId of ids)offers.push(...(await this.compare(leadId,actorId)).offers);
   return rows.map(row=>{
     const replied=row.rfqs.filter(rfq=>rfq.replyReceivedAt!==null);
     const hours=replied.reduce((sum,rfq)=>sum+(rfq.replyReceivedAt!.getTime()-rfq.sentAt!.getTime())/3600000,0);
     const comparable=offers.filter(offer=>offer.supplierId===row.id&&offer.convertedPrice!==null);
     const wins=comparable.filter(offer=>offer.lowest).length;
     return {supplierId:row.id,name:row.name,sent:row.rfqs.length,replied:replied.length,replyRate:row.rfqs.length?Math.round(replied.length/row.rfqs.length*10000)/100:null,averageReplyHours:replied.length?Math.round(hours/replied.length*100)/100:null,comparableOffers:comparable.length,lowestOffers:wins,competitiveness:comparable.length?Math.round(wins/comparable.length*10000)/100:null};
   });
 }
 async apply(id:string,input:ApplyRfqDto,actorId?:string){
   const tx=this.database.prisma;await this.access(tx,actorId);const source=await this.get(tx,id);
   const updated:string[]=[],skipped:{lineId:string;reason:string}[]=[];
   const workspace=await this.boq.mutate(source.leadId,input.leadVersion,actorId,"rfq.apply",async(tx,access,dates)=>{
     if(!access.commercial)throw new ForbiddenException("RFQ application requires the commercial costing context.");
     await this.claim(tx,id,input.version,["REPLIED"],access.actor);const row=await this.get(tx,id);
     if(input.syncCatalog)await tx.supplier.update({where:{id:row.supplierId},data:{version:{increment:1},updatedById:access.actor}});
     const audit=await tx.auditLog.findFirst({where:{entityType:"rfq",entityId:id,action:"rfq.draft.saved",archivedAt:null},orderBy:[{createdAt:"desc"},{id:"desc"}]});
     const snapshot=audit?.diff as {sourceVersions?:Record<string,number>}|null|undefined;
     if(new Set(input.lineIds).size!==input.lineIds.length||input.lineIds.some(lineId=>!row.lines.some(line=>line.id===lineId)))throw new BadRequestException("Select distinct lines belonging to this RFQ.");
     for(const line of row.lines){
       if(!input.lineIds.includes(line.id)){skipped.push({lineId:line.id,reason:"Not selected"});continue;}
       if(!line.boqLineId||line.quotedPrice===null||!line.quotedCurrencyCode){skipped.push({lineId:line.id,reason:"Missing source or price"});continue;}
       const target=await tx.boqLine.findFirst({where:{id:line.boqLineId,leadId:row.leadId,archivedAt:null}});
       if(!target||target.version!==snapshot?.sourceVersions?.[target.id]){skipped.push({lineId:line.id,reason:"Source BOQ item missing or changed since request"});continue;}
       const changed=await tx.boqLine.updateMany({where:{id:target.id,leadId:row.leadId,version:target.version,archivedAt:null},data:{buyingPrice:line.quotedPrice,buyingCurrencyCode:line.quotedCurrencyCode,priceStatus:"PRICED",supplierId:row.supplierId,version:{increment:1},updatedById:access.actor}});
       if(!changed.count)throw new ConflictException("BOQ line changed.");
       dates[target.id]=row.replyReceivedAt?.toISOString()??new Date().toISOString();updated.push(target.id);
       if(input.syncCatalog&&target.catalogProductId){
         const key={supplierId:row.supplierId,productId:target.catalogProductId};
         const before=await tx.supplierProduct.findUnique({where:{supplierId_productId:key}});
         const priceDate=row.replyReceivedAt??new Date();
         if(!before?.priceDate||before.priceDate<=priceDate){
           const data={lastPrice:line.quotedPrice,currencyCode:line.quotedCurrencyCode,leadTimeDays:line.quotedLeadTimeDays,priceDate,archivedAt:null,updatedById:access.actor};
           const result=await tx.supplierProduct.upsert({where:{supplierId_productId:key},create:{...key,...data,createdById:access.actor},update:{...data,version:{increment:1}}});
           await writeAudit(tx,{actorId:access.actor,action:"supplier.product.rfq.applied",entityType:"supplier_product",entityId:result.id,diff:json({before,after:result,rfqId:id})});
         }
       }
     }
     if(!updated.length)throw new ConflictException({message:"No selected prices could be applied.",skipped});
     await tx.rfq.update({where:{id},data:{status:"APPLIED"}});
     await writeAudit(tx,{actorId:access.actor,action:"rfq.applied",entityType:"rfq",entityId:id,diff:json({updated,skipped,syncCatalog:input.syncCatalog})});
   });
   return {updated:updated.length,updatedIds:updated,skipped,workspace};
 }
}
