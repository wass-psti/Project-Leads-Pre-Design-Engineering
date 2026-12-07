import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import type { Prisma } from "@plpde/database";
import { priceBoqLine, quoteTotals, summarizeBoq } from "@plpde/domain";
import { DatabaseService } from "../../database/database.module.js";
import { writeAudit } from "../lead-management/shared.js";
import { BoqService } from "./boq.service.js";
import { decimalText } from "./boq-helpers.js";
import type { QuoteDraftDto, QuoteTaxDto, QuoteUpdateDto } from "./quote.dto.js";
import { renderQuotation } from "./quote-document.js";
import type { CustomerContent } from "./quote-document.js";

const json=(value:unknown)=>JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
const include={lines:{where:{archivedAt:null},orderBy:{id:"asc" as const}}} satisfies Prisma.QuoteInclude;
type Quote=Prisma.QuoteGetPayload<{include:typeof include}>;
function day(date:Date){
  const parts=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Manila",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(date);
  const value=(type:string)=>parts.find(part=>part.type===type)?.value;
  return value("year")+"-"+value("month")+"-"+value("day");
}
const dateOnly=(text:string)=>new Date(text.slice(0,10)+"T00:00:00Z");

// Never return the raw database row or its internal financial snapshots to ordinary callers.
function projection(row:Quote,commercial:boolean){
  return {id:row.id,leadId:row.leadId,quoteNo:row.quoteNo,revision:row.revision,status:row.status,version:row.version,currencyCode:row.currencyCode,
    subtotal:row.subtotal.toString(),taxTotal:row.taxTotal.toString(),grandTotal:row.grandTotal.toString(),taxRate:row.taxRateSnapshot.toString(),
    validityDate:row.validityDate,showNotes:row.showNotes,paymentTerms:row.paymentTerms,deliveryTerms:row.deliveryTerms,exclusions:row.exclusions,sentAt:row.sentAt,acceptedAt:row.acceptedAt,
    customerSnapshot:row.customerSnapshot,
    ...(commercial?{costTotal:row.costTotal?.toString()??null,marginTotal:row.marginTotal?.toString()??null,marginPct:row.marginPct?.toString()??null,markupPct:row.markupPctSnapshot.toString()}: {})};
}

