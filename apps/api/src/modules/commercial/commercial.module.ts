import { Module } from "@nestjs/common";
import { BoqController } from "./boq.controller.js";
import { BoqService } from "./boq.service.js";

// Module boundaries F, G, K–M: BOQ, Quotes, Catalog, Suppliers and RFQs.
@Module({ controllers: [BoqController], providers: [BoqService] })
export class CommercialModule {}
