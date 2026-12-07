import { Module } from "@nestjs/common";
import { EngineeringModule } from "../engineering/engineering.module.js";
import { ProcurementService } from "./procurement.service.js";
import { CommercialModule } from "../commercial/commercial.module.js";
import { HandoverController } from "./handover.controller.js";
import { HandoverService } from "./handover.service.js";

// Module boundary N: Handover and Projects.
@Module({imports:[CommercialModule,EngineeringModule],controllers:[HandoverController],providers:[HandoverService,ProcurementService]})
export class OperationsModule {}
