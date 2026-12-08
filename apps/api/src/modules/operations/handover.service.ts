import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import type { Prisma } from "@plpde/database";
import { purchaseOrderVariance } from "@plpde/domain";
import { DatabaseService } from "../../database/database.module.js";
import { BoqService } from "../commercial/boq.service.js";
import { writeAudit } from "../lead-management/shared.js";
import { ProcurementService } from "./procurement.service.js";
import type { StagedProcurementFiles } from "./procurement.service.js";
import { invalidateProcurement } from "./procurement-evidence.js";
import { nextProjectCode, notifyProjectLifecycle, transitionClaimedLead } from "./project-lifecycle.js";
import type { HandoverVersionDto, ReopenHandoverDto, GenerateProcurementDto, ChecklistCompletionDto, ProjectManagerDto, PurchaseOrderDto, UpdatePurchaseOrderDto } from "./handover.dto.js";

const documentWhere = (leadId: string) => ({
  ownerType: "library_lead", ownerId: leadId, archivedAt: null,
  file: { status: "READY" as const, archivedAt: null, scannedAt: { not: null },
    mimeType: { in: ["application/pdf", "image/png", "image/jpeg"] } }
});
const activeDefinitions = { isActive: true, archivedAt: null };

@Injectable()
export class HandoverService {
  constructor(private readonly database: DatabaseService, private readonly boq: BoqService,private readonly procurement:ProcurementService) {}

  private async lead(tx: Prisma.TransactionClient, id: string) {
    const lead = await tx.lead.findFirst({where:{id,archivedAt:null},select:{id:true,version:true,stageId:true,stage:{select:{key:true}}}});
    if (!lead) throw new NotFoundException("Lead not found.");
    return lead;
  }

  private async claim(tx: Prisma.TransactionClient, leadId: string, version: number, actorId?: string) {
    const access = await this.boq.access(tx, actorId);
    if (!access.commercial || !access.actor) throw new ForbiddenException("Handover preparation requires the existing commercial costing context.");
    const lead = await this.lead(tx, leadId);
    if (lead.stage.key !== "po_received") throw new ConflictException("Move the lead to PO received before preparing handover.");
    if (lead.version !== version) throw new ConflictException("Lead changed. Reload the handover workspace.");
    const changed = await tx.lead.updateMany({where:{id:leadId,version,stageId:lead.stageId,archivedAt:null},data:{version:{increment:1},updatedById:access.actor}});
    if (!changed.count) throw new ConflictException("Lead changed. Reload the handover workspace.");
    if (await tx.handover.findFirst({where:{leadId,completedAt:{not:null}}})) throw new ConflictException("Handover is already completed.");
    return access.actor;
  }

  private async ensureHandover(tx: Prisma.TransactionClient, leadId: string, actor: string) {
    const row = await tx.handover.upsert({where:{leadId},create:{leadId,createdById:actor,updatedById:actor},update:{}});
    if (row.archivedAt) throw new ConflictException("Existing handover is archived.");
    const definitions = await tx.checklistItemDef.findMany({where:activeDefinitions,select:{id:true}});
    await tx.handoverChecklistItem.createMany({data:definitions.map(definition=>({handoverId:row.id,definitionId:definition.id,createdById:actor,updatedById:actor})),skipDuplicates:true});
    return row;
  }

