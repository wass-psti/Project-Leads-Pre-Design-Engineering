import { Controller,Get,Headers,Param,ParseIntPipe,ParseUUIDPipe,Post,UploadedFile,UseInterceptors } from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { ApiHeader,ApiTags } from "@nestjs/swagger";
import type { PhotoUpload } from "../engineering/site-photos.service.js";
import { DatasheetService,datasheetLimit } from "./datasheet.service.js";
@ApiTags("Product datasheets")
@ApiHeader({name:"x-actor-id",required:false,description:"Optional active team member ID used for audit attribution."})
@Controller("products/:id/datasheets")
export class DatasheetController{
 constructor(private readonly datasheets:DatasheetService){}
 @Get()
 list(@Param("id",ParseUUIDPipe)id:string,@Headers("x-actor-id")actorId?:string){return this.datasheets.list(id,actorId);}
 @Post(":version")
 @UseInterceptors(FileInterceptor("datasheet",{limits:{fileSize:datasheetLimit,files:1,fields:0,parts:2}}))
 upload(@Param("id",ParseUUIDPipe)id:string,@Param("version",ParseIntPipe)version:number,@UploadedFile()file:PhotoUpload|undefined,@Headers("x-actor-id")actorId?:string){return this.datasheets.upload(id,version,file,actorId);}
 @Get(":attachmentId/download")
 download(@Param("id",ParseUUIDPipe)id:string,@Param("attachmentId",ParseUUIDPipe)attachmentId:string,@Headers("x-actor-id")actorId?:string){return this.datasheets.download(id,attachmentId,actorId);}
}
