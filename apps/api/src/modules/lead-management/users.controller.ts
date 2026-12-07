import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query
} from "@nestjs/common";
import { ApiHeader, ApiOperation, ApiTags } from "@nestjs/swagger";
import {
  CreateUserDto,
  DeactivateUserDto,
  SaveViewDto,
  UpdateUserDto
} from "./dto.js";
import { UsersService } from "./users.service.js";

@ApiTags("Team directory")
@ApiHeader({ name: "x-actor-id", required: false, description: "Optional active team member ID used for audit attribution." })
@Controller("users")
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get()
  @ApiOperation({ summary: "List active team members for lead assignment" })
  list(@Query("includeDeactivated") includeDeactivated?: string) {
    return this.users.list(includeDeactivated === "true");
  }

  @Get("workload")
  @ApiOperation({ summary: "Show open leads and open tasks per team member, optionally filtered by discipline" })
  workload(@Query("discipline") discipline?: string) {
    return this.users.workload(discipline);
  }

  @Post()
  @ApiOperation({ summary: "Add a team directory record" })
  create(@Body() input: CreateUserDto, @Headers("x-actor-id") actorId?: string) {
    return this.users.create(input, actorId);
  }

  @Patch(":id")
  update(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() input: UpdateUserDto,
    @Headers("x-actor-id") actorId?: string
  ) {
    return this.users.update(id, input, actorId);
  }

  @Post(":id/deactivate")
  deactivate(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() input: DeactivateUserDto,
    @Headers("x-actor-id") actorId?: string
  ) {
    return this.users.deactivate(id, input, actorId);
  }

  @Get(":id/saved-views")
  listSavedViews(
    @Param("id", ParseUUIDPipe) id: string,
    @Query("entityType") entityType?: string
  ) {
    return this.users.listSavedViews(id, entityType ?? "lead");
  }

  @Post(":id/saved-views")
  saveView(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() input: SaveViewDto,
    @Headers("x-actor-id") actorId?: string
  ) {
    return this.users.saveView(id, input, actorId);
  }
}