  private async workspace(tx: Prisma.TransactionClient, leadId: string, actorId?: string) {
    const access = await this.boq.access(tx, actorId);
    const lead = await this.lead(tx, leadId);
    const [quotes, orders, handover, definitions, managers, currencies, attachments, project] = await Promise.all([
      tx.quote.findMany({where:{leadId,status:"ACCEPTED",archivedAt:null},select:{id:true,quoteNo:true,revision:true,currencyCode:true,grandTotal:true},orderBy:{createdAt:"desc"}}),
      tx.purchaseOrder.findMany({where:{leadId,archivedAt:null},orderBy:{createdAt:"asc"},select:{id:true,quoteId:true,poNo:true,poDate:true,amount:true,currencyCode:true,receivedFileId:true,varianceVsQuote:true,note:true,version:true,verifiedAt:true}}),
      tx.handover.findFirst({where:{leadId,archivedAt:null},select:{id:true,projectManagerId:true,completedAt:true,projectCode:true,procurementListGeneratedAt:true,checklistItems:{where:{archivedAt:null},select:{definitionId:true,isComplete:true,completedAt:true,completedBy:{select:{id:true,name:true}},notes:true}}}}),
      tx.checklistItemDef.findMany({where:activeDefinitions,orderBy:{sortOrder:"asc"},select:{id:true,key:true,label:true,isRequired:true,autoCheckRule:true}}),
      tx.user.findMany({where:{status:"ACTIVE",archivedAt:null},select:{id:true,name:true},orderBy:{name:"asc"}}),
      tx.currency.findMany({where:{isActive:true,archivedAt:null},select:{code:true,name:true},orderBy:{code:"asc"}}),
      tx.attachment.findMany({where:documentWhere(leadId),select:{id:true,fileId:true,fileVersion:true,file:{select:{originalName:true,checksum:true,scannedAt:true}}},orderBy:{createdAt:"desc"}}),
      tx.project.findFirst({where:{leadId,archivedAt:null},select:{id:true,projectCode:true,status:true,purchaseOrderId:true,projectManagerId:true,handoverId:true}})
    ]);
    const procurement=await this.procurement.status(tx,leadId,access.commercial);
    const checklist = definitions.map(definition=>{
      const item = handover?.checklistItems.find(row=>row.definitionId===definition.id);
      const complete=!!item?.isComplete&&(definition.autoCheckRule!=="procurement_list_generated"||!!procurement.generation);
      return {...definition,isComplete:complete,completedAt:complete?item?.completedAt??null:null,completedBy:complete?item?.completedBy??null:null,notes:item?.notes??null};
    });
    const blockers: string[] = [];
    if (lead.stage.key!=="po_received") blockers.push("Lead must be at PO received.");
    if (orders.length!==1) blockers.push("Exactly one active purchase order is needed for handover.");
    if(!orders[0]?.poNo.trim()||!orders[0]?.poDate)blockers.push("Enter the purchase order number and date.");
    if(!orders[0]?.verifiedAt)blockers.push("Complete purchase order verification.");
    if(!procurement.generation)blockers.push("Generate current procurement documents.");
    if (!definitions.length) blockers.push("Handover checklist definitions are unavailable.");
    const order=orders[0];
    if (order && (!quotes.some(quote=>quote.id===order.quoteId)||order.varianceVsQuote===null||(!order.varianceVsQuote.isZero()&&!order.note?.trim()))) blockers.push("Reconcile the purchase order against an accepted quotation.");
    if (!order?.receivedFileId||!attachments.some(row=>row.fileId===order.receivedFileId)) blockers.push("Associate a scanned purchase order document.");
    if (!managers.some(user=>user.id===handover?.projectManagerId)) blockers.push("Assign an active project manager.");
    for (const item of checklist) if(item.isRequired&&!item.isComplete) blockers.push(item.label);
    const editable=access.commercial&&!!access.actor&&lead.stage.key==="po_received"&&!handover?.completedAt;
    const locked=lead.stage.key==="handed_over"||!!handover?.completedAt;
    return {leadVersion:lead.version,stageKey:lead.stage.key,editable,locked,canReopen:locked&&!!project&&access.admin&&!!access.actor,project:project?{...project,quoteId:orders.find(row=>row.id===project.purchaseOrderId)?.quoteId??null}:null,quotes:quotes.map(row=>({...row,grandTotal:row.grandTotal.toString()})),
      orders:orders.map(row=>({...row,amount:row.amount.toString(),varianceVsQuote:row.varianceVsQuote?.toString()??null,
        convertedAmount:row.varianceVsQuote===null?null:quotes.find(quote=>quote.id===row.quoteId)?.grandTotal.plus(row.varianceVsQuote).toString()??null,
        attachmentId:attachments.find(file=>file.fileId===row.receivedFileId)?.id??null})),
      handover:handover?{id:handover.id,projectManagerId:handover.projectManagerId,completedAt:handover.completedAt,projectCode:handover.projectCode}:null,
      procurement,checklist,managers,currencies,attachments:attachments.map(row=>({id:row.id,filename:row.file.originalName,version:row.fileVersion,checksum:row.file.checksum,scannedAt:row.file.scannedAt})),blockers:locked?[]:blockers};
  }

  async get(leadId: string, actorId?: string) {
    return this.database.prisma.$transaction(tx=>this.workspace(tx,leadId,actorId),{isolationLevel:"RepeatableRead"});
  }

