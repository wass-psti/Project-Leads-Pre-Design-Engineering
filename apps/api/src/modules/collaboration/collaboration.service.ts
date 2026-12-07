import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import type { Prisma } from "@plpde/database";
import { DatabaseService } from "../../database/database.module.js";
import { resolveActor,writeAudit } from "../lead-management/shared.js";
import { notify,notificationDefaults } from "./notifications.js";
import type { PostDto,EditPostDto,ReactionDto,PinDto,TaskDto,EditTaskDto,NotificationPreferencesDto } from "./collaboration.dto.js";

const postInclude={author:{select:{id:true,name:true}},mentions:{where:{archivedAt:null},select:{userId:true,mentionText:true}},reactions:{where:{archivedAt:null},select:{userId:true,emoji:true}}} satisfies Prisma.PostInclude;
const taskInclude={assignedTo:{select:{id:true,name:true}}} satisfies Prisma.TaskInclude;
const required=(value:string)=>{const text=value.trim();if(!text)throw new BadRequestException("Enter nonempty text.");return text;};
function day(now=new Date()){return new Date(now.getTime()+8*3600000).toISOString().slice(0,10);}
@Injectable()
export class CollaborationService {
 constructor(private readonly database:DatabaseService){}
 private async actor(tx:Prisma.TransactionClient,id?:string){
  const actor=await resolveActor(tx,id);
  if(!actor)throw new BadRequestException("Select a team member for attribution.");
  return actor;
 }
 private async lead(tx:Prisma.TransactionClient,id:string){
  const lead=await tx.lead.findFirst({where:{id,archivedAt:null},select:{id:true,name:true}});
  if(!lead)throw new NotFoundException("Lead not found.");
  return lead;
 }
 private async lock(tx:Prisma.TransactionClient,id:string){
  await tx.$queryRaw`SELECT id FROM "leads" WHERE id=${id}::uuid FOR UPDATE`;
  return this.lead(tx,id);
 }
 private async post(tx:Prisma.TransactionClient,leadId:string,id:string){
  const row=await tx.post.findFirst({where:{id,leadId,archivedAt:null},include:postInclude});
  if(!row)throw new NotFoundException("Post not found on this lead.");
  return row;
 }
 async activity(leadId:string,query?:string,actorId?:string){
  const tx=this.database.prisma;const actor=await resolveActor(tx,actorId);await this.lead(tx,leadId);
  const [posts,stages,rfqs]=await Promise.all([
   tx.post.findMany({where:{leadId,archivedAt:null},include:postInclude,orderBy:[{createdAt:"asc"},{id:"asc"}]}),
   tx.stageHistory.findMany({where:{leadId,archivedAt:null},include:{fromStage:{select:{label:true}},toStage:{select:{label:true}},changedBy:{select:{name:true}}}}),
   tx.rfq.findMany({where:{leadId},select:{id:true,rfqNo:true}})
  ]);
  // Historical stage/RFQ facts are projected once, not copied into Post. Quote and follow-up posts already exist.
  const events=await tx.auditLog.findMany({where:{entityType:"rfq",entityId:{in:rfqs.map(row=>row.id)},archivedAt:null,action:{in:["rfq.draft.saved","rfq.sent.synthetic","rfq.replied","rfq.cancelled","rfq.applied"]}},select:{id:true,entityId:true,action:true,createdAt:true}});
  const system=[
   ...stages.map(row=>({id:"stage:"+row.id,body:"Stage: "+(row.fromStage?.label??"Created")+" → "+row.toStage.label,createdAt:row.changedAt,authorName:row.changedBy?.name??"System"})),
   ...events.map(row=>({id:"rfq:"+row.id,body:"RFQ "+(rfqs.find(r=>r.id===row.entityId)?.rfqNo??"")+" · "+row.action.replace("rfq.","").replaceAll("."," "),createdAt:row.createdAt,authorName:"System"}))
  ];
  const search=query?.normalize("NFC").toLocaleLowerCase().trim()??"";
  const matches=(body:string)=>!search||body.normalize("NFC").toLocaleLowerCase().includes(search);
  // Return matching posts plus ancestors so filtered replies remain navigable.
  const selected=new Set(posts.filter(row=>matches(row.body)).map(row=>row.id));
  const map=new Map(posts.map(row=>[row.id,row]));
  for(const id of [...selected]){let parent=map.get(id)?.parentPostId;const seen=new Set<string>();while(parent&&!seen.has(parent)){seen.add(parent);selected.add(parent);parent=map.get(parent)?.parentPostId;}}
  return {actor,posts:posts.filter(row=>selected.has(row.id)),system:system.filter(row=>matches(row.body)).sort((a,b)=>a.createdAt.getTime()-b.createdAt.getTime())};
 }
 private async mentions(tx:Prisma.TransactionClient,postId:string,leadId:string,input:PostDto,actor:string,previous:string[]=[]){
  const ids=new Set(input.mentionIds??[]);
  for(const id of ids)await resolveActor(tx,id);
  if(input.everyone){const users=await tx.leadAssignee.findMany({where:{leadId,archivedAt:null,user:{status:"ACTIVE",archivedAt:null}},select:{userId:true}});for(const user of users)ids.add(user.userId);}
  await tx.postMention.updateMany({where:{postId,archivedAt:null,userId:{notIn:[...ids]}},data:{archivedAt:new Date(),updatedById:actor,version:{increment:1}}});
  for(const userId of ids)await tx.postMention.upsert({where:{postId_userId:{postId,userId}},create:{postId,userId,mentionText:input.everyone?"@everyone":null,createdById:actor,updatedById:actor},update:{archivedAt:null,mentionText:input.everyone?"@everyone":null,updatedById:actor,version:{increment:1}}});
  await notify(tx,[...ids].filter(id=>!previous.includes(id)),"mention","post",postId,{leadId},actor);
  return ids;
 }
 async createPost(leadId:string,input:PostDto,actorId?:string){
  return this.database.prisma.$transaction(async tx=>{
   const actor=await this.actor(tx,actorId);await this.lock(tx,leadId);
   const parent=input.parentPostId?await this.post(tx,leadId,input.parentPostId):null;
   const row=await tx.post.create({data:{leadId,authorId:actor,parentPostId:parent?.id??null,kind:parent?"REPLY":"UPDATE",body:required(input.body),languageHint:input.languageHint??null,createdById:actor,updatedById:actor}});
   const ids=await this.mentions(tx,row.id,leadId,input,actor);
   if(parent&&!ids.has(parent.authorId))await notify(tx,[parent.authorId],"reply","post",row.id,{leadId,parentPostId:parent.id},actor);
   await writeAudit(tx,{actorId:actor,action:"collaboration.post.created",entityType:"post",entityId:row.id,diff:{leadId,parentPostId:parent?.id??null}});
   return this.post(tx,leadId,row.id);
  });
 }
 async editPost(leadId:string,id:string,input:EditPostDto,actorId?:string){
  return this.database.prisma.$transaction(async tx=>{
   const actor=await this.actor(tx,actorId);await this.lock(tx,leadId);const row=await this.post(tx,leadId,id);
   const now=new Date();
   if(row.kind==="SYSTEM"||row.authorId!==actor||now.getTime()-row.createdAt.getTime()>900000)throw new ConflictException("Only the attributed author can edit a discussion within 15 minutes.");
   if(input.parentPostId!==undefined&&input.parentPostId!==row.parentPostId)throw new BadRequestException("A reply cannot be moved.");
   const changed=await tx.post.updateMany({where:{id,leadId,version:input.version,archivedAt:null},data:{body:required(input.body),languageHint:input.languageHint??row.languageHint,editedAt:now,updatedById:actor,version:{increment:1}}});
   if(!changed.count)throw new ConflictException("Post changed. Reload.");
   if(input.mentionIds!==undefined||input.everyone!==undefined)await this.mentions(tx,id,leadId,input,actor,row.mentions.map(item=>item.userId));
   await writeAudit(tx,{actorId:actor,action:"collaboration.post.edited",entityType:"post",entityId:id,diff:{before:row.body,after:input.body}});
   return this.post(tx,leadId,id);
  });
 }
 async reaction(leadId:string,id:string,input:ReactionDto,actorId?:string){
  return this.database.prisma.$transaction(async tx=>{
   const actor=await this.actor(tx,actorId);await this.post(tx,leadId,id);
   const key={postId:id,userId:actor,emoji:input.emoji};
   if(input.active)await tx.reaction.upsert({where:{postId_userId_emoji:key},create:{...key,createdById:actor,updatedById:actor},update:{archivedAt:null,updatedById:actor}});
   else await tx.reaction.updateMany({where:{...key,archivedAt:null},data:{archivedAt:new Date(),updatedById:actor}});
   return this.post(tx,leadId,id);
  });
 }
 async pin(leadId:string,id:string,input:PinDto,actorId?:string){
  return this.database.prisma.$transaction(async tx=>{
   const actor=await this.actor(tx,actorId);await this.post(tx,leadId,id);
   const result=await tx.post.updateMany({where:{id,leadId,version:input.version,archivedAt:null},data:{pinned:input.pinned,version:{increment:1},updatedById:actor}});
   if(!result.count)throw new ConflictException("Post changed.");
   await writeAudit(tx,{actorId:actor,action:"collaboration.post.pinned",entityType:"post",entityId:id,diff:{pinned:input.pinned}});
   return this.post(tx,leadId,id);
  });
 }
 async summarize(leadId:string,id:string){
  const tx=this.database.prisma;await this.post(tx,leadId,id);
  const all=await tx.post.findMany({where:{leadId,archivedAt:null,kind:{not:"SYSTEM"}},orderBy:{createdAt:"asc"},select:{id:true,parentPostId:true,body:true}});
  const ids=new Set([id]);let changed=true;while(changed){changed=false;for(const row of all)if(row.parentPostId&&ids.has(row.parentPostId)&&!ids.has(row.id)){ids.add(row.id);changed=true;}}
  const text=all.filter(row=>ids.has(row.id)).map(row=>row.body.slice(0,400));
  return {label:"Assistive extractive summary — review original discussion",status:text.slice(-3),blockers:text.filter(body=>/\b(blocked|blocker|pending|waiting|awaiting|delay|problema|hulat|kulang|wala pa)\b/i.test(body)).slice(-5),sourceIds:[...ids]};
 }
 async tasks(leadId:string){
  const tx=this.database.prisma;await this.lead(tx,leadId);
  return tx.task.findMany({where:{leadId,archivedAt:null},include:taskInclude,orderBy:[{createdAt:"asc"},{id:"asc"}]});
 }
 private async taskFields(tx:Prisma.TransactionClient,leadId:string,input:TaskDto,id?:string){
  if(input.assignedToId)await resolveActor(tx,input.assignedToId);
  if(input.sourcePostId)await this.post(tx,leadId,input.sourcePostId);
  const rows=await tx.task.findMany({where:{leadId,archivedAt:null},select:{id:true,parentTaskId:true,dependsOnTaskId:true}});
  const map=new Map(rows.map(row=>[row.id,row]));
  const links=[input.parentTaskId,input.dependsOnTaskId].filter((value):value is string=>Boolean(value));
  for(const link of links){
   if(!map.has(link))throw new BadRequestException("Task relationships must belong to this lead.");
   const pending=[link],seen=new Set<string>();
   while(pending.length){const current=pending.pop()!;if(current===id)throw new BadRequestException("Circular task relationship.");if(seen.has(current))continue;seen.add(current);const row=map.get(current);if(row?.parentTaskId)pending.push(row.parentTaskId);if(row?.dependsOnTaskId)pending.push(row.dependsOnTaskId);}
  }
  const startDate=input.startDate?new Date(input.startDate.slice(0,10)+"T00:00:00Z"):null;
  const dueDate=input.dueDate?new Date(input.dueDate.slice(0,10)+"T00:00:00Z"):null;
  if(startDate&&dueDate&&startDate>dueDate)throw new BadRequestException("Task start must not follow its due date.");
  return {title:required(input.title),description:input.description??null,assignedToId:input.assignedToId??null,startDate,dueDate,status:input.status,parentTaskId:input.parentTaskId??null,dependsOnTaskId:input.dependsOnTaskId??null};
 }
 async saveTask(leadId:string,input:TaskDto,actorId?:string,id?:string,version?:number){
  return this.database.prisma.$transaction(async tx=>{
   const actor=await resolveActor(tx,actorId);await this.lock(tx,leadId);
   const before=id?await tx.task.findFirst({where:{id,leadId,archivedAt:null}}):null;
   if(id&&!before)throw new NotFoundException("Task not found.");
   if(before&&input.sourcePostId!==undefined&&input.sourcePostId!==before.sourcePostId)throw new BadRequestException("Original post association is immutable.");
   const fields=await this.taskFields(tx,leadId,input,id);
   const data={...fields,completedAt:input.status==="DONE"?before?.completedAt??new Date():null,updatedById:actor};
   let taskId:string;
   if(before){
    if(version===undefined)throw new BadRequestException("Task version is required.");
    const result=await tx.task.updateMany({where:{id:before.id,leadId,version,archivedAt:null},data:{...data,version:{increment:1}}});
    if(!result.count)throw new ConflictException("Task changed. Reload.");
    taskId=before.id;
   }else{
    if(input.sourcePostId&&await tx.task.findFirst({where:{leadId,sourcePostId:input.sourcePostId,archivedAt:null}}))throw new ConflictException("A task has already been created from this post.");
    const row=await tx.task.create({data:{...data,leadId,sourcePostId:input.sourcePostId??null,createdById:actor}});
    taskId=row.id;
   }
   if(fields.assignedToId&&fields.assignedToId!==before?.assignedToId)await notify(tx,[fields.assignedToId],"assignment","task",taskId,{leadId,title:fields.title},actor);
   await writeAudit(tx,{actorId:actor,action:before?"collaboration.task.updated":"collaboration.task.created",entityType:"task",entityId:taskId,diff:{leadId,status:fields.status,assignedToId:fields.assignedToId}});
   return tx.task.findUniqueOrThrow({where:{id:taskId},include:taskInclude});
  });
 }
 async workload(actorId?:string){
  const tx=this.database.prisma;const actor=await resolveActor(tx,actorId);if(!actor)return [];
  const rows=await tx.task.findMany({where:{assignedToId:actor,archivedAt:null,status:{notIn:["DONE","CANCELLED"]},lead:{archivedAt:null}},include:{lead:{select:{id:true,name:true}}},orderBy:{dueDate:"asc"}});
  return rows.map(row=>({...row,overdue:row.dueDate!==null&&row.dueDate.toISOString().slice(0,10)<day()}));
 }
 async inbox(actorId?:string){
  const tx=this.database.prisma;const actor=await resolveActor(tx,actorId);
  if(!actor)return {items:[],unread:0,preferences:notificationDefaults};
  const [items,unread,user]=await Promise.all([tx.notification.findMany({where:{userId:actor,channel:"in_app",archivedAt:null},orderBy:{createdAt:"desc"},take:100}),tx.notification.count({where:{userId:actor,channel:"in_app",archivedAt:null,readAt:null}}),tx.user.findUniqueOrThrow({where:{id:actor},select:{notificationPreferences:true}})]);
  return {items,unread,preferences:{...notificationDefaults,...(user.notificationPreferences as object|null)}};
 }
 async preferences(input:NotificationPreferencesDto,actorId?:string){
  const tx=this.database.prisma;const actor=await this.actor(tx,actorId);
  await tx.user.update({where:{id:actor},data:{notificationPreferences:{...input},version:{increment:1},updatedById:actor}});
  return this.inbox(actor);
 }
 async read(id:string,read:boolean,actorId?:string){
  const tx=this.database.prisma;const actor=await this.actor(tx,actorId);
  const result=await tx.notification.updateMany({where:{id,userId:actor,channel:"in_app",archivedAt:null},data:{readAt:read?new Date():null,updatedById:actor,version:{increment:1}}});
  if(!result.count)throw new NotFoundException("Notification not found for selected operator.");
  return this.inbox(actor);
 }
}
