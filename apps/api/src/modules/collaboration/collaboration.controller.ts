import { Body,Controller,Get,Headers,Param,ParseUUIDPipe,Patch,Post,Query } from "@nestjs/common";
import { ApiHeader,ApiTags } from "@nestjs/swagger";
import { PostDto,EditPostDto,ReactionDto,PinDto,TaskDto,EditTaskDto,NotificationPreferencesDto,ReadNotificationDto } from "./collaboration.dto.js";
import { CollaborationService } from "./collaboration.service.js";

@ApiTags("Collaboration")
@ApiHeader({name:"x-actor-id",required:false,description:"Optional active team member ID used for audit attribution."})
@Controller()
export class CollaborationController {
 constructor(private readonly service:CollaborationService){}
 @Get("leads/:leadId/activity")
 activity(@Param("leadId",ParseUUIDPipe) leadId:string,@Query("q") query?:string,@Headers("x-actor-id") actorId?:string){
  return this.service.activity(leadId,query,actorId);
 }
 @Post("leads/:leadId/activity")
 createPost(@Param("leadId",ParseUUIDPipe) leadId:string,@Body() input:PostDto,@Headers("x-actor-id") actorId?:string){
  return this.service.createPost(leadId,input,actorId);
 }
 @Patch("leads/:leadId/activity/:id")
 editPost(@Param("leadId",ParseUUIDPipe) leadId:string,@Param("id",ParseUUIDPipe) id:string,@Body() input:EditPostDto,@Headers("x-actor-id") actorId?:string){
  return this.service.editPost(leadId,id,input,actorId);
 }
 @Post("leads/:leadId/activity/:id/reaction")
 reaction(@Param("leadId",ParseUUIDPipe) leadId:string,@Param("id",ParseUUIDPipe) id:string,@Body() input:ReactionDto,@Headers("x-actor-id") actorId?:string){
  return this.service.reaction(leadId,id,input,actorId);
 }
 @Post("leads/:leadId/activity/:id/pin")
 pin(@Param("leadId",ParseUUIDPipe) leadId:string,@Param("id",ParseUUIDPipe) id:string,@Body() input:PinDto,@Headers("x-actor-id") actorId?:string){
  return this.service.pin(leadId,id,input,actorId);
 }
 @Get("leads/:leadId/activity/:id/summary")
 summarize(@Param("leadId",ParseUUIDPipe) leadId:string,@Param("id",ParseUUIDPipe) id:string){
  return this.service.summarize(leadId,id);
 }
 @Get("leads/:leadId/work-tasks")
 tasks(@Param("leadId",ParseUUIDPipe) leadId:string){
  return this.service.tasks(leadId);
 }
 @Post("leads/:leadId/work-tasks")
 createTask(@Param("leadId",ParseUUIDPipe) leadId:string,@Body() input:TaskDto,@Headers("x-actor-id") actorId?:string){
  return this.service.saveTask(leadId,input,actorId);
 }
 @Patch("leads/:leadId/work-tasks/:id")
 editTask(@Param("leadId",ParseUUIDPipe) leadId:string,@Param("id",ParseUUIDPipe) id:string,@Body() input:EditTaskDto,@Headers("x-actor-id") actorId?:string){
  return this.service.saveTask(leadId,input,actorId,id,input.version);
 }
 @Get("collaboration/workload")
 workload(@Headers("x-actor-id") actorId?:string){
  return this.service.workload(actorId);
 }
 @Get("collaboration/notifications")
 inbox(@Headers("x-actor-id") actorId?:string){
  return this.service.inbox(actorId);
 }
 @Patch("collaboration/notifications/preferences")
 preferences(@Body() input:NotificationPreferencesDto,@Headers("x-actor-id") actorId?:string){
  return this.service.preferences(input,actorId);
 }
 @Patch("collaboration/notifications/:id")
 read(@Param("id",ParseUUIDPipe) id:string,@Body() input:ReadNotificationDto,@Headers("x-actor-id") actorId?:string){
  return this.service.read(id,input.read,actorId);
 }
}