  // FR-N2: accepted quotation snapshot is the only authoritative conversion source.
  async saveOrder(leadId: string, input: PurchaseOrderDto, actorId?: string, id?: string) {
    return this.database.prisma.$transaction(async tx=>{
      const actor=await this.claim(tx,leadId,input.leadVersion,actorId);
      const quote=await tx.quote.findFirst({where:{id:input.quoteId,leadId,status:"ACCEPTED",archivedAt:null}});
      if (!quote) throw new BadRequestException("Select an accepted quotation for this lead.");
      const poNo=input.poNo.trim();
      if (!poNo) throw new BadRequestException("Enter a purchase order number.");
      const currency=await tx.currency.findFirst({where:{code:input.currencyCode,isActive:true,archivedAt:null}});
      if (!currency) throw new BadRequestException("Select an active purchase order currency.");
      let variance: ReturnType<typeof purchaseOrderVariance>;
      try {
        variance=purchaseOrderVariance({amount:input.amount,currencyCode:input.currencyCode,quoteGrandTotal:quote.grandTotal.toFixed(4),quoteCurrencyCode:quote.currencyCode,fxSnapshot:quote.fxSnapshot,note:input.note??null});
      } catch(reason) { throw new BadRequestException(reason instanceof Error?reason.message:"Purchase order reconciliation failed."); }
      if (!variance.ready) throw new BadRequestException("A variance note is required for a nonzero difference.");
      let receivedFileId: string|null=null;
      if(input.attachmentId){
        const attachment=await tx.attachment.findFirst({where:{...documentWhere(leadId),id:input.attachmentId},select:{fileId:true}});
        if(!attachment) throw new BadRequestException("Select a scanned purchase order document from this lead.");
        receivedFileId=attachment.fileId;
      }
      const fields={quoteId:quote.id,poNo,poDate:new Date(input.poDate+"T00:00:00Z"),amount:variance.amount,currencyCode:currency.code,receivedFileId,
        varianceVsQuote:variance.variance,note:variance.note,verifiedById:null,verifiedAt:null,updatedById:actor};
      let orderId: string;
      if(id){
        const prior=await tx.purchaseOrder.findFirst({where:{id,leadId,archivedAt:null},select:{quoteId:true}});
        if(prior&&prior.quoteId!==quote.id)await invalidateProcurement(tx,leadId,actor,"purchase order quotation changed",true);
        const changed=await tx.purchaseOrder.updateMany({where:{id,leadId,version:(input as UpdatePurchaseOrderDto).version,archivedAt:null},data:{...fields,version:{increment:1}}});
        if(!changed.count)throw new ConflictException("Purchase order changed or does not belong to this lead. Reload.");
        orderId=id;
      }else{
        if(await tx.purchaseOrder.findFirst({where:{leadId,archivedAt:null}}))throw new ConflictException("An active purchase order already exists. Edit the existing order.");
        orderId=(await tx.purchaseOrder.create({data:{...fields,leadId,createdById:actor}})).id;
      }
      const handover=await this.ensureHandover(tx,leadId,actor);
      await invalidateProcurement(tx,leadId,actor,"purchase order saved");
      await tx.handoverChecklistItem.updateMany({where:{handoverId:handover.id,definition:{key:{in:["po_checked","documents_transferred","procurement_list_issued"]}},isComplete:true},data:{isComplete:false,completedById:null,completedAt:null,version:{increment:1},updatedById:actor}});
      await tx.handover.update({where:{id:handover.id},data:{procurementListGeneratedAt:null,updatedById:actor,version:{increment:1}}});
      await writeAudit(tx,{actorId:actor,action:id?"handover.po.updated":"handover.po.created",entityType:"purchase_order",entityId:orderId,diff:{leadId,quoteId:quote.id,poNo,amount:variance.amount,currencyCode:currency.code,convertedAmount:variance.convertedAmount,variance:variance.variance,receivedFileId,note:variance.note}});
      return this.workspace(tx,leadId,actorId);
    });
  }

  async assignManager(leadId: string, input: ProjectManagerDto, actorId?: string) {
    return this.database.prisma.$transaction(async tx=>{
      const actor=await this.claim(tx,leadId,input.leadVersion,actorId);
      if(!await tx.user.findFirst({where:{id:input.projectManagerId,status:"ACTIVE",archivedAt:null}}))throw new BadRequestException("Select an active project manager.");
      const row=await this.ensureHandover(tx,leadId,actor);
      await tx.handover.update({where:{id:row.id},data:{projectManagerId:input.projectManagerId,updatedById:actor,version:{increment:1}}});
      await writeAudit(tx,{actorId:actor,action:"handover.manager.assigned",entityType:"handover",entityId:row.id,diff:{previous:row.projectManagerId,projectManagerId:input.projectManagerId}});
      return this.workspace(tx,leadId,actorId);
    });
  }

