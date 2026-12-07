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
import { QuoteController } from "./quote.controller.js";
import { QuoteService } from "./quote.service.js";
import { QuoteDelivery } from "./quote-delivery.js";
import { QuoteScheduler } from "./quote-scheduler.js";
import { TenderController } from "./tender.controller.js";
import { TenderService } from "./tender.service.js";

// Module boundaries F, G, K–M: BOQ, Quotes, Catalog, Suppliers and RFQs.
@Module({ imports: [EngineeringModule], controllers: [BoqController, CatalogController, RfqController, DatasheetController, QuoteController, TenderController], exports: [BoqService], providers: [BoqService, CatalogService, RfqService, DatasheetService, QuoteService, QuoteDelivery, QuoteScheduler, TenderService] })
export class CommercialModule {}
