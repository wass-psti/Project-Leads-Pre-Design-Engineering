import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query
} from "@nestjs/common";
import {
  ApiHeader,
  ApiOperation,
  ApiParam,
  ApiTags
} from "@nestjs/swagger";
import {
  ClientDuplicateCheckDto,
  CreateClientDto,
  CreateContactDto,
  CreateSiteDto,
  ListClientsQueryDto,
  UpdateClientDto,
  UpdateContactDto,
  UpdateSiteDto
} from "./dto.js";
import { ClientsService } from "./clients.service.js";

@ApiTags("Clients")
@ApiHeader({ name: "x-actor-id", required: false, description: "Optional active team member ID used for audit attribution." })
@Controller("clients")
export class ClientsController {
  constructor(private readonly clients: ClientsService) {}

  @Get()
  @ApiOperation({ summary: "List clients with contact, site and lead counts" })
  list(@Query() query: ListClientsQueryDto) {
    return this.clients.list(query);
  }

  @Post("duplicate-check")
  @ApiOperation({ summary: "Find likely duplicate clients at 90 percent similarity" })
  checkDuplicates(@Body() input: ClientDuplicateCheckDto) {
    return this.clients.checkDuplicates(input);
  }

  @Post()
  @ApiOperation({ summary: "Create a client" })
  create(@Body() input: CreateClientDto, @Headers("x-actor-id") actorId?: string) {
    return this.clients.create(input, actorId);
  }

  @Get(":id")
  @ApiParam({ name: "id", format: "uuid" })
  @ApiOperation({ summary: "Get a client with contacts, sites, leads, quotes, purchase orders and win rate" })
  getById(@Param("id", ParseUUIDPipe) id: string) {
    return this.clients.getById(id);
  }

  @Patch(":id")
  update(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() input: UpdateClientDto,
    @Headers("x-actor-id") actorId?: string
  ) {
    return this.clients.update(id, input, actorId);
  }

  @Delete(":id")
  archive(@Param("id", ParseUUIDPipe) id: string, @Headers("x-actor-id") actorId?: string) {
    return this.clients.archive(id, actorId);
  }

  @Post(":id/contacts")
  createContact(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() input: CreateContactDto,
    @Headers("x-actor-id") actorId?: string
  ) {
    return this.clients.createContact(id, input, actorId);
  }

  @Patch(":id/contacts/:contactId")
  updateContact(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("contactId", ParseUUIDPipe) contactId: string,
    @Body() input: UpdateContactDto,
    @Headers("x-actor-id") actorId?: string
  ) {
    return this.clients.updateContact(id, contactId, input, actorId);
  }

  @Delete(":id/contacts/:contactId")
  archiveContact(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("contactId", ParseUUIDPipe) contactId: string,
    @Headers("x-actor-id") actorId?: string
  ) {
    return this.clients.archiveContact(id, contactId, actorId);
  }

  @Post(":id/sites")
  createSite(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() input: CreateSiteDto,
    @Headers("x-actor-id") actorId?: string
  ) {
    return this.clients.createSite(id, input, actorId);
  }

  @Patch(":id/sites/:siteId")
  updateSite(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("siteId", ParseUUIDPipe) siteId: string,
    @Body() input: UpdateSiteDto,
    @Headers("x-actor-id") actorId?: string
  ) {
    return this.clients.updateSite(id, siteId, input, actorId);
  }

  @Delete(":id/sites/:siteId")
  archiveSite(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("siteId", ParseUUIDPipe) siteId: string,
    @Headers("x-actor-id") actorId?: string
  ) {
    return this.clients.archiveSite(id, siteId, actorId);
  }

  @Post(":sourceId/merge")
  @ApiOperation({ summary: "Merge a duplicate client into a selected target client" })
  merge(
    @Param("sourceId", ParseUUIDPipe) sourceId: string,
    @Body("targetClientId", ParseUUIDPipe) targetClientId: string,
    @Headers("x-actor-id") actorId?: string
  ) {
    return this.clients.merge(sourceId, targetClientId, actorId);
  }
}
