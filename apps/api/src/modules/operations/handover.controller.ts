import { Body, Controller, Get, Headers, Param, ParseUUIDPipe, Patch, Post } from "@nestjs/common";
import { ApiHeader, ApiTags } from "@nestjs/swagger";
import { HandoverVersionDto, ReopenHandoverDto, GenerateProcurementDto, ChecklistCompletionDto, ProjectManagerDto, PurchaseOrderDto, UpdatePurchaseOrderDto } from "./handover.dto.js";
import { HandoverService } from "./handover.service.js";

@ApiTags("Handover")
@ApiHeader({name:"x-actor-id",required:false,description:"Optional active team member ID used for audit attribution."})
@Controller("leads/:leadId/handover")
export class HandoverController {
  constructor(private readonly handover: HandoverService) {}
  @Get()
  get(@Param("leadId",ParseUUIDPipe) leadId:string,@Headers("x-actor-id") actorId?:string){
    return this.handover.get(leadId,actorId);
  }
  @Post("purchase-orders")
  createOrder(@Param("leadId",ParseUUIDPipe) leadId:string,@Body() input:PurchaseOrderDto,@Headers("x-actor-id") actorId?:string){
    return this.handover.saveOrder(leadId,input,actorId);
  }
  @Patch("purchase-orders/:id")
  updateOrder(@Param("leadId",ParseUUIDPipe) leadId:string,@Param("id",ParseUUIDPipe) id:string,@Body() input:UpdatePurchaseOrderDto,@Headers("x-actor-id") actorId?:string){
    return this.handover.saveOrder(leadId,input,actorId,id);
  }
  @Patch("manager")
  assignManager(@Param("leadId",ParseUUIDPipe) leadId:string,@Body() input:ProjectManagerDto,@Headers("x-actor-id") actorId?:string){
    return this.handover.assignManager(leadId,input,actorId);
  }
  @Patch("checklist/:id")
  completeItem(@Param("leadId",ParseUUIDPipe) leadId:string,@Param("id",ParseUUIDPipe) id:string,@Body() input:ChecklistCompletionDto,@Headers("x-actor-id") actorId?:string){
    return this.handover.completeItem(leadId,id,input,actorId);
  }

  @Post("procurement")
  generateProcurement(@Param("leadId",ParseUUIDPipe) leadId:string,@Body() input:GenerateProcurementDto,@Headers("x-actor-id") actorId?:string){
    return this.handover.generateProcurement(leadId,input,actorId);
  }
  @Get("procurement/:format")
  procurementDocument(@Param("leadId",ParseUUIDPipe) leadId:string,@Param("format") format:string,@Headers("x-actor-id") actorId?:string){
    return this.handover.procurementDocument(leadId,format,actorId);
  }
  @Post("complete")
  complete(@Param("leadId",ParseUUIDPipe) leadId:string,@Body() input:HandoverVersionDto,@Headers("x-actor-id") actorId?:string){
    return this.handover.complete(leadId,input,actorId);
  }
  @Post("reopen")
  reopen(@Param("leadId",ParseUUIDPipe) leadId:string,@Body() input:ReopenHandoverDto,@Headers("x-actor-id") actorId?:string){
    return this.handover.reopen(leadId,input,actorId);
  }
}
