import "reflect-metadata";
import { ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { disposableIdentityMode } from "./identity/request-identity.js";
import { identityConfiguration } from "./identity/provider-identity.js";
import { AppModule } from "./app.module.js";

async function bootstrap() {
  const synthetic=disposableIdentityMode();
  if(!synthetic)identityConfiguration(process.env);
  const app = await NestFactory.create(AppModule);
  app.setGlobalPrefix("api/v1");
  app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }));
  if(synthetic)app.enableCors({ origin: true });

  const openApiConfig = new DocumentBuilder()
    .setOpenAPIVersion("3.1.0")
    .setTitle("Project Leads Pre-Design Engineering API")
    .setDescription("Versioned REST API for the Project Leads application.")
    .setVersion("1.0.0")
    .build();

  const document = SwaggerModule.createDocument(app, openApiConfig);
  if(synthetic)SwaggerModule.setup("api/docs", app, document);

  app.enableShutdownHooks();
  const port = Number(process.env.API_PORT ?? 4000);
  await app.listen(port, "0.0.0.0");
}

void bootstrap();
