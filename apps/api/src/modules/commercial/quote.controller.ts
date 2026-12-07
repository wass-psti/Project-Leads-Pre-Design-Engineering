import { Body,Controller,Get,Headers,Param,ParseUUIDPipe,Patch,Post } from "@nestjs/common";
import { ApiHeader,ApiTags } from "@nestjs/swagger";
import { QuoteDraftDto,QuoteTaxDto,QuoteUpdateDto } from "./quote.dto.js";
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
 @Post("tax-rules")
 configureTax(@Param("leadId",ParseUUIDPipe) leadId:string,@Body() input:QuoteTaxDto,@Headers("x-actor-id") actorId?:string){
  void leadId;
  return this.quotes.configureTax(input,actorId);
 }
}
