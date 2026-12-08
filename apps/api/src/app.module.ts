import { Module } from "@nestjs/common";
import { HostedIdentityModule } from "./identity/hosted-runtime.js";
import { DatabaseModule } from "./database/database.module.js";
import { AdminModule } from "./modules/admin/admin.module.js";
import { CollaborationModule } from "./modules/collaboration/collaboration.module.js";
import { CommercialModule } from "./modules/commercial/commercial.module.js";
import { EngineeringModule } from "./modules/engineering/engineering.module.js";
import { HealthModule } from "./modules/health/health.module.js";
import { LeadManagementModule } from "./modules/lead-management/lead-management.module.js";
import { OperationsModule } from "./modules/operations/operations.module.js";
import { ReportingModule } from "./modules/reporting/reporting.module.js";

@Module({
  imports: [
    DatabaseModule,
    HealthModule,
    LeadManagementModule,
    EngineeringModule,
    CommercialModule,
    CollaborationModule,
    OperationsModule,
    ReportingModule,
    AdminModule,
    HostedIdentityModule
  ]
})
export class AppModule {}
