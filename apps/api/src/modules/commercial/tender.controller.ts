import { Body,Controller,Get,Headers,Param,ParseIntPipe,ParseUUIDPipe,Patch,Post,UploadedFile,UseInterceptors } from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { ApiHeader,ApiTags } from "@nestjs/swagger";
import type { PhotoUpload } from "../engineering/site-photos.service.js";
import { TenderDto,UpdateTenderDto } from "./tender.dto.js";
import { TenderService,tenderFileLimit } from "./tender.service.js";
@ApiTags("Pre-bid and tenders")
@ApiHeader({name:"x-actor-id",required:false,description:"Optional active team member ID used for audit attribution."})
@Controller("leads/:leadId/tenders")
export class TenderController{
 constructor(private readonly tenders:TenderService){}
 @Get()
 list(@Param("leadId",ParseUUIDPipe)leadId:string,@Headers("x-actor-id")actorId?:string){return this.tenders.list(leadId,actorId);}
 @Post()
 create(@Param("leadId",ParseUUIDPipe)leadId:string,@Body()input:TenderDto,@Headers("x-actor-id")actorId?:string){return this.tenders.create(leadId,input,actorId);}
 @Patch(":id")
 update(@Param("leadId",ParseUUIDPipe)leadId:string,@Param("id",ParseUUIDPipe)id:string,@Body()input:UpdateTenderDto,@Headers("x-actor-id")actorId?:string){return this.tenders.update(leadId,id,input,actorId);}
 @Post(":id/documents/:version")
 @UseInterceptors(FileInterceptor("document",{limits:{fileSize:tenderFileLimit,files:1,fields:0,parts:2}}))
 upload(@Param("leadId",ParseUUIDPipe)leadId:string,@Param("id",ParseUUIDPipe)id:string,@Param("version",ParseIntPipe)version:number,@UploadedFile()file:PhotoUpload|undefined,@Headers("x-actor-id")actorId?:string){return this.tenders.upload(leadId,id,version,file,actorId);}
 @Get(":id/documents/:attachmentId/download")
 download(@Param("leadId",ParseUUIDPipe)leadId:string,@Param("id",ParseUUIDPipe)id:string,@Param("attachmentId",ParseUUIDPipe)attachmentId:string,@Headers("x-actor-id")actorId?:string){return this.tenders.download(leadId,id,attachmentId,actorId);}
}
