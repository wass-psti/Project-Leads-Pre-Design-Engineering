import { Module } from "@nestjs/common";
import { CollaborationController } from "./collaboration.controller.js";
import { CollaborationService } from "./collaboration.service.js";
import { EngineeringModule } from "../engineering/engineering.module.js";
import { DocumentLibraryController } from "./document-library.controller.js";
import { DocumentLibraryService } from "./document-library.service.js";
import { TimelineController } from "./timeline.controller.js";
import { TimelineService } from "./timeline.service.js";
import { CollaborationScheduler } from "./collaboration-scheduler.js";
@Module({imports:[EngineeringModule],controllers:[CollaborationController,DocumentLibraryController,TimelineController],providers:[CollaborationService,DocumentLibraryService,TimelineService,CollaborationScheduler]})
export class CollaborationModule {}
