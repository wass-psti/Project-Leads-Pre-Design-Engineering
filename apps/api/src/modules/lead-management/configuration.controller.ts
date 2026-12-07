import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  ParseUUIDPipe,
  Patch,
  Post
} from "@nestjs/common";
import { ApiHeader, ApiOperation, ApiTags } from "@nestjs/swagger";
import {
  CreateLeadTypeDto,
  CreateLostReasonDto,
  CreateStageDto,
  UpdateLeadTypeDto,
  UpdateLostReasonDto,
  UpdateStageDto
} from "./dto.js";
import { ConfigurationService } from "./configuration.service.js";

@ApiTags("Lead configuration")
@ApiHeader({ name: "x-actor-id", required: false, description: "Optional active team member ID used for audit attribution." })
@Controller()
export class ConfigurationController {
  constructor(private readonly configuration: ConfigurationService) {}

  @Get("configuration/lead-intake")
  @ApiOperation({ summary: "Get stages, lead types, sources, lost reasons and currencies" })
  getLeadIntakeConfiguration() {
    return this.configuration.leadIntakeConfiguration();
  }

  @Get("stages")
  listStages() {
    return this.configuration.listStages();
  }

  @Post("stages")
  createStage(@Body() input: CreateStageDto, @Headers("x-actor-id") actorId?: string) {
    return this.configuration.createStage(input, actorId);
  }

  @Patch("stages/:id")
  updateStage(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() input: UpdateStageDto,
    @Headers("x-actor-id") actorId?: string
  ) {
    return this.configuration.updateStage(id, input, actorId);
  }

  @Get("lead-types")
  listLeadTypes() {
    return this.configuration.listLeadTypes();
  }

  @Post("lead-types")
  createLeadType(@Body() input: CreateLeadTypeDto, @Headers("x-actor-id") actorId?: string) {
    return this.configuration.createLeadType(input, actorId);
  }

  @Patch("lead-types/:id")
  updateLeadType(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() input: UpdateLeadTypeDto,
    @Headers("x-actor-id") actorId?: string
  ) {
    return this.configuration.updateLeadType(id, input, actorId);
  }

  @Get("lead-sources")
  listLeadSources() {
    return this.configuration.listLeadSources();
  }

  @Get("lost-reasons")
  listLostReasons() {
    return this.configuration.listLostReasons();
  }

  @Post("lost-reasons")
  createLostReason(@Body() input: CreateLostReasonDto, @Headers("x-actor-id") actorId?: string) {
    return this.configuration.createLostReason(input, actorId);
  }

  @Patch("lost-reasons/:id")
  updateLostReason(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() input: UpdateLostReasonDto,
    @Headers("x-actor-id") actorId?: string
  ) {
    return this.configuration.updateLostReason(id, input, actorId);
  }
}
