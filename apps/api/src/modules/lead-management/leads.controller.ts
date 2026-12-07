import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query
} from "@nestjs/common";
import { ApiHeader, ApiOperation, ApiParam, ApiTags } from "@nestjs/swagger";
import {
  BulkAssignLeadsDto,
  BulkChangeLeadStageDto,
  ChangeLeadStageDto,
  CreateLeadDto,
  LeadDuplicateCheckDto,
  LeadListQueryDto,
  ReplaceLeadAssigneesDto,
  UpdateLeadDto,
  UpdateTaskDto
} from "./dto.js";
import { LeadsService } from "./leads.service.js";

@ApiTags("Leads and pipeline")
@ApiHeader({ name: "x-actor-id", required: false, description: "Optional active team member ID used for audit attribution." })
@Controller("leads")
export class LeadsController {
  constructor(private readonly leads: LeadsService) {}

  @Get()
  @ApiOperation({ summary: "List leads with table, Kanban, calendar and timeline filters" })
  list(@Query() query: LeadListQueryDto) {
    return this.leads.list(query);
  }

  @Post("duplicate-check")
  @ApiOperation({ summary: "Find likely duplicate leads for a client at 90 percent similarity" })
  checkDuplicates(@Body() input: LeadDuplicateCheckDto) {
    return this.leads.checkDuplicates(input);
  }

  @Post("bulk/assign")
  @ApiOperation({ summary: "Add an assignee to multiple leads while preserving each assignment history" })
  bulkAssign(@Body() input: BulkAssignLeadsDto, @Headers("x-actor-id") actorId?: string) {
    return this.leads.bulkAssign(input, actorId);
  }

  @Post("bulk/stage")
  @ApiOperation({ summary: "Change multiple lead stages using the same server-side gates as individual changes" })
  bulkChangeStage(@Body() input: BulkChangeLeadStageDto, @Headers("x-actor-id") actorId?: string) {
    return this.leads.bulkChangeStage(input, actorId);
  }

  @Post()
  @ApiOperation({ summary: "Create a lead with at least one active assignee" })
  create(@Body() input: CreateLeadDto, @Headers("x-actor-id") actorId?: string) {
    return this.leads.create(input, actorId);
  }

  @Get(":id")
  @ApiParam({ name: "id", format: "uuid" })
  getById(@Param("id", ParseUUIDPipe) id: string) {
    return this.leads.getById(id);
  }

  @Patch(":id")
  update(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() input: UpdateLeadDto,
    @Headers("x-actor-id") actorId?: string
  ) {
    return this.leads.update(id, input, actorId);
  }

  @Put(":id/assignees")
  @ApiOperation({ summary: "Replace lead assignees while preserving assignment history" })
  replaceAssignees(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() input: ReplaceLeadAssigneesDto,
    @Headers("x-actor-id") actorId?: string
  ) {
    return this.leads.replaceAssignees(id, input, actorId);
  }


  @Patch(":id/tasks/:taskId")
  @ApiOperation({ summary: "Update a lead checklist task status" })
  updateTask(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("taskId", ParseUUIDPipe) taskId: string,
    @Body() input: UpdateTaskDto,
    @Headers("x-actor-id") actorId?: string
  ) {
    return this.leads.updateTask(id, taskId, input, actorId);
  }

  @Post(":id/stage")
  @ApiOperation({ summary: "Change a lead stage after validating the configured stage gate" })
  changeStage(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() input: ChangeLeadStageDto,
    @Headers("x-actor-id") actorId?: string
  ) {
    return this.leads.changeStage(id, input, actorId);
  }
}
