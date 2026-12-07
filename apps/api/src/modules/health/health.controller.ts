import { Controller, Get } from "@nestjs/common";
import { ApiOkResponse, ApiOperation, ApiTags } from "@nestjs/swagger";
import type { HealthResponse } from "@plpde/contracts";

@ApiTags("Platform")
@Controller("health")
export class HealthController {
  @Get()
  @ApiOperation({ summary: "Check API health" })
  @ApiOkResponse({ description: "API process is responding" })
  getHealth(): HealthResponse {
    return {
      status: "ok",
      service: "project-leads-api",
      timestamp: new Date().toISOString()
    };
  }
}
