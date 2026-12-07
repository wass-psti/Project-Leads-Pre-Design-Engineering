import { Controller,Get,Headers,Param,ParseIntPipe,ParseUUIDPipe,Post,Query,UploadedFile,UseInterceptors } from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { ApiHeader,ApiTags } from "@nestjs/swagger";
import type { PhotoUpload } from "../engineering/site-photos.service.js";
import { DocumentLibraryService,documentLimit } from "./document-library.service.js";
@ApiTags("Document libraries")
@ApiHeader({name:"x-actor-id",required:false,description:"Optional active team member ID used for audit attribution."})
@Controller("collaboration/documents")
export class DocumentLibraryController{
 constructor(private readonly documents:DocumentLibraryService){}
 @Get(":type/:id")
 list(@Param("type")type:string,@Param("id",ParseUUIDPipe)id:string,@Query("q")query?:string,@Headers("x-actor-id")actorId?:string){return this.documents.list(type,id,actorId,query);}
 // Register the specific catalog route before the generic multipart upload route.
 @Post("post/:id/catalog/:productId")
 associate(@Param("id",ParseUUIDPipe)id:string,@Param("productId",ParseUUIDPipe)productId:string,@Headers("x-actor-id")actorId?:string){return this.documents.associate(id,productId,actorId);}
 @Post(":type/:id/:kind/:version")
 @UseInterceptors(FileInterceptor("document",{limits:{fileSize:documentLimit,files:1,fields:0,parts:2}}))
 upload(@Param("type")type:string,@Param("id",ParseUUIDPipe)id:string,@Param("kind")kind:string,@Param("version",ParseIntPipe)version:number,@UploadedFile()file:PhotoUpload|undefined,@Headers("x-actor-id")actorId?:string){return this.documents.upload(type,id,kind,version,file,actorId);}
 @Get(":type/:id/:attachmentId/download")
 download(@Param("type")type:string,@Param("id",ParseUUIDPipe)id:string,@Param("attachmentId",ParseUUIDPipe)attachmentId:string,@Headers("x-actor-id")actorId?:string){return this.documents.download(type,id,attachmentId,false,actorId);}
 @Get(":type/:id/:attachmentId/preview")
 preview(@Param("type")type:string,@Param("id",ParseUUIDPipe)id:string,@Param("attachmentId",ParseUUIDPipe)attachmentId:string,@Headers("x-actor-id")actorId?:string){return this.documents.download(type,id,attachmentId,true,actorId);}
 @Get("post/:id/catalog-matches")
 matches(@Param("id",ParseUUIDPipe)id:string,@Headers("x-actor-id")actorId?:string){return this.documents.matches(id,actorId);}
}
