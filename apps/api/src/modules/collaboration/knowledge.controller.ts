import { Controller,Get,Headers,Param,ParseUUIDPipe,Query } from "@nestjs/common";
import { ApiHeader,ApiTags } from "@nestjs/swagger";
import { KnowledgeService } from "./knowledge.service.js";
@ApiTags("Knowledge and templates")
@ApiHeader({name:"x-actor-id",required:false,description:"Optional active team member ID used for audit attribution."})
@Controller()
export class KnowledgeController{
 constructor(private readonly knowledge:KnowledgeService){}
 @Get("collaboration/knowledge")
 list(@Query("q")query?:string,@Headers("x-actor-id")actorId?:string){return this.knowledge.list(query,actorId);}
 @Get("leads/:leadId/templates/:kind")
 template(@Param("leadId",ParseUUIDPipe)leadId:string,@Param("kind")kind:string,@Headers("x-actor-id")actorId?:string){return this.knowledge.template(leadId,kind,actorId);}
}
