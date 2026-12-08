import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import type { Prisma } from "@plpde/database";
import { convertCurrency, MissingFxRateError, priceBoqLine, quoteTotals, summarizeBoq } from "@plpde/domain";
import { DatabaseService } from "../../database/database.module.js";
import { isHandoverLocked, requireOpenHandover } from "../operations/handover-lock.js";
import { transitionClaimedLead } from "../operations/project-lifecycle.js";
import { notify } from "../collaboration/notifications.js";
import { invalidateProcurement } from "../operations/procurement-evidence.js";
import { writeAudit } from "../lead-management/shared.js";
import { BoqService } from "./boq.service.js";
import { decimalText } from "./boq-helpers.js";
import type { QuoteActionDto, QuoteDecisionDto, QuoteDraftDto, QuoteFollowUpDto, QuotePolicyDto, QuoteSendDto, QuoteTaxDto, QuoteUpdateDto } from "./quote.dto.js";
import { displayUnitPrice, renderQuotation } from "./quote-document.js";
import type { CustomerContent } from "./quote-document.js";
import { QuoteDelivery } from "./quote-delivery.js";
import type { StagedQuoteFiles } from "./quote-delivery.js";
import { manilaDay as day } from "./quote-scheduler.js";

const json=(value:unknown)=>JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
const include={lines:{where:{archivedAt:null},orderBy:{id:"asc" as const}}} satisfies Prisma.QuoteInclude;
type Quote=Prisma.QuoteGetPayload<{include:typeof include}>;
const dateOnly=(text:string)=>new Date(text.slice(0,10)+"T00:00:00Z");
function canonical(value:unknown):string{
 if(Array.isArray(value))return "["+value.map(canonical).join(",")+"]";
 if(value&&typeof value==="object")return "{"+Object.entries(value).sort(([a],[b])=>a.localeCompare(b)).map(([key,item])=>JSON.stringify(key)+":"+canonical(item)).join(",")+"}";
 return JSON.stringify(value)??"null";
}

// Display-only prices never enter the immutable snapshot or financial calculations.
function presentCustomer<T extends {lines:{sellingUnitPrice:string|null}[]}>(content:T){
  return {...content,lines:content.lines.map(line=>({...line,sellingUnitPriceDisplay:line.sellingUnitPrice===null?null:displayUnitPrice(line.sellingUnitPrice)}))};
}
// Never return the raw database row or its internal financial snapshots to ordinary callers.
function projection(row:Quote,commercial:boolean){
  return {id:row.id,leadId:row.leadId,quoteNo:row.quoteNo,revision:row.revision,status:row.status,version:row.version,currencyCode:row.currencyCode,
    subtotal:row.subtotal.toString(),taxTotal:row.taxTotal.toString(),grandTotal:row.grandTotal.toString(),taxRate:row.taxRateSnapshot.toString(),
    validityDate:row.validityDate,showNotes:row.showNotes,paymentTerms:row.paymentTerms,deliveryTerms:row.deliveryTerms,exclusions:row.exclusions,sentAt:row.sentAt,acceptedAt:row.acceptedAt,
    customerSnapshot:row.customerSnapshot?presentCustomer(row.customerSnapshot as unknown as CustomerContent):null,
    ...(commercial?{costTotal:row.costTotal?.toString()??null,marginTotal:row.marginTotal?.toString()??null,marginPct:row.marginPct?.toString()??null,markupPct:row.markupPctSnapshot.toString()}: {})};
}

