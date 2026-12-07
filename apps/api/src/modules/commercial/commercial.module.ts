import { Module } from "@nestjs/common";
import { BoqController } from "./boq.controller.js";
import { BoqService } from "./boq.service.js";
import { CatalogController } from "./catalog.controller.js";
import { CatalogService } from "./catalog.service.js";
import { RfqController } from "./rfq.controller.js";
import { RfqService } from "./rfq.service.js";

// Module boundaries F, G, K–M: BOQ, Quotes, Catalog, Suppliers and RFQs.
@Module({ controllers: [BoqController, CatalogController, RfqController], providers: [BoqService, CatalogService, RfqService] })
export class CommercialModule {}
