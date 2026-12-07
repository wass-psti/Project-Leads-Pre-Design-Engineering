import type { Prisma } from "@plpde/database";
import { writeAudit } from "../lead-management/shared.js";

// Called inside the existing lead-version transaction. Preserve historical
// generated files and audit evidence; only revoke current readiness.
export async function invalidateProcurement(tx:Prisma.TransactionClient,leadId:string,actorId:string|null,reason:string,scopeChanged=false){
  const handover=await tx.handover.findFirst({where:{leadId,archivedAt:null,completedAt:null},select:{id:true,procurementListGeneratedAt:true}});
  if(!handover)return;
  const changed=await tx.handoverChecklistItem.updateMany({
    where:{handoverId:handover.id,archivedAt:null,isComplete:true,definition:{OR:[
      {autoCheckRule:"procurement_list_generated"},...(scopeChanged?[{key:"scope_boq_approved"}]:[])
    ]}},
    data:{isComplete:false,completedAt:null,completedById:null,updatedById:actorId,version:{increment:1}}
  });
  if(!changed.count&&!handover.procurementListGeneratedAt)return;
  await tx.handover.update({where:{id:handover.id},data:{procurementListGeneratedAt:null,updatedById:actorId,version:{increment:1}}});
  await writeAudit(tx,{actorId,action:"handover.procurement.invalidated",entityType:"handover",entityId:handover.id,diff:{reason,scopeChanged,previousGeneration:handover.procurementListGeneratedAt?.toISOString()??null}});
}