  // FR-N4: automatic items cannot be asserted by a manual checkbox.
  async completeItem(leadId: string, definitionId: string, input: ChecklistCompletionDto, actorId?: string) {
    return this.database.prisma.$transaction(async tx=>{
      const actor=await this.claim(tx,leadId,input.leadVersion,actorId);
      const definition=await tx.checklistItemDef.findFirst({where:{id:definitionId,...activeDefinitions}});
      if(!definition)throw new NotFoundException("Checklist definition unavailable.");
      if(definition.autoCheckRule)throw new BadRequestException("This checklist item requires system-generated evidence.");
      const row=await this.ensureHandover(tx,leadId,actor);
      const now=new Date();
      if(definition.key==="po_checked"){
        const orders=await tx.purchaseOrder.findMany({where:{leadId,archivedAt:null}});
        if(orders.length!==1||orders[0]?.varianceVsQuote===null||!orders[0]?.receivedFileId)throw new BadRequestException("Record and reconcile a scanned purchase order first.");
        const order=orders[0]!;
        if(input.isComplete&&(!order.quoteId||!await tx.quote.findFirst({where:{id:order.quoteId,leadId,status:"ACCEPTED",archivedAt:null}})||!await tx.attachment.findFirst({where:{...documentWhere(leadId),fileId:order.receivedFileId!}})))throw new BadRequestException("Accepted quotation or scanned purchase order document unavailable.");
        await tx.purchaseOrder.update({where:{id:order.id},data:{verifiedById:input.isComplete?actor:null,verifiedAt:input.isComplete?now:null,version:{increment:1},updatedById:actor}});
      }
      await tx.handoverChecklistItem.update({where:{handoverId_definitionId:{handoverId:row.id,definitionId}},data:{isComplete:input.isComplete,completedById:input.isComplete?actor:null,completedAt:input.isComplete?now:null,notes:input.notes?.trim()||null,version:{increment:1},updatedById:actor}});
      if(!input.isComplete&&["scope_boq_approved","po_checked"].includes(definition.key))await invalidateProcurement(tx,leadId,actor,"approval or review withdrawn");
      await writeAudit(tx,{actorId:actor,action:"handover.checklist.changed",entityType:"handover",entityId:row.id,diff:{definitionId,isComplete:input.isComplete,notes:input.notes??null}});
      return this.workspace(tx,leadId,actorId);
    });
  }

  async generateProcurement(leadId:string,input:GenerateProcurementDto,actorId?:string){
    const staged:StagedProcurementFiles=[];
    try{
      return await this.database.prisma.$transaction(async tx=>{
        const actor=await this.claim(tx,leadId,input.leadVersion,actorId);
        const row=await this.ensureHandover(tx,leadId,actor);
        await this.procurement.generate(tx,leadId,row.id,actor,input.confirmCurrentSuppliers,staged);
        return this.workspace(tx,leadId,actorId);
      },{timeout:150000});
    }catch(error){await this.procurement.cleanup(staged);throw error;}
  }

  async procurementDocument(leadId:string,format:string,actorId?:string){
    return this.database.prisma.$transaction(async tx=>{
      const access=await this.boq.access(tx,actorId);
      await this.lead(tx,leadId);
      return this.procurement.download(tx,leadId,access.commercial,format);
    },{isolationLevel:"RepeatableRead"});
  }

