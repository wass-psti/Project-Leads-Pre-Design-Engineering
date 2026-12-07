import { Injectable,Logger } from "@nestjs/common";
import type { OnModuleDestroy,OnModuleInit } from "@nestjs/common";
import type { Prisma } from "@plpde/database";
import { DatabaseService } from "../../database/database.module.js";
import { notify } from "./notifications.js";
type DueItem={leadId:string;id:string;entityType:string;title:string;dueKey:string;recipients:string[]};
async function notifyDue(tx:Prisma.TransactionClient,item:DueItem){
 const existing=await tx.notification.findMany({where:{userId:{in:item.recipients},type:"due",entityType:item.entityType,entityId:item.id,channel:"in_app",payload:{path:["dueKey"],equals:item.dueKey}},select:{userId:true}});
 const delivered=new Set(existing.map(row=>row.userId));
 await notify(tx,item.recipients.filter(id=>!delivered.has(id)),"due",item.entityType,item.id,{leadId:item.leadId,title:item.title,dueKey:item.dueKey},null);
}
@Injectable()
export class CollaborationScheduler implements OnModuleInit,OnModuleDestroy{
 private readonly logger=new Logger(CollaborationScheduler.name);
 private timer:ReturnType<typeof setInterval>|null=null;
 private active:Promise<void>|null=null;
 constructor(private readonly database:DatabaseService){}
 onModuleInit(){if(process.env.COLLABORATION_SCHEDULER_ENABLED!=="true")return;this.timer=setInterval(()=>this.tick(),process.env.CI==="true"?1000:60000);this.timer.unref();this.tick();}
 async onModuleDestroy(){if(this.timer)clearInterval(this.timer);await this.active;}
 private tick(){if(this.active)return;this.active=this.runDue(new Date()).then(()=>{}).catch(error=>this.logger.error("In-app due processing failed",error instanceof Error?error.message:String(error))).finally(()=>{this.active=null;});}
 async runDue(now:Date){
  const db=this.database.prisma,today=new Date(new Date(now.getTime()+8*3600000).toISOString().slice(0,10)+"T00:00:00Z");
  const candidates=await db.task.findMany({where:{dueDate:{lte:today},assignedToId:{not:null},status:{notIn:["DONE","CANCELLED"]},archivedAt:null,lead:{archivedAt:null}},select:{id:true,leadId:true}});
  for(const item of candidates)await db.$transaction(async tx=>{
   await tx.$queryRaw`SELECT id FROM "leads" WHERE id=${item.leadId}::uuid FOR UPDATE`;
   const row=await tx.task.findFirst({where:{id:item.id,archivedAt:null,dueDate:{lte:today},assignedToId:{not:null},status:{notIn:["DONE","CANCELLED"]}}});
   if(!row?.assignedToId||!row.dueDate)return;
   const dueKey=row.dueDate.toISOString().slice(0,10);
   await notifyDue(tx,{leadId:row.leadId,id:row.id,entityType:"task",title:row.title,dueKey,recipients:[row.assignedToId]});
  });
  const followUps=await db.quoteFollowUp.findMany({where:{scheduledAt:{lte:now},status:"SCHEDULED",archivedAt:null,quote:{status:"SENT",archivedAt:null},lead:{archivedAt:null}},select:{id:true,leadId:true}});
  for(const item of followUps)await db.$transaction(async tx=>{
   await tx.$queryRaw`SELECT id FROM "leads" WHERE id=${item.leadId}::uuid FOR UPDATE`;
   const row=await tx.quoteFollowUp.findFirst({where:{id:item.id,scheduledAt:{lte:now},status:"SCHEDULED",archivedAt:null,quote:{status:"SENT",archivedAt:null}},include:{quote:{select:{sentById:true}}}});
   const recipient=row?.assignedToId??row?.quote.sentById;
   if(!row||!recipient)return;
   await notifyDue(tx,{leadId:row.leadId,id:row.id,entityType:"quote_follow_up",title:"Quotation follow-up",dueKey:row.scheduledAt.toISOString(),recipients:[recipient]});
  });
  await this.runOperationalDue(now,today);
 }
 private async runOperationalDue(now:Date,today:Date){
  const db=this.database.prisma;
  const activeLead={archivedAt:null,stage:{key:{notIn:["lost","handed_over"]}}};
  const visitWhere={scheduledAt:{lte:now},status:"PLANNED" as const,archivedAt:null,lead:activeLead};
  const tenderWhere={deadline:{lte:now},status:"PREPARING" as const,archivedAt:null,lead:activeLead};
  const rfqWhere={replyDueDate:{lte:today},status:"SENT" as const,archivedAt:null,lead:activeLead};
  const registerWhere={dueDate:{lte:today},status:{in:["OPEN","MONITORING"] as ("OPEN"|"MONITORING")[]},archivedAt:null,lead:activeLead};
  const deliverableWhere={dueDate:{lte:today},status:{not:"APPROVED" as const},archivedAt:null,lead:activeLead};
  const leadWhere={...activeLead,dueDate:{lte:today}};
  const [visits,tenders,rfqs,register,deliverables,leads]=await Promise.all([
   db.siteVisit.findMany({where:visitWhere,select:{leadId:true}}),
   db.preBidSubmission.findMany({where:tenderWhere,select:{leadId:true}}),
   db.rfq.findMany({where:rfqWhere,select:{leadId:true}}),
   db.engineeringRegisterItem.findMany({where:registerWhere,select:{leadId:true}}),
   db.designDeliverable.findMany({where:deliverableWhere,select:{leadId:true}}),
   db.lead.findMany({where:leadWhere,select:{id:true}})
  ]);
  const ids=new Set([...visits,...tenders,...rfqs,...register,...deliverables].map(row=>row.leadId).concat(leads.map(row=>row.id)));
  for(const leadId of ids)await db.$transaction(async tx=>{
   await tx.$queryRaw`SELECT id FROM "leads" WHERE id=${leadId}::uuid FOR UPDATE`;
   const lead=await tx.lead.findFirst({where:{id:leadId,...activeLead},select:{id:true,name:true,dueDate:true,assignees:{where:{archivedAt:null,user:{status:"ACTIVE",archivedAt:null}},select:{userId:true}}}});
   if(!lead)return;
   const team=lead.assignees.map(row=>row.userId);
   const [dueVisits,dueTenders,dueRfqs,dueRegister,dueDeliverables]=await Promise.all([
    tx.siteVisit.findMany({where:{leadId,...visitWhere}}),
    tx.preBidSubmission.findMany({where:{leadId,...tenderWhere}}),
    tx.rfq.findMany({where:{leadId,...rfqWhere}}),
    tx.engineeringRegisterItem.findMany({where:{leadId,...registerWhere}}),
    tx.designDeliverable.findMany({where:{leadId,...deliverableWhere}})
   ]);
   const items:DueItem[]=[
    ...dueVisits.map(row=>({leadId,id:row.id,entityType:"site_visit",title:"Site visit due",dueKey:row.scheduledAt.toISOString(),recipients:team})),
    ...dueTenders.map(row=>({leadId,id:row.id,entityType:"pre_bid",title:"Tender submission due",dueKey:row.deadline!.toISOString(),recipients:team})),
    ...dueRfqs.map(row=>({leadId,id:row.id,entityType:"rfq",title:"Supplier RFQ response due: "+row.rfqNo,dueKey:row.replyDueDate!.toISOString().slice(0,10),recipients:row.sentById?[row.sentById]:team})),
    ...dueRegister.map(row=>({leadId,id:row.id,entityType:"engineering_item",title:row.title,dueKey:row.dueDate!.toISOString().slice(0,10),recipients:row.ownerId?[row.ownerId]:team})),
    ...dueDeliverables.map(row=>({leadId,id:row.id,entityType:"design_deliverable",title:row.title,dueKey:row.dueDate!.toISOString().slice(0,10),recipients:team}))
   ];
   if(lead.dueDate&&lead.dueDate<=today)items.push({leadId,id:leadId,entityType:"lead",title:lead.name,dueKey:lead.dueDate.toISOString().slice(0,10),recipients:team});
   for(const item of items)if(item.recipients.length)await notifyDue(tx,item);
  });
 }
}
