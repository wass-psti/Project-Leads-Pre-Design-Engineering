import { Controller,Get,Headers,Param,ParseUUIDPipe } from "@nestjs/common";
import { ApiHeader,ApiTags } from "@nestjs/swagger";
import { TimelineService } from "./timeline.service.js";
@ApiTags("Lead timeline")
@ApiHeader({name:"x-actor-id",required:false,description:"Optional active team member ID used for audit attribution."})
@Controller("leads/:leadId/timeline")
export class TimelineController{
 constructor(private readonly timeline:TimelineService){}
 @Get()
 list(@Param("leadId",ParseUUIDPipe)leadId:string,@Headers("x-actor-id")actorId?:string){return this.timeline.list(leadId,actorId);}
 @Get("ics")
 export(@Param("leadId",ParseUUIDPipe)leadId:string,@Headers("x-actor-id")actorId?:string){return this.timeline.export(leadId,actorId);}
}
