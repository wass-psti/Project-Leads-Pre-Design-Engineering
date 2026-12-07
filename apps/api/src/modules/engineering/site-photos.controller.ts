import { Controller, Get, Headers, Param, ParseUUIDPipe, Post, UploadedFile, UseInterceptors } from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { ApiHeader, ApiTags } from "@nestjs/swagger";
import { photoLimit, SitePhotosService } from "./site-photos.service.js";
import type { PhotoUpload } from "./site-photos.service.js";

@ApiTags("Site visit photos")
@ApiHeader({ name: "x-actor-id", required: false, description: "Optional active team member ID used for audit attribution." })
@Controller("leads/:leadId/engineering/site-visits/:visitId/photos")
export class SitePhotosController {
  constructor(private readonly photos: SitePhotosService) {}

  @Get()
  list(@Param("leadId", ParseUUIDPipe) leadId: string, @Param("visitId", ParseUUIDPipe) visitId: string) {
    return this.photos.list(leadId, visitId);
  }

  @Post()
  @UseInterceptors(FileInterceptor("photo", { limits: { fileSize: photoLimit, files: 1, fields: 0, parts: 2 } }))
  upload(@Param("leadId", ParseUUIDPipe) leadId: string, @Param("visitId", ParseUUIDPipe) visitId: string, @UploadedFile() photo: PhotoUpload | undefined, @Headers("x-actor-id") actorId?: string) {
    return this.photos.upload(leadId, visitId, photo, actorId);
  }

  @Get(":attachmentId/download")
  download(@Param("leadId", ParseUUIDPipe) leadId: string, @Param("visitId", ParseUUIDPipe) visitId: string, @Param("attachmentId", ParseUUIDPipe) attachmentId: string) {
    return this.photos.download(leadId, visitId, attachmentId);
  }
}