  // FR-N6: claim the lead, validate all persisted prerequisites, and commit
  // the project, immutable source associations, stage and notifications together.
  async complete(leadId:string,input:HandoverVersionDto,actorId?:string){
    return this.database.prisma.$transaction(async tx=>{
      const actor=await this.claim(tx,leadId,input.leadVersion,actorId);
      const ready=await this.workspace(tx,leadId,actorId);
      const handover=ready.handover,order=ready.orders[0];
      if(ready.blockers.length||!handover?.projectManagerId||!order?.quoteId)throw new ConflictException({message:"Handover is not ready.",missing:ready.blockers});
      const evidence=await this.procurement.conversionEvidence(tx,leadId);
      if(evidence.poId!==order.id||evidence.quoteId!==order.quoteId)throw new ConflictException("Procurement source does not match the purchase order.");
      const quote=await tx.quote.findFirst({where:{id:order.quoteId,leadId,status:"ACCEPTED",archivedAt:null}});
      if(!quote||!order.receivedFileId)throw new ConflictException("Accepted quotation or scanned purchase order is unavailable.");
      const variance=purchaseOrderVariance({amount:order.amount,currencyCode:order.currencyCode,quoteGrandTotal:quote.grandTotal.toFixed(4),quoteCurrencyCode:quote.currencyCode,fxSnapshot:quote.fxSnapshot,note:order.note});
      if(!variance.ready||order.varianceVsQuote===null||!quote.grandTotal.plus(variance.variance).eq(quote.grandTotal.plus(order.varianceVsQuote)))throw new ConflictException("Purchase order variance changed. Reconcile the order first.");
      const now=new Date();
      const existing=await tx.project.findUnique({where:{leadId}});
      if(existing&&(existing.archivedAt||existing.handoverId!==handover.id||existing.projectCode!==handover.projectCode))throw new ConflictException("Existing project identity requires reconciliation.");
      const projectCode=existing?.projectCode??await nextProjectCode(tx,now);
      if(!existing&&handover.projectCode&&handover.projectCode!==projectCode)throw new ConflictException("Existing handover project code requires reconciliation.");
      const project=existing?await tx.project.update({where:{id:existing.id},data:{purchaseOrderId:order.id,projectManagerId:handover.projectManagerId,updatedById:actor,version:{increment:1}}}):
        await tx.project.create({data:{leadId,handoverId:handover.id,purchaseOrderId:order.id,projectManagerId:handover.projectManagerId,projectCode,createdById:actor,updatedById:actor}});
      const documents=await tx.attachment.findMany({where:{archivedAt:null,OR:[{ownerType:"quote",ownerId:quote.id},{ownerType:"library_lead",ownerId:leadId}],file:{status:"READY",scannedAt:{not:null},archivedAt:null}},select:{id:true,fileId:true,ownerType:true,file:{select:{checksum:true}}}});
      await tx.handover.update({where:{id:handover.id},data:{projectCode,completedAt:now,completedById:actor,updatedById:actor,version:{increment:1}}});
      await transitionClaimedLead(tx,leadId,"handed_over",actor,"Hand over to execution",handover.projectManagerId);
      await writeAudit(tx,{actorId:actor,action:"handover.completed",entityType:"handover",entityId:handover.id,diff:{
        projectId:project.id,projectCode,leadId,quoteId:quote.id,quoteRevision:quote.revision,quoteVersion:quote.version,poId:order.id,poVersion:order.version,poFileId:order.receivedFileId,projectManagerId:handover.projectManagerId,
        procurement:evidence,documents:documents.map(row=>({attachmentId:row.id,fileId:row.fileId,ownerType:row.ownerType,checksum:row.file.checksum})),
        checklist:ready.checklist.filter(item=>item.isComplete).map(item=>({id:item.id,key:item.key,completedAt:item.completedAt?.toISOString()??null,completedById:item.completedBy?.id??null})),completedAt:now.toISOString(),recompletion:!!existing
      }});
      await notifyProjectLifecycle(tx,leadId,project.id,projectCode,handover.projectManagerId,actor,false);
      return this.workspace(tx,leadId,actorId);
    },{timeout:15000});
  }

  // FR-N7: reopening changes workflow state, not the previously issued project identity.
  async reopen(leadId:string,input:ReopenHandoverDto,actorId?:string){
    return this.database.prisma.$transaction(async tx=>{
      const access=await this.boq.access(tx,actorId);
      if(!access.admin||!access.actor)throw new ForbiddenException("Administrative reopening requires the existing Admin context.");
      const reason=input.reason.trim();
      if(!reason)throw new BadRequestException("Enter the reason for reopening the handover.");
      const lead=await this.lead(tx,leadId);
      if(lead.stage.key!=="handed_over"||lead.version!==input.leadVersion)throw new ConflictException("Handover state changed. Reload before reopening.");
      const claimed=await tx.lead.updateMany({where:{id:leadId,version:input.leadVersion,stageId:lead.stageId,archivedAt:null},data:{version:{increment:1},updatedById:access.actor}});
      if(!claimed.count)throw new ConflictException("Handover state changed. Reload before reopening.");
      const handover=await tx.handover.findFirst({where:{leadId,archivedAt:null,completedAt:{not:null}},include:{project:true}});
      const project=handover?.project;
      if(!handover||!project||project.archivedAt||!handover.projectManagerId||handover.projectCode!==project.projectCode)throw new ConflictException("Completed project association is unavailable.");
      await tx.handover.update({where:{id:handover.id},data:{completedAt:null,completedById:null,updatedById:access.actor,version:{increment:1}}});
      await transitionClaimedLead(tx,leadId,"po_received",access.actor,"Admin reopened handover: "+reason);
      await writeAudit(tx,{actorId:access.actor,action:"handover.reopened",entityType:"handover",entityId:handover.id,diff:{projectId:project.id,projectCode:project.projectCode,reason,previousCompletedAt:handover.completedAt?.toISOString()??null}});
      await notifyProjectLifecycle(tx,leadId,project.id,project.projectCode,handover.projectManagerId,access.actor,true);
      return this.workspace(tx,leadId,actorId);
    },{timeout:15000});
  }
}
