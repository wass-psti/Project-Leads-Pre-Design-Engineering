import { Body,Controller,Get,Headers,Param,ParseUUIDPipe,Patch,Post } from "@nestjs/common";
import { ApiHeader,ApiTags } from "@nestjs/swagger";
import { RecordVersionDto } from "./catalog.dto.js";
import { ApplyRfqDto,RfqDraftDto,RfqImportDto,RfqReplyDto,SendRfqDto,UpdateRfqDraftDto } from "./rfq.dto.js";
import { RfqService } from "./rfq.service.js";

@ApiTags("Supplier RFQs")
@ApiHeader({name:"x-actor-id",required:false,description:"Optional active team member ID used for audit attribution."})
@Controller("rfqs")
export class RfqController{
 constructor(private readonly rfqs:RfqService){}
 @Get("access")
 availability(@Headers("x-actor-id") actorId?:string){
  return this.rfqs.availability(actorId);
 }

 @Get()
 list(@Headers("x-actor-id") actorId?:string){
  return this.rfqs.list(actorId);
 }

 @Post()
 create(@Body() input:RfqDraftDto,@Headers("x-actor-id") actorId?:string){
  return this.rfqs.create(input,actorId);
 }

 @Patch(":id")
 update(@Param("id",ParseUUIDPipe) id:string,@Body() input:UpdateRfqDraftDto,@Headers("x-actor-id") actorId?:string){
  return this.rfqs.update(id,input,actorId);
 }

 @Get(":id/document")
 document(@Param("id",ParseUUIDPipe) id:string,@Headers("x-actor-id") actorId?:string){
  return this.rfqs.document(id,actorId);
 }

 @Post(":id/send")
 send(@Param("id",ParseUUIDPipe) id:string,@Body() input:SendRfqDto,@Headers("x-actor-id") actorId?:string){
  return this.rfqs.send(id,input,actorId);
 }

 @Patch(":id/reply")
 reply(@Param("id",ParseUUIDPipe) id:string,@Body() input:RfqReplyDto,@Headers("x-actor-id") actorId?:string){
  return this.rfqs.reply(id,input,actorId);
 }

 @Post(":id/reply/preview")
 previewImport(@Param("id",ParseUUIDPipe) id:string,@Body() input:RfqImportDto,@Headers("x-actor-id") actorId?:string){
  return this.rfqs.previewImport(id,input,actorId);
 }

 @Post(":id/reply/import")
 importReply(@Param("id",ParseUUIDPipe) id:string,@Body() input:RfqImportDto,@Headers("x-actor-id") actorId?:string){
  return this.rfqs.importReply(id,input,actorId);
 }

 @Post(":id/finalize")
 finalize(@Param("id",ParseUUIDPipe) id:string,@Body() input:RecordVersionDto,@Headers("x-actor-id") actorId?:string){
  return this.rfqs.finalize(id,input,actorId);
 }

 @Post(":id/cancel")
 cancel(@Param("id",ParseUUIDPipe) id:string,@Body() input:RecordVersionDto,@Headers("x-actor-id") actorId?:string){
  return this.rfqs.cancel(id,input,actorId);
 }

 @Get("compare/:leadId")
 compare(@Param("leadId",ParseUUIDPipe) id:string,@Headers("x-actor-id") actorId?:string){
  return this.rfqs.compare(id,actorId);
 }

 @Post(":id/apply")
 apply(@Param("id",ParseUUIDPipe) id:string,@Body() input:ApplyRfqDto,@Headers("x-actor-id") actorId?:string){
  return this.rfqs.apply(id,input,actorId);
 }
 @Get("scorecards")
 scorecards(@Headers("x-actor-id") actorId?:string){
  return this.rfqs.scorecards(actorId);
 }
}
