import { ConflictException } from "@nestjs/common";
import type { Prisma } from "@plpde/database";
import { writeAudit } from "../lead-management/shared.js";
import { manilaDay } from "../commercial/quote-scheduler.js";

// FR-N6: allocate only inside the conversion transaction, across all leads.
export async function nextProjectCode(tx:Prisma.TransactionClient,now:Date){
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(710603)::text AS locked`;
  const prefix="PRJ-"+manilaDay(now).slice(0,4)+"-";
  const [projects,handovers]=await Promise.all([
    tx.project.findMany({where:{projectCode:{startsWith:prefix}},select:{projectCode:true}}),
    tx.handover.findMany({where:{projectCode:{startsWith:prefix}},select:{projectCode:true}})
  ]);
  let maximum=0;
  for(const row of [...projects,...handovers]){
    const suffix=row.projectCode?.slice(prefix.length)??"";
    if(/^\d+$/.test(suffix))maximum=Math.max(maximum,Number(suffix));
  }
  if(!Number.isSafeInteger(maximum)||maximum>=999999999)throw new ConflictException("Project numbering exhausted.");
  return prefix+String(maximum+1).padStart(3,"0");
}

// Caller owns a versioned lead claim. Do not increment the lead version twice.
export async function transitionClaimedLead(tx:Prisma.TransactionClient,leadId:string,targetKey:string,actor:string,reason:string,managerId?:string){
  const lead=await tx.lead.findUniqueOrThrow({where:{id:leadId},include:{stage:true}});
  const target=await tx.stageDefinition.findFirst({where:{key:targetKey,isActive:true,archivedAt:null}});
  if(!target)throw new ConflictException("The required pipeline stage is unavailable.");
  await tx.lead.update({where:{id:leadId},data:{stageId:target.id,updatedById:actor,...(managerId?{projectManagerId:managerId}:{})}});
  if(target.id===lead.stageId)return;
  await tx.stageHistory.create({data:{leadId,fromStageId:lead.stageId,toStageId:target.id,changedById:actor,createdById:actor,reason}});
  await writeAudit(tx,{actorId:actor,action:"lead.stage.changed",entityType:"lead",entityId:leadId,diff:{from:lead.stage.key,to:targetKey,reason}});
}

// Mandatory handover lifecycle notices are in-app only; deduplicate active
// recipients and retain the acting manager as a recipient when applicable.
export async function notifyProjectLifecycle(tx:Prisma.TransactionClient,leadId:string,projectId:string,projectCode:string,managerId:string,actor:string,reopened:boolean){
  const assignments=reopened?[]:await tx.leadAssignee.findMany({where:{leadId,archivedAt:null},select:{userId:true}});
  const users=await tx.user.findMany({where:{id:{in:[...new Set([managerId,...assignments.map(row=>row.userId)])]},status:"ACTIVE",archivedAt:null},select:{id:true}});
  if(users.length)await tx.notification.createMany({data:users.map(user=>({userId:user.id,type:"stage",entityType:"lead",entityId:leadId,channel:"in_app",payload:{leadId,projectId,projectCode,stage:reopened?"po_received":"handed_over",event:reopened?"handover.reopened":"handover.completed"},createdById:actor,updatedById:actor}))});
}