@Injectable()
export class QuoteService {
  constructor(private readonly database:DatabaseService,private readonly boq:BoqService){}
  private async access(tx:Prisma.TransactionClient,actorId?:string){
    const access=await this.boq.access(tx,actorId);
    if(!access.commercial)throw new ForbiddenException("Quotation preparation requires the existing commercial costing context.");
    return access;
  }
  private async lead(tx:Prisma.TransactionClient,id:string){
    const row=await tx.lead.findFirst({where:{id,archivedAt:null},include:{client:{select:{id:true,name:true,address:true,archivedAt:true}},contact:{select:{name:true,archivedAt:true}}}});
    if(!row)throw new NotFoundException("Lead not found.");
    return row;
  }
  private async get(tx:Prisma.TransactionClient,leadId:string,id:string){
    const row=await tx.quote.findFirst({where:{id,leadId,archivedAt:null},include});
    if(!row)throw new NotFoundException("Quotation not found.");
    return row;
  }
  private async tax(tx:Prisma.TransactionClient,currencyCode:string,clientId:string|null,date:Date){
    const effective=dateOnly(day(date));
    const common={currencyCode,archivedAt:null,effectiveFrom:{lte:effective},OR:[{effectiveTo:null},{effectiveTo:{gte:effective}}]};
    const specific=clientId?await tx.taxRule.findFirst({where:{...common,clientId},orderBy:[{effectiveFrom:"desc"},{ruleKey:"desc"}]}):null;
    const rule=specific??await tx.taxRule.findFirst({where:{...common,clientId:null,isDefault:true},orderBy:[{effectiveFrom:"desc"},{ruleKey:"desc"}]});
    if(rule)return {id:rule.id,name:rule.name,ratePct:rule.ratePct.toString(),effectiveFrom:rule.effectiveFrom.toISOString(),effectiveTo:rule.effectiveTo?.toISOString()??null};
    return currencyCode==="PHP"?{id:null,name:"PHP VAT (default)",ratePct:"12",effectiveFrom:null,effectiveTo:null}:null;
  }
  private async calculate(tx:Prisma.TransactionClient,leadId:string,input:QuoteDraftDto){
    const lead=await this.lead(tx,leadId);
    const {context}=await this.boq.context(tx,lead.quoteCurrencyCode);
    const boqLines=await tx.boqLine.findMany({where:{leadId,archivedAt:null},include:{unit:true},orderBy:[{position:"asc"},{id:"asc"}]});
    const prices=boqLines.map(line=>priceBoqLine({quantity:line.quantity.toString(),buyingPrice:line.buyingPrice?.toString()??null,buyingCurrencyCode:line.buyingCurrencyCode},context));
    const totals=summarizeBoq(prices,context.currencyMinorUnit);
    const rule=await this.tax(tx,context.quoteCurrencyCode,lead.clientId,context.calculationDate);
    const blockers:string[]=[];
    if(!lead.client||lead.client.archivedAt)blockers.push("Select an active client.");
    if(!boqLines.length)blockers.push("Add at least one BOQ line.");
    if(totals.pending)blockers.push(totals.pending+" BOQ line(s) need a buying price.");
    if(totals.missingFx)blockers.push(totals.missingFx+" BOQ line(s) need an effective FX rate.");
    if(!rule)blockers.push("Configure a tax rule for "+context.quoteCurrencyCode+".");
    const validityDate=input.validityDate?dateOnly(input.validityDate):new Date(dateOnly(day(context.calculationDate)).getTime()+30*86400000);
    if(!Number.isFinite(validityDate.getTime())||validityDate.toISOString().slice(0,10)<day(context.calculationDate))blockers.push("Validity date must not be in the past.");
    const lines=boqLines.map((line,index)=>{
      const price=prices[index]?.calculation;
      return {boqLineId:line.id,sourceVersion:line.version,position:line.position,section:line.section,description:line.description,partNo:line.modelPartNo,quantity:line.quantity.toString(),unit:line.unit.code,note:line.note,
        sellingUnitPrice:price?.sellingUnitPrice??null,lineTotal:price?.lineTotal??null,unitCost:price?.convertedBuyingUnitPrice??null};
    });
    const money=totals.ready&&rule?quoteTotals(lines.map(line=>line.lineTotal!),rule.ratePct,context.currencyMinorUnit):null;
    const customer={schemaVersion:1,leadName:lead.name,clientName:lead.client?.name??"",clientAddress:lead.client?.address??"",contactName:lead.contact&&!lead.contact.archivedAt?lead.contact.name:null,
      letterheadName:input.letterheadName?.trim()??"",letterheadAddress:input.letterheadAddress??"",designObjectives:lead.designObjectives,scopeIn:lead.scopeIn,scopeOut:lead.scopeOut,
      currencyCode:context.quoteCurrencyCode,minorUnit:context.currencyMinorUnit,taxName:rule?.name??null,taxRate:rule?.ratePct??null,validityDate:validityDate.toISOString().slice(0,10),showNotes:input.showNotes,
      paymentTerms:input.paymentTerms??null,deliveryTerms:input.deliveryTerms??null,exclusions:input.exclusions??null,
      lines:lines.map(({unitCost,sourceVersion,...line})=>{void unitCost;void sourceVersion;return {...line,note:input.showNotes?line.note:null};}),totals:money};
    return {lead,context,rule,lines,totals,customer,money,validityDate,blockers};
  }
  async list(leadId:string,actorId?:string){
    return this.database.prisma.$transaction(async tx=>{
      const access=await this.boq.access(tx,actorId);
      const lead=await this.lead(tx,leadId);
      const rows=await tx.quote.findMany({where:{leadId,archivedAt:null},include,orderBy:[{quoteNo:"asc"},{revision:"desc"}]});
      return {commercial:access.commercial,admin:access.admin,leadVersion:lead.version,quotes:rows.map(row=>projection(row,access.commercial))};
    },{isolationLevel:"RepeatableRead"});
  }
  async preview(leadId:string,input:QuoteDraftDto,actorId?:string){
    return this.database.prisma.$transaction(async tx=>{
      await this.access(tx,actorId);
      const result=await this.calculate(tx,leadId,input);
      if(result.lead.version!==input.leadVersion)throw new ConflictException("Lead or BOQ changed. Reload before preparing quotation.");
      return {ready:result.blockers.length===0,blockers:result.blockers,customerSnapshot:result.customer,
        commercial:{costTotal:result.totals.costTotal,marginTotal:result.totals.marginTotal,marginPct:result.totals.marginPct,markupPct:result.context.globalMarkupPct}};
    },{isolationLevel:"RepeatableRead"});
  }
  private async claimLead(tx:Prisma.TransactionClient,id:string,version:number,actor:string|null){
    const result=await tx.lead.updateMany({where:{id,version,archivedAt:null},data:{version:{increment:1},updatedById:actor}});
    if(result.count!==1)throw new ConflictException("Lead or BOQ changed. Reload before preparing quotation.");
  }
  private async nextNo(tx:Prisma.TransactionClient,year:string){
    // Transaction-scoped lock serializes allocations across leads; unique database key is the final guard.
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(710601)::text AS locked`;
    const prefix="QT-"+year+"-";
    const numbers=await tx.quote.findMany({where:{quoteNo:{startsWith:prefix}},select:{quoteNo:true},distinct:["quoteNo"]});
    let maximum=0;
    for(const row of numbers){const suffix=row.quoteNo.slice(prefix.length);if(/^\d+$/.test(suffix))maximum=Math.max(maximum,Number(suffix));}
    if(!Number.isSafeInteger(maximum)||maximum>=999999999)throw new ConflictException("Quotation numbering exhausted.");
    return prefix+String(maximum+1).padStart(4,"0");
  }
  private fields(result:Awaited<ReturnType<QuoteService["calculate"]>>,input:QuoteDraftDto,actor:string|null){
    if(result.blockers.length||!result.money||!result.rule)throw new BadRequestException({message:"Quotation is not ready.",missing:result.blockers});
    return {currencyCode:result.context.quoteCurrencyCode,taxRuleId:result.rule.id,taxRuleSnapshot:json(result.rule),taxRateSnapshot:result.rule.ratePct,
      markupPctSnapshot:result.context.globalMarkupPct,fxSnapshot:json({rates:result.context.rates,calculationDate:result.context.calculationDate,baseCurrencyCode:result.context.baseCurrencyCode,quoteCurrencyCode:result.context.quoteCurrencyCode}),
      customerSnapshot:json(result.customer),...result.money,costTotal:result.totals.costTotal,marginTotal:result.totals.marginTotal,marginPct:result.totals.marginPct,
      showNotes:input.showNotes,validityDate:result.validityDate,paymentTerms:input.paymentTerms??null,deliveryTerms:input.deliveryTerms??null,exclusions:input.exclusions??null,updatedById:actor};
  }
  private async saveLines(tx:Prisma.TransactionClient,id:string,result:Awaited<ReturnType<QuoteService["calculate"]>>,actor:string|null){
    await tx.quoteLine.createMany({data:result.lines.map(line=>({quoteId:id,boqLineId:line.boqLineId,description:line.description,note:line.note,quantity:line.quantity,unit:line.unit,unitPrice:line.sellingUnitPrice!,lineTotal:line.lineTotal!,unitCost:line.unitCost,createdById:actor,updatedById:actor}))});
  }
  async create(leadId:string,input:QuoteDraftDto,actorId?:string,sourceId?:string){
    return this.database.prisma.$transaction(async tx=>{
      const access=await this.access(tx,actorId);await this.claimLead(tx,leadId,input.leadVersion,access.actor);
      const result=await this.calculate(tx,leadId,input),fields=this.fields(result,input,access.actor);
      let quoteNo:string,revision=1;
      if(sourceId){
        const source=await this.get(tx,leadId,sourceId);
        if(!source.sentAt||!["SENT","ACCEPTED","REJECTED","EXPIRED","SUPERSEDED"].includes(source.status))throw new ConflictException("Create a revision from an issued quotation.");
        const latest=await tx.quote.findFirst({where:{quoteNo:source.quoteNo},orderBy:{revision:"desc"}});
        if(!latest||latest.id!==source.id)throw new ConflictException("Revise the latest quotation revision.");
        quoteNo=source.quoteNo;revision=source.revision+1;
      }else quoteNo=await this.nextNo(tx,day(result.context.calculationDate).slice(0,4));
      const row=await tx.quote.create({data:{...fields,leadId,quoteNo,revision,createdById:access.actor}});
      await this.saveLines(tx,row.id,result,access.actor);
      await writeAudit(tx,{actorId:access.actor,action:"quote.draft.created",entityType:"quote",entityId:row.id,diff:{quoteNo,revision,sourceId:sourceId??null,leadVersion:result.lead.version}});
      return {leadVersion:result.lead.version,quote:projection(await this.get(tx,leadId,row.id),true)};
    },{timeout:15000});
  }
  async update(leadId:string,id:string,input:QuoteUpdateDto,actorId?:string){
    return this.database.prisma.$transaction(async tx=>{
      const access=await this.access(tx,actorId);await this.claimLead(tx,leadId,input.leadVersion,access.actor);
      const result=await this.calculate(tx,leadId,input),fields=this.fields(result,input,access.actor);
      const claimed=await tx.quote.updateMany({where:{id,leadId,version:input.version,status:"DRAFT",sentAt:null,archivedAt:null},data:{...fields,version:{increment:1}}});
      if(claimed.count!==1)throw new ConflictException("Only the current unsent draft can be edited.");
      await tx.quoteLine.updateMany({where:{quoteId:id,archivedAt:null},data:{archivedAt:new Date(),version:{increment:1},updatedById:access.actor}});
      await this.saveLines(tx,id,result,access.actor);
      await writeAudit(tx,{actorId:access.actor,action:"quote.draft.updated",entityType:"quote",entityId:id,diff:{version:input.version+1,leadVersion:result.lead.version}});
      return {leadVersion:result.lead.version,quote:projection(await this.get(tx,leadId,id),true)};
    },{timeout:15000});
  }
  async document(leadId:string,id:string,format:string,actorId?:string){
    const tx=this.database.prisma;await this.boq.access(tx,actorId);
    const row=await this.get(tx,leadId,id);
    if(!row.customerSnapshot)throw new NotFoundException("Original customer quotation content is unavailable.");
    if(row.sentAt)throw new ConflictException("Issued quotations must be retrieved from their original stored documents.");
    const file=await renderQuotation(row.quoteNo+"-R"+row.revision,row.customerSnapshot as unknown as CustomerContent,format);
    return {filename:file.filename,mimeType:file.mimeType,contentBase64:file.bytes.toString("base64")};
  }
  async configureTax(leadId:string,input:QuoteTaxDto,actorId?:string){
    return this.database.prisma.$transaction(async tx=>{
      const access=await this.access(tx,actorId);
      if(!access.admin)throw new ForbiddenException("Global tax configuration requires the existing synthetic Admin context.");
      await this.lead(tx,leadId);
      const code=input.currencyCode.trim().toUpperCase();
      if(!await tx.currency.findFirst({where:{code,isActive:true,archivedAt:null}}))throw new BadRequestException("Unknown currency.");
      if(input.clientId&&!await tx.client.findFirst({where:{id:input.clientId,archivedAt:null}}))throw new BadRequestException("Unknown client.");
      const ratePct=decimalText(input.ratePct,"Tax rate",true,3,4);
      if(Number(ratePct)>100||!input.name.trim())throw new BadRequestException("Enter a tax name and rate from zero to 100.");
      const effectiveFrom=dateOnly(input.effectiveFrom);
      const ruleKey="quote:"+code+":"+(input.clientId??"default")+":"+effectiveFrom.toISOString().slice(0,10);
      const created=await tx.taxRule.createMany({data:[{ruleKey,name:input.name.trim(),currencyCode:code,clientId:input.clientId??null,ratePct,effectiveFrom,isDefault:!input.clientId,createdById:access.actor,updatedById:access.actor}],skipDuplicates:true});
      if(!created.count)throw new ConflictException("Tax rule already exists for this client, currency and date.");
      const row=await tx.taxRule.findUniqueOrThrow({where:{ruleKey}});
      await writeAudit(tx,{actorId:access.actor,action:"quote.tax.created",entityType:"tax_rule",entityId:row.id,diff:json(row)});
      return row;
    });
  }
}
