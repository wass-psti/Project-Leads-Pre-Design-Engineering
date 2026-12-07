import { Module } from "@nestjs/common";
import { CommercialModule } from "../commercial/commercial.module.js";
import { HandoverController } from "./handover.controller.js";
import { HandoverService } from "./handover.service.js";

// Module boundary N: Handover and Projects.
@Module({imports:[CommercialModule],controllers:[HandoverController],providers:[HandoverService]})
export class OperationsModule {}
