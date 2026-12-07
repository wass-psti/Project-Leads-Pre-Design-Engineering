import { Injectable,Logger } from "@nestjs/common";
import type { OnModuleDestroy,OnModuleInit } from "@nestjs/common";
import { DatabaseService } from "../../database/database.module.js";
import { notify } from "./notifications.js";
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
   if(await tx.notification.findFirst({where:{userId:row.assignedToId,type:"due",entityType:"task",entityId:row.id,payload:{path:["dueKey"],equals:dueKey}}}))return;
   await notify(tx,[row.assignedToId],"due","task",row.id,{leadId:row.leadId,title:row.title,dueKey},null);
  });
  const followUps=await db.quoteFollowUp.findMany({where:{scheduledAt:{lte:now},status:"SCHEDULED",assignedToId:{not:null},archivedAt:null,quote:{status:"SENT",archivedAt:null},lead:{archivedAt:null}},select:{id:true,leadId:true}});
  for(const item of followUps)await db.$transaction(async tx=>{
   await tx.$queryRaw`SELECT id FROM "leads" WHERE id=${item.leadId}::uuid FOR UPDATE`;
   const row=await tx.quoteFollowUp.findFirst({where:{id:item.id,scheduledAt:{lte:now},status:"SCHEDULED",archivedAt:null,quote:{status:"SENT",archivedAt:null}}});
   if(!row?.assignedToId)return;
   const dueKey=row.scheduledAt.toISOString();
   if(await tx.notification.findFirst({where:{userId:row.assignedToId,type:"due",entityType:"quote_follow_up",entityId:row.id,payload:{path:["dueKey"],equals:dueKey}}}))return;
   await notify(tx,[row.assignedToId],"due","quote_follow_up",row.id,{leadId:row.leadId,title:"Quotation follow-up",dueKey},null);
  });
 }
}
