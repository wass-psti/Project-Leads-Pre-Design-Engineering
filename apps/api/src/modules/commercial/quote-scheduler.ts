import { Injectable, Logger } from "@nestjs/common";
import type { OnModuleInit, OnModuleDestroy } from "@nestjs/common";
import { DatabaseService } from "../../database/database.module.js";
import { isHandoverLocked } from "../operations/handover-lock.js";
import { writeAudit } from "../lead-management/shared.js";

export function manilaDay(date:Date){
 const parts=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Manila",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(date);
 const value=(type:string)=>parts.find(part=>part.type===type)?.value;
 return value("year")+"-"+value("month")+"-"+value("day");
}
@Injectable()
export class QuoteScheduler implements OnModuleInit,OnModuleDestroy{
 private readonly logger=new Logger(QuoteScheduler.name);
 private timer:ReturnType<typeof setInterval>|null=null;
 private active:Promise<void>|null=null;
 constructor(private readonly database:DatabaseService){}
 onModuleInit(){
  if(process.env.QUOTE_SCHEDULER_ENABLED!=="true")return;
  const interval=process.env.CI==="true"?1000:60000;
  this.timer=setInterval(()=>this.tick(),interval);this.timer.unref();this.tick();
 }
 async onModuleDestroy(){
  if(this.timer)clearInterval(this.timer);
  await this.active;
 }
 private tick(){
  if(this.active)return;
  this.active=this.runDue(new Date()).then(()=>{}).catch(error=>this.logger.error("Quotation scheduled processing failed",error instanceof Error?error.message:String(error))).finally(()=>{this.active=null;});
 }
 async runDue(now:Date){
  const tx=this.database.prisma,today=new Date(manilaDay(now)+"T00:00:00Z");
  let expired=0,reminders=0;
  const candidates=await tx.quote.findMany({where:{status:"SENT",validityDate:{lt:today},archivedAt:null},select:{id:true,leadId:true,version:true}});
  for(const quote of candidates){
   const changed=await tx.$transaction(async transaction=>{
    // Same lead-first lock order as quote issue and customer decision.
    await transaction.$queryRaw`SELECT id FROM "leads" WHERE id=${quote.leadId}::uuid FOR UPDATE`;
    if(await isHandoverLocked(transaction,quote.leadId))return false;
    const result=await transaction.quote.updateMany({where:{id:quote.id,version:quote.version,status:"SENT",validityDate:{lt:today},archivedAt:null},data:{status:"EXPIRED",version:{increment:1}}});
    if(!result.count)return false;
    await transaction.lead.update({where:{id:quote.leadId},data:{version:{increment:1}}});
    await transaction.quoteFollowUp.updateMany({where:{quoteId:quote.id,status:"SCHEDULED"},data:{status:"CANCELLED",version:{increment:1}}});
    await writeAudit(transaction,{actorId:null,action:"quote.expired",entityType:"quote",entityId:quote.id,diff:{processedAt:now.toISOString(),validityCutoff:today.toISOString()}});
    return true;
   });
   if(changed)expired++;
  }
  const due=await tx.quoteFollowUp.findMany({where:{status:"SCHEDULED",scheduledAt:{lte:now},archivedAt:null,quote:{status:"SENT",archivedAt:null}},select:{id:true,leadId:true,quoteId:true,version:true}});
  for(const item of due){
   const changed=await tx.$transaction(async transaction=>{
    await transaction.$queryRaw`SELECT id FROM "leads" WHERE id=${item.leadId}::uuid FOR UPDATE`;
    if(await isHandoverLocked(transaction,item.leadId))return false;
    if(await transaction.auditLog.findFirst({where:{entityType:"quote_follow_up",entityId:item.id,action:"quote.followup.reminded",archivedAt:null},select:{id:true}}))return false;
    const row=await transaction.quoteFollowUp.findFirst({where:{id:item.id,version:item.version,status:"SCHEDULED",scheduledAt:{lte:now},archivedAt:null,quote:{status:"SENT",archivedAt:null}},include:{quote:{select:{quoteNo:true,revision:true,sentById:true}}}});
    if(!row)return false;
    const actor=row.assignedToId??row.quote.sentById;
    if(!actor)return false;
    const result=await transaction.quoteFollowUp.updateMany({where:{id:item.id,version:item.version,status:"SCHEDULED",archivedAt:null},data:{version:{increment:1}}});
    if(!result.count)return false;
    // Persist the reminder in the lead activity feed; contact completion is a separate action.
    await transaction.post.create({data:{leadId:item.leadId,authorId:actor,kind:"SYSTEM",body:"Scheduled follow-up due for quotation "+row.quote.quoteNo+"-R"+row.quote.revision+".",createdById:null,updatedById:null}});
    await writeAudit(transaction,{actorId:null,action:"quote.followup.reminded",entityType:"quote_follow_up",entityId:item.id,diff:{processedAt:now.toISOString(),quoteId:item.quoteId}});
    return true;
   });
   if(changed)reminders++;
  }
  return {expired,reminders};
 }
}
