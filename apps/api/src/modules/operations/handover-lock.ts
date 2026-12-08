import { ConflictException } from "@nestjs/common";
import type { Prisma } from "@plpde/database";

// FR-N7: check after claiming/locking the lead, inside the same transaction.
export async function isHandoverLocked(tx:Prisma.TransactionClient,leadId:string){
  return !!await tx.lead.findFirst({where:{id:leadId,archivedAt:null,OR:[
    {stage:{key:"handed_over"}},{handover:{is:{completedAt:{not:null},archivedAt:null}}}
  ]},select:{id:true}});
}
export async function requireOpenHandover(tx:Prisma.TransactionClient,leadId:string){
  if(await isHandoverLocked(tx,leadId))throw new ConflictException("Handover is completed. An Admin must reopen it before changing the BOQ, quotation or purchase order.");
}
