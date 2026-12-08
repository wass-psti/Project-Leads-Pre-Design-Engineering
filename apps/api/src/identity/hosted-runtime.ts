import { Controller, ForbiddenException, Get, Injectable, Module, Req } from "@nestjs/common";
import type { CallHandler, CanActivate, ExecutionContext, NestInterceptor } from "@nestjs/common";
import { APP_GUARD, APP_INTERCEPTOR } from "@nestjs/core";
import { ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import { Observable } from "rxjs";
import { DatabaseService } from "../database/database.module.js";
import { accessFor } from "./operation-access.js";
import { authenticateHostedRequest } from "./provider-identity.js";
import type { HostedActor } from "./provider-identity.js";
import { disposableIdentityMode, withHostedActor } from "./request-identity.js";

const verifiedActor=Symbol("verified-hosted-actor");
type HostedRequest=Request & {[verifiedActor]?:HostedActor};

@Injectable()
export class HostedIdentityGuard implements CanActivate {
  constructor(private readonly database:DatabaseService){}
  async canActivate(context:ExecutionContext){
    const operation=context.getClass().name+"_"+context.getHandler().name;
    const request=context.switchToHttp().getRequest<HostedRequest>();
    if(operation==="HealthController_getHealth")return true;
    if(disposableIdentityMode()&&operation!=="IdentityController_session")return true;
    // This header is an output of identity verification, never an input to it.
    delete request.headers["x-actor-id"];
    const actor=await authenticateHostedRequest(this.database.prisma,process.env,request.headers.authorization);
    const decision=accessFor(operation,actor.role);
    if(decision==="deny")throw new ForbiddenException("This operation is unavailable to your existing application role.");
    if(decision==="conditional"&&operation.startsWith("UsersController_")&&request.params.id!==actor.id)throw new ForbiddenException("Saved views belong to their authenticated owner.");
    if(decision==="conditional"&&operation.startsWith("DocumentLibraryController_")){
      const type=request.params.type;
      if(type==="supplier"||(type==="product"&&operation==="DocumentLibraryController_upload"))throw new ForbiddenException("This document owner requires the existing commercial role.");
    }
    request.headers["x-actor-id"]=actor.id;
    request[verifiedActor]=actor;
    return true;
  }
}

@Injectable()
export class HostedIdentityInterceptor implements NestInterceptor{
  intercept(context:ExecutionContext,next:CallHandler){
    const actor=context.switchToHttp().getRequest<HostedRequest>()[verifiedActor];
    if(!actor)return next.handle();
    return new Observable(subscriber=>withHostedActor(actor,()=>next.handle().subscribe(subscriber)));
  }
}

@ApiTags("Identity")
@Controller("identity")
export class IdentityController{
  @Get("session")
  session(@Req() request:HostedRequest){
    const actor=request[verifiedActor];
    if(!actor)throw new ForbiddenException("Authenticated identity is unavailable.");
    return {id:actor.id,role:actor.role};
  }
}

@Module({controllers:[IdentityController],providers:[
  {provide:APP_GUARD,useClass:HostedIdentityGuard},
  {provide:APP_INTERCEPTOR,useClass:HostedIdentityInterceptor}
]})
export class HostedIdentityModule{}