@Injectable()
export class QuoteService {
  constructor(private readonly database:DatabaseService,private readonly boq:BoqService,private readonly delivery:QuoteDelivery){}
  private async access(tx:Prisma.TransactionClient,actorId?:string){
    const access=await this.boq.access(tx,actorId);
    if(!access.commercial)throw new ForbiddenException("Quotation preparation requires the existing commercial costing context.");
    return access;
  }
  private async lead(tx:Prisma.TransactionClient,id:string){
    const row=await tx.lead.findFirst({where:{id,archivedAt:null},include:{stage:{select:{key:true}},client:{select:{id:true,name:true,address:true,archivedAt:true}},contact:{select:{name:true,archivedAt:true}}}});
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
      const contacts=access.commercial&&lead.clientId?await tx.contact.findMany({where:{clientId:lead.clientId,archivedAt:null,email:{not:null}},select:{id:true,name:true,email:true,isPrimary:true},orderBy:[{isPrimary:"desc"},{name:"asc"}]}):[];
      const policy=access.commercial?await this.policy(tx):null;
      const followUps=await tx.quoteFollowUp.findMany({where:{leadId,archivedAt:null},orderBy:{scheduledAt:"asc"},select:{id:true,quoteId:true,version:true,status:true,scheduledAt:true,completedAt:true,notes:true,assignedTo:{select:{name:true}}}});
      const reminders=await tx.auditLog.findMany({where:{entityType:"quote_follow_up",entityId:{in:followUps.map(row=>row.id)},action:"quote.followup.reminded",archivedAt:null},select:{entityId:true,createdAt:true}});
      const reminded=new Map(reminders.map(row=>[row.entityId,row.createdAt]));
      return {commercial:access.commercial,admin:access.admin,locked:await isHandoverLocked(tx,leadId),stageKey:lead.stage.key,leadVersion:lead.version,contacts,policy,quotes:rows.map(row=>projection(row,access.commercial)),followUps:followUps.map(row=>({...row,remindedAt:reminded.get(row.id)??null}))};
    },{isolationLevel:"RepeatableRead"});
  }
  async preview(leadId:string,input:QuoteDraftDto,actorId?:string){
    return this.database.prisma.$transaction(async tx=>{
      await this.access(tx,actorId);
      const result=await this.calculate(tx,leadId,input);
      if(result.lead.version!==input.leadVersion)throw new ConflictException("Lead or BOQ changed. Reload before preparing quotation.");
      const policy=await this.policy(tx,result.context.calculationDate);
      return {ready:result.blockers.length===0,blockers:result.blockers,customerSnapshot:presentCustomer(result.customer),
        commercial:{costTotal:result.totals.costTotal,marginTotal:result.totals.marginTotal,marginPct:result.totals.marginPct,markupPct:result.context.globalMarkupPct,marginFloorPct:policy.marginFloorPct,marginWarning:Number(result.totals.sellingTotal)>0&&Number(result.totals.marginPct)<Number(policy.marginFloorPct)}};
    },{isolationLevel:"RepeatableRead"});
  }
  private async claimLead(tx:Prisma.TransactionClient,id:string,version:number,actor:string|null){
    const result=await tx.lead.updateMany({where:{id,version,archivedAt:null},data:{version:{increment:1},updatedById:actor}});
    if(result.count!==1)throw new ConflictException("Lead or BOQ changed. Reload before preparing quotation.");
    await requireOpenHandover(tx,id);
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
    const data=await this.database.prisma.$transaction(async tx=>{
      const access=await this.boq.access(tx,actorId);
      const row=await this.get(tx,leadId,id);
      if(!row.customerSnapshot)throw new NotFoundException("Original customer quotation content is unavailable.");
      if(row.sentAt)return {issued:true as const,id:row.id};
      const lead=await this.lead(tx,leadId);
      const {snapshot}=await this.currentDraft(tx,row,lead.version,access.actor);
      return {issued:false as const,reference:row.quoteNo+"-R"+row.revision,snapshot};
    },{isolationLevel:"RepeatableRead"});
    if(data.issued)return this.delivery.download(data.id,format);
    const file=await renderQuotation(data.reference,data.snapshot,format);
    return {filename:file.filename,mimeType:file.mimeType,contentBase64:file.bytes.toString("base64")};
  }

  private async policy(tx:Prisma.TransactionClient,now=new Date()){
    const row=await tx.setting.findFirst({where:{key:"quote_policy",archivedAt:null,effectiveFrom:{lte:now}},orderBy:{effectiveFrom:"desc"}});
    const value=row?.value as {approvalThreshold?:string|null;followUpDays?:number[];marginFloorPct?:string}|null|undefined;
    return {approvalThreshold:value?.approvalThreshold??null,followUpDays:value?.followUpDays??[3,7,14],marginFloorPct:value?.marginFloorPct??"20",policyId:row?.id??null};
  }
  async configurePolicy(leadId:string,input:QuotePolicyDto,actorId?:string){
    return this.database.prisma.$transaction(async tx=>{
      const access=await this.access(tx,actorId);
      if(!access.admin)throw new ForbiddenException("Quote policy configuration requires the existing synthetic Admin context.");
      await this.lead(tx,leadId);
      const approvalThreshold=input.approvalThreshold?.trim()?decimalText(input.approvalThreshold,"Approval threshold",true):null;
      const marginFloorPct=decimalText(input.marginFloorPct,"Margin floor",true,3,4);
      if(Number(marginFloorPct)>100||new Set(input.followUpDays).size!==input.followUpDays.length)throw new BadRequestException("Use a margin floor from zero to 100 and distinct follow-up days.");
      const value={approvalThreshold,marginFloorPct,followUpDays:[...input.followUpDays].sort((a,b)=>a-b)};
      const created=await tx.setting.createMany({data:[{key:"quote_policy",value,effectiveFrom:new Date(),createdById:access.actor,updatedById:access.actor}],skipDuplicates:true});
      if(!created.count)throw new ConflictException("A quote policy was saved at the same instant. Retry.");
      const policy=await this.policy(tx);
      await writeAudit(tx,{actorId:access.actor,action:"quote.policy.updated",entityType:"lead",entityId:leadId,diff:json(value)});
      return policy;
    });
  }
  private async currentDraft(tx:Prisma.TransactionClient,row:Quote,leadVersion:number,actor:string|null){
    if(!row.customerSnapshot||row.sentAt)throw new ConflictException("Quotation is not an editable draft.");
    const snapshot=row.customerSnapshot as unknown as CustomerContent;
    const input={leadVersion,showNotes:row.showNotes,validityDate:snapshot.validityDate,paymentTerms:row.paymentTerms,deliveryTerms:row.deliveryTerms,exclusions:row.exclusions,letterheadName:snapshot.letterheadName,letterheadAddress:snapshot.letterheadAddress};
    const result=await this.calculate(tx,row.leadId,input);
    const fields=this.fields(result,input,actor);
    if(canonical(result.customer)!==canonical(row.customerSnapshot)||row.markupPctSnapshot.toString()!==fields.markupPctSnapshot||!row.costTotal?.eq(fields.costTotal)||!row.marginTotal?.eq(fields.marginTotal))throw new ConflictException("BOQ, client or pricing changed. Refresh the draft before approval or issue.");
    if(row.lines.length!==result.lines.length||result.lines.some(line=>!row.lines.some(saved=>saved.boqLineId===line.boqLineId&&saved.note===line.note)))throw new ConflictException("BOQ notes changed. Refresh the draft before issue.");
    return {result,fields,snapshot};
  }
  private async approval(tx:Prisma.TransactionClient,result:Awaited<ReturnType<QuoteService["calculate"]>>){
    const policy=await this.policy(tx,result.context.calculationDate);
    if(policy.approvalThreshold===null)return {required:false,policy,baseTotal:null};
    const context=result.context;
    try{
      const baseTotal=convertCurrency(result.money!.grandTotal,context.quoteCurrencyCode,context.baseCurrencyCode,context.rates,context.calculationDate,context.baseCurrencyCode);
      return {required:baseTotal.gt(policy.approvalThreshold),policy,baseTotal:baseTotal.toString()};
    }catch(error){if(error instanceof MissingFxRateError)throw new BadRequestException("Approval threshold requires an effective base-currency FX rate.");throw error;}
  }
  private async claimQuote(tx:Prisma.TransactionClient,row:Quote,version:number,status:Quote["status"],actor:string|null){
    const changed=await tx.quote.updateMany({where:{id:row.id,leadId:row.leadId,version,status,archivedAt:null},data:{version:{increment:1},updatedById:actor}});
    if(changed.count!==1)throw new ConflictException("Quotation version or status changed.");
  }
  async approvalAction(leadId:string,id:string,input:QuoteActionDto,action:"request"|"approve"|"return",actorId?:string){
    return this.database.prisma.$transaction(async tx=>{
      const access=await this.access(tx,actorId);
      if(action==="approve"&&!access.admin)throw new ForbiddenException("Quote approval requires the existing synthetic Admin context.");
      await this.claimLead(tx,leadId,input.leadVersion,access.actor);
      const row=await this.get(tx,leadId,id);
      await this.claimQuote(tx,row,input.version,action==="request"?"DRAFT":"PENDING_APPROVAL",access.actor);
      let evidence:Prisma.InputJsonValue={};
      if(action!=="return"){
        const {result}=await this.currentDraft(tx,row,input.leadVersion+1,access.actor);
        const approval=await this.approval(tx,result);
        if(action==="request"&&!approval.required)throw new BadRequestException("Quotation is below the configured approval threshold.");
        evidence=json({approvedVersion:input.version+1,policyId:approval.policy.policyId,baseTotal:approval.baseTotal});
      }
      await tx.quote.update({where:{id},data:{status:action==="request"?"PENDING_APPROVAL":"DRAFT"}});
      await writeAudit(tx,{actorId:access.actor,action:action==="approve"?"quote.approved":action==="request"?"quote.approval.requested":"quote.approval.returned",entityType:"quote",entityId:id,diff:evidence});
      return {leadVersion:input.leadVersion+1,quote:projection(await this.get(tx,leadId,id),true)};
    });
  }
  async send(leadId:string,id:string,input:QuoteSendDto,actorId?:string){
    const files:StagedQuoteFiles=[];
    try{
      return await this.database.prisma.$transaction(async tx=>{
        const access=await this.access(tx,actorId),actor=access.actor;
        if(!actor)throw new ForbiddenException("Select an existing commercial test operator.");
        await this.claimLead(tx,leadId,input.leadVersion,actor);
        const row=await this.get(tx,leadId,id);await this.claimQuote(tx,row,input.version,"DRAFT",actor);
        const {result,fields,snapshot}=await this.currentDraft(tx,row,input.leadVersion+1,actor);
        if(!snapshot.letterheadName.trim())throw new BadRequestException("Configure a quotation letterhead name.");
        const contact=await tx.contact.findFirst({where:{id:input.contactId,clientId:result.lead.clientId??"",archivedAt:null}});
        if(!contact?.email)throw new BadRequestException("Select a contact belonging to the quotation client.");
        this.delivery.assertRecipient(contact.email);
        const approval=await this.approval(tx,result);
        if(approval.required){
          const log=await tx.auditLog.findFirst({where:{entityType:"quote",entityId:id,action:"quote.approved",archivedAt:null},orderBy:[{createdAt:"desc"},{id:"desc"}]});
          const evidence=log?.diff as {approvedVersion?:number;policyId?:string|null;baseTotal?:string|null}|null|undefined;
          if(evidence?.approvedVersion!==row.version||evidence.policyId!==approval.policy.policyId||evidence.baseTotal!==approval.baseTotal)throw new ConflictException("Request and record quotation approval before issue.");
        }
        const reference=row.quoteNo+"-R"+row.revision;
        await this.delivery.stage(id,reference,snapshot,files);
        const documentFileId=await this.delivery.persist(tx,id,files,actor);
        const sentAt=new Date();
        const previous=await tx.quote.findMany({where:{quoteNo:row.quoteNo,leadId,revision:{lt:row.revision},sentAt:{not:null},status:{not:"SUPERSEDED"},archivedAt:null},select:{id:true,version:true,status:true}});
        for(const old of previous){
          await tx.quote.update({where:{id:old.id},data:{status:"SUPERSEDED",version:{increment:1},updatedById:actor}});
          await tx.quoteFollowUp.updateMany({where:{quoteId:old.id,status:"SCHEDULED"},data:{status:"CANCELLED",version:{increment:1},updatedById:actor}});
          await writeAudit(tx,{actorId:actor,action:"quote.superseded",entityType:"quote",entityId:old.id,diff:{replacementId:id}});
        }
        if(previous.some(old=>old.status==="ACCEPTED"))await invalidateProcurement(tx,leadId,actor,"accepted quotation superseded",true);
        await tx.quote.update({where:{id},data:{...fields,status:"SENT",sentAt,sentById:actor,documentFileId}});
        if(approval.policy.followUpDays.length)await tx.quoteFollowUp.createMany({data:approval.policy.followUpDays.map(days=>({leadId,quoteId:id,assignedToId:actor,scheduledAt:new Date(sentAt.getTime()+days*86400000),createdById:actor,updatedById:actor}))});
        // External mailbox delivery is last. Production exactly-once dispatch is deliberately not certified.
        const delivery=await this.delivery.deliver(contact.email,reference,files);
        await tx.post.create({data:{leadId,authorId:actor,kind:"SYSTEM",body:"Quotation "+reference+" sent to disposable mailbox.",createdById:actor,updatedById:actor}});
        await writeAudit(tx,{actorId:actor,action:"quote.sent.synthetic",entityType:"quote",entityId:id,diff:json(delivery)});
        return {leadVersion:input.leadVersion+1,quote:projection(await this.get(tx,leadId,id),true),delivery};
      },{timeout:90000});
    }catch(error){await this.delivery.cleanup(files);throw error;}
  }
  async decide(leadId:string,id:string,input:QuoteDecisionDto,actorId?:string){
    return this.database.prisma.$transaction(async tx=>{
      const access=await this.access(tx,actorId),actor=access.actor;
      if(!actor)throw new ForbiddenException("Select an existing commercial test operator.");
      await this.claimLead(tx,leadId,input.leadVersion,actor);
      const row=await this.get(tx,leadId,id);
      if(!row.sentAt||!row.validityDate||row.validityDate.toISOString().slice(0,10)<day(new Date()))throw new ConflictException("Only a current valid sent quotation can be accepted or rejected.");
      await this.claimQuote(tx,row,input.version,"SENT",actor);
      await tx.quote.update({where:{id},data:{status:input.status,acceptedAt:input.status==="ACCEPTED"?new Date():null}});
      if(input.status==="ACCEPTED"){
        await transitionClaimedLead(tx,leadId,"po_received",actor,"Customer accepted quotation "+row.quoteNo+"-R"+row.revision);
        const team=await tx.leadAssignee.findMany({where:{leadId,archivedAt:null},select:{userId:true}});
        await notify(tx,team.map(item=>item.userId),"stage","lead",leadId,{leadId,stage:"po_received"},actor);
      }
      await tx.quoteFollowUp.updateMany({where:{quoteId:id,status:"SCHEDULED"},data:{status:"CANCELLED",version:{increment:1},updatedById:actor}});
      await tx.post.create({data:{leadId,authorId:actor,kind:"SYSTEM",body:"Quotation "+row.quoteNo+"-R"+row.revision+" "+input.status.toLowerCase()+".",createdById:actor,updatedById:actor}});
      await writeAudit(tx,{actorId:actor,action:"quote."+input.status.toLowerCase(),entityType:"quote",entityId:id,diff:json({status:input.status,note:input.note??null})});
      return {leadVersion:input.leadVersion+1,quote:projection(await this.get(tx,leadId,id),true)};
    });
  }
  async completeFollowUp(leadId:string,id:string,input:QuoteFollowUpDto,actorId?:string){
    return this.database.prisma.$transaction(async tx=>{
      const access=await this.access(tx,actorId),actor=access.actor;
      if(!actor)throw new ForbiddenException("Select an existing commercial test operator.");
      const notes=input.notes.trim();
      if(!notes)throw new BadRequestException("Record the customer contact outcome.");
      await tx.$queryRaw`SELECT id FROM "leads" WHERE id=${leadId}::uuid FOR UPDATE`;
      await requireOpenHandover(tx,leadId);
      const row=await tx.quoteFollowUp.findFirst({where:{id,leadId,archivedAt:null,status:"SCHEDULED",quote:{status:"SENT",archivedAt:null}},include:{quote:{select:{quoteNo:true,revision:true}}}});
      if(!row)throw new ConflictException("Follow-up unavailable or completed.");
      const result=await tx.quoteFollowUp.updateMany({where:{id,leadId,version:input.version,status:"SCHEDULED",archivedAt:null},data:{status:"COMPLETED",completedAt:new Date(),notes,version:{increment:1},updatedById:actor}});
      if(!result.count)throw new ConflictException("Follow-up changed. Reload.");
      await tx.post.create({data:{leadId,authorId:actor,kind:"SYSTEM",body:"Customer contact recorded for quotation "+row.quote.quoteNo+"-R"+row.quote.revision+".",createdById:actor,updatedById:actor}});
      await writeAudit(tx,{actorId:actor,action:"quote.followup.completed",entityType:"quote_follow_up",entityId:id,diff:{notes,quoteId:row.quoteId}});
      return {completed:true};
    });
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
