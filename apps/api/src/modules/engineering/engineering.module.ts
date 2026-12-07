import { Module } from "@nestjs/common";
import { EngineeringController } from "./engineering.controller.js";
import { EngineeringService } from "./engineering.service.js";

import { SitePhotosController } from "./site-photos.controller.js";
import { SitePhotosService } from "./site-photos.service.js";
import { SitePhotoStorage } from "./site-photo-storage.js";
import { PhotoScanner } from "./photo-scanner.js";

@Module({ controllers: [EngineeringController, SitePhotosController], providers: [EngineeringService, SitePhotosService, SitePhotoStorage, PhotoScanner], exports: [SitePhotoStorage, PhotoScanner] })
export class EngineeringModule {}
