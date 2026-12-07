import { Body, Controller, Get, Headers, Param, ParseUUIDPipe, Patch, Post } from "@nestjs/common";
import { ApiHeader, ApiTags } from "@nestjs/swagger";
import { ApplyTemplateDto, DeliverableDto, EngineeringBriefDto, RegisterDto, SiteVisitDto, UpdateDeliverableDto, UpdateRegisterDto, UpdateSiteVisitDto, TechnicalReviewPolicyDto } from "./engineering.dto.js";
import { EngineeringService } from "./engineering.service.js";

@ApiTags("Engineering workspace")
@ApiHeader({ name: "x-actor-id", required: false, description: "Optional active team member ID used for audit attribution." })
@Controller("leads/:leadId/engineering")
export class EngineeringController {
  constructor(private readonly engineering: EngineeringService) {}

  @Get()
  getWorkspace(@Param("leadId", ParseUUIDPipe) leadId: string) {
    return this.engineering.getWorkspace(leadId);
  }

  @Patch("brief")
  saveBrief(@Param("leadId", ParseUUIDPipe) leadId: string, @Body() input: EngineeringBriefDto, @Headers("x-actor-id") actorId?: string) {
    return this.engineering.saveBrief(leadId, input, actorId);
  }

  @Post("template")
  applyTemplate(@Param("leadId", ParseUUIDPipe) leadId: string, @Body() input: ApplyTemplateDto, @Headers("x-actor-id") actorId?: string) {
    return this.engineering.applyTemplate(leadId, input, actorId);
  }

  @Post("register")
  createRegister(@Param("leadId", ParseUUIDPipe) leadId: string, @Body() input: RegisterDto, @Headers("x-actor-id") actorId?: string) {
    return this.engineering.createRegister(leadId, input, actorId);
  }

  @Patch("register/:id")
  updateRegister(@Param("leadId", ParseUUIDPipe) leadId: string, @Param("id", ParseUUIDPipe) id: string, @Body() input: UpdateRegisterDto, @Headers("x-actor-id") actorId?: string) {
    return this.engineering.updateRegister(leadId, id, input, actorId);
  }

  @Post("site-visits")
  createVisit(@Param("leadId", ParseUUIDPipe) leadId: string, @Body() input: SiteVisitDto, @Headers("x-actor-id") actorId?: string) {
    return this.engineering.createVisit(leadId, input, actorId);
  }

  @Patch("site-visits/:id")
  updateVisit(@Param("leadId", ParseUUIDPipe) leadId: string, @Param("id", ParseUUIDPipe) id: string, @Body() input: UpdateSiteVisitDto, @Headers("x-actor-id") actorId?: string) {
    return this.engineering.updateVisit(leadId, id, input, actorId);
  }

  @Post("deliverables")
  createDeliverable(@Param("leadId", ParseUUIDPipe) leadId: string, @Body() input: DeliverableDto, @Headers("x-actor-id") actorId?: string) {
    return this.engineering.createDeliverable(leadId, input, actorId);
  }

  @Patch("deliverables/:id")
  updateDeliverable(@Param("leadId", ParseUUIDPipe) leadId: string, @Param("id", ParseUUIDPipe) id: string, @Body() input: UpdateDeliverableDto, @Headers("x-actor-id") actorId?: string) {
    return this.engineering.updateDeliverable(leadId, id, input, actorId);
  }
  @Patch("review-policy")
  saveReviewPolicy(@Param("leadId", ParseUUIDPipe) leadId: string, @Body() input: TechnicalReviewPolicyDto, @Headers("x-actor-id") actorId?: string) {
    return this.engineering.saveReviewPolicy(leadId, input, actorId);
  }
}
