import type { Prisma } from "@plpde/database";
export const notificationDefaults={mention:true,reply:true,assignment:true,stage:true,due:true};
export type NotificationType=keyof typeof notificationDefaults;
export async function notify(tx:Prisma.TransactionClient,ids:string[],type:NotificationType,entityType:string,entityId:string,payload:Prisma.InputJsonValue,actor:string|null){
 const users=await tx.user.findMany({where:{id:{in:[...new Set(ids)].filter(id=>id!==actor)},status:"ACTIVE",archivedAt:null},select:{id:true,notificationPreferences:true}});
 const recipients=users.filter(user=>(user.notificationPreferences as Record<string,unknown>|null)?.[type]!==false);
 if(recipients.length)await tx.notification.createMany({data:recipients.map(user=>({userId:user.id,type,entityType,entityId,payload,channel:"in_app",createdById:actor,updatedById:actor}))});
}
