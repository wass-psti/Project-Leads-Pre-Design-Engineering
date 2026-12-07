import { Module } from "@nestjs/common";
import { CollaborationController } from "./collaboration.controller.js";
import { CollaborationService } from "./collaboration.service.js";
import { EngineeringModule } from "../engineering/engineering.module.js";
import { DocumentLibraryController } from "./document-library.controller.js";
import { DocumentLibraryService } from "./document-library.service.js";
@Module({imports:[EngineeringModule],controllers:[CollaborationController,DocumentLibraryController],providers:[CollaborationService,DocumentLibraryService]})
export class CollaborationModule {}
