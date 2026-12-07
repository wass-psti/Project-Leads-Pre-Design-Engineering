import { Module } from "@nestjs/common";
import { ClientsController } from "./clients.controller.js";
import { ClientsService } from "./clients.service.js";
import { ConfigurationController } from "./configuration.controller.js";
import { ConfigurationService } from "./configuration.service.js";
import { LeadsController } from "./leads.controller.js";
import { LeadsService } from "./leads.service.js";
import { UsersController } from "./users.controller.js";
import { UsersService } from "./users.service.js";

// Functional modules A–D: Clients, lead intake, pipeline and assignment.
@Module({
  controllers: [
    ClientsController,
    LeadsController,
    UsersController,
    ConfigurationController
  ],
  providers: [
    ClientsService,
    LeadsService,
    UsersService,
    ConfigurationService
  ]
})
export class LeadManagementModule {}
