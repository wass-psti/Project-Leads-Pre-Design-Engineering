import { Body,Controller,Get,Headers,Param,ParseUUIDPipe,Patch,Post } from "@nestjs/common";
import { ApiHeader,ApiTags } from "@nestjs/swagger";
import { QuoteActionDto,QuoteDecisionDto,QuoteDraftDto,QuoteFollowUpDto,QuotePolicyDto,QuoteSendDto,QuoteTaxDto,QuoteUpdateDto } from "./quote.dto.js";
import { QuoteService } from "./quote.service.js";

@ApiTags("Quotations")
@ApiHeader({name:"x-actor-id",required:false,description:"Optional active team member ID used for audit attribution."})
@Controller("leads/:leadId/quotes")
export class QuoteController {
 constructor(private readonly quotes:QuoteService){}
 @Get()
 list(@Param("leadId",ParseUUIDPipe) leadId:string,@Headers("x-actor-id") actorId?:string){
  return this.quotes.list(leadId,actorId);
 }

 @Post("preview")
 preview(@Param("leadId",ParseUUIDPipe) leadId:string,@Body() input:QuoteDraftDto,@Headers("x-actor-id") actorId?:string){
  return this.quotes.preview(leadId,input,actorId);
 }

 @Post()
 create(@Param("leadId",ParseUUIDPipe) leadId:string,@Body() input:QuoteDraftDto,@Headers("x-actor-id") actorId?:string){
  return this.quotes.create(leadId,input,actorId);
 }

 @Patch(":id")
 update(@Param("leadId",ParseUUIDPipe) leadId:string,@Param("id",ParseUUIDPipe) id:string,@Body() input:QuoteUpdateDto,@Headers("x-actor-id") actorId?:string){
  return this.quotes.update(leadId,id,input,actorId);
 }

 @Post(":id/revise")
 revise(@Param("leadId",ParseUUIDPipe) leadId:string,@Param("id",ParseUUIDPipe) id:string,@Body() input:QuoteDraftDto,@Headers("x-actor-id") actorId?:string){
  return this.quotes.create(leadId,input,actorId,id);
 }
 @Get(":id/document/:format")
 document(@Param("leadId",ParseUUIDPipe) leadId:string,@Param("id",ParseUUIDPipe) id:string,@Param("format") format:string,@Headers("x-actor-id") actorId?:string){
  return this.quotes.document(leadId,id,format,actorId);
 }
 @Post("tax-rules")
 configureTax(@Param("leadId",ParseUUIDPipe) leadId:string,@Body() input:QuoteTaxDto,@Headers("x-actor-id") actorId?:string){
  return this.quotes.configureTax(leadId,input,actorId);
 }
 @Post("policy")
 configurePolicy(@Param("leadId",ParseUUIDPipe) leadId:string,@Body() input:QuotePolicyDto,@Headers("x-actor-id") actorId?:string){
  return this.quotes.configurePolicy(leadId,input,actorId);
 }

 @Post(":id/request-approval")
 requestApproval(@Param("leadId",ParseUUIDPipe) leadId:string,@Param("id",ParseUUIDPipe) id:string,@Body() input:QuoteActionDto,@Headers("x-actor-id") actorId?:string){
  return this.quotes.approvalAction(leadId,id,input,"request",actorId);
 }

 @Post(":id/approve")
 approve(@Param("leadId",ParseUUIDPipe) leadId:string,@Param("id",ParseUUIDPipe) id:string,@Body() input:QuoteActionDto,@Headers("x-actor-id") actorId?:string){
  return this.quotes.approvalAction(leadId,id,input,"approve",actorId);
 }

 @Post(":id/return-draft")
 returnDraft(@Param("leadId",ParseUUIDPipe) leadId:string,@Param("id",ParseUUIDPipe) id:string,@Body() input:QuoteActionDto,@Headers("x-actor-id") actorId?:string){
  return this.quotes.approvalAction(leadId,id,input,"return",actorId);
 }

 @Post(":id/send")
 send(@Param("leadId",ParseUUIDPipe) leadId:string,@Param("id",ParseUUIDPipe) id:string,@Body() input:QuoteSendDto,@Headers("x-actor-id") actorId?:string){
  return this.quotes.send(leadId,id,input,actorId);
 }

 @Post(":id/decision")
 decide(@Param("leadId",ParseUUIDPipe) leadId:string,@Param("id",ParseUUIDPipe) id:string,@Body() input:QuoteDecisionDto,@Headers("x-actor-id") actorId?:string){
  return this.quotes.decide(leadId,id,input,actorId);
 }
 @Post("follow-ups/:id/complete")
 completeFollowUp(@Param("leadId",ParseUUIDPipe)leadId:string,@Param("id",ParseUUIDPipe)id:string,@Body()input:QuoteFollowUpDto,@Headers("x-actor-id")actorId?:string){
  return this.quotes.completeFollowUp(leadId,id,input,actorId);
 }
}
