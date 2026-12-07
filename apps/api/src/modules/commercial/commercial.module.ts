import { Module } from "@nestjs/common";
import { BoqController } from "./boq.controller.js";
import { BoqService } from "./boq.service.js";
import { CatalogController } from "./catalog.controller.js";
import { CatalogService } from "./catalog.service.js";
import { RfqController } from "./rfq.controller.js";
import { RfqService } from "./rfq.service.js";
import { DatasheetController } from "./datasheet.controller.js";
import { DatasheetService } from "./datasheet.service.js";
import { EngineeringModule } from "../engineering/engineering.module.js";

// Module boundaries F, G, K–M: BOQ, Quotes, Catalog, Suppliers and RFQs.
@Module({ imports: [EngineeringModule], controllers: [BoqController, CatalogController, RfqController, DatasheetController], providers: [BoqService, CatalogService, RfqService, DatasheetService] })
export class CommercialModule {}
