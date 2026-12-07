import { Body, Controller, Get, Headers, Param, ParseUUIDPipe, Patch, Post, Put } from "@nestjs/common";
import { ApiHeader, ApiTags } from "@nestjs/swagger";
import { ArchiveBoqLineDto, BoqImportDto, BoqSettingDto, CloneBoqDto, CommitBoqImportDto, CreateBoqLineDto, CurrencyDto, FxEntryDto, ReorderBoqDto, UpdateBoqLineDto } from "./boq.dto.js";
import { BoqService } from "./boq.service.js";
import { CatalogToBoqDto } from "./catalog.dto.js";

@ApiTags("BOQ and costing")
@ApiHeader({ name: "x-actor-id", required: false, description: "Optional active team member ID used for audit attribution." })
@Controller("leads/:leadId/boq")
export class BoqController {
  constructor(private readonly boq: BoqService) {}

  @Get()
  get(@Param("leadId", ParseUUIDPipe) leadId: string, @Headers("x-actor-id") actorId?: string) {
    return this.boq.get(leadId, actorId);
  }

  @Post("catalog")
  addCatalogProduct(@Param("leadId", ParseUUIDPipe) leadId: string, @Body() input: CatalogToBoqDto, @Headers("x-actor-id") actorId?: string) {
    return this.boq.addCatalogProduct(leadId, input, actorId);
  }

  @Post("lines")
  create(@Param("leadId", ParseUUIDPipe) leadId: string, @Body() input: CreateBoqLineDto, @Headers("x-actor-id") actorId?: string) {
    return this.boq.create(leadId, input, actorId);
  }

  @Patch("lines/:lineId")
  update(@Param("leadId", ParseUUIDPipe) leadId: string, @Param("lineId", ParseUUIDPipe) lineId: string, @Body() input: UpdateBoqLineDto, @Headers("x-actor-id") actorId?: string) {
    return this.boq.update(leadId, lineId, input, actorId);
  }

  @Post("lines/:lineId/archive")
  archive(@Param("leadId", ParseUUIDPipe) leadId: string, @Param("lineId", ParseUUIDPipe) lineId: string, @Body() input: ArchiveBoqLineDto, @Headers("x-actor-id") actorId?: string) {
    return this.boq.archive(leadId, lineId, input, actorId);
  }

  @Put("order")
  reorder(@Param("leadId", ParseUUIDPipe) leadId: string, @Body() input: ReorderBoqDto, @Headers("x-actor-id") actorId?: string) {
    return this.boq.reorder(leadId, input, actorId);
  }

  @Patch("currency")
  currency(@Param("leadId", ParseUUIDPipe) leadId: string, @Body() input: CurrencyDto, @Headers("x-actor-id") actorId?: string) {
    return this.boq.currency(leadId, input, actorId);
  }

  @Post("import/preview")
  preview(@Param("leadId", ParseUUIDPipe) leadId: string, @Body() input: BoqImportDto, @Headers("x-actor-id") actorId?: string) {
    return this.boq.preview(leadId, input, actorId);
  }

  @Post("import")
  importRows(@Param("leadId", ParseUUIDPipe) leadId: string, @Body() input: CommitBoqImportDto, @Headers("x-actor-id") actorId?: string) {
    return this.boq.import(leadId, input, actorId);
  }

  @Post("clone")
  clone(@Param("leadId", ParseUUIDPipe) leadId: string, @Body() input: CloneBoqDto, @Headers("x-actor-id") actorId?: string) {
    return this.boq.clone(leadId, input, actorId);
  }

  @Get("history")
  history(@Param("leadId", ParseUUIDPipe) leadId: string, @Headers("x-actor-id") actorId?: string) {
    return this.boq.history(leadId, actorId);
  }

  @Post("fx")
  fx(@Param("leadId", ParseUUIDPipe) leadId: string, @Body() input: FxEntryDto, @Headers("x-actor-id") actorId?: string) {
    return this.boq.fx(leadId, input, actorId);
  }

  @Post("configuration")
  configuration(@Param("leadId", ParseUUIDPipe) leadId: string, @Body() input: BoqSettingDto, @Headers("x-actor-id") actorId?: string) {
    return this.boq.configuration(leadId, input, actorId);
  }
}
