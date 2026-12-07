import "reflect-metadata";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { NestFactory } from "@nestjs/core";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { AppModule } from "../app.module.js";

async function generateOpenApiDocument() {
  const app = await NestFactory.create(AppModule, { logger: false });
  app.setGlobalPrefix("api/v1");

  const config = new DocumentBuilder()
    .setOpenAPIVersion("3.1.0")
    .setTitle("Project Leads Pre-Design Engineering API")
    .setDescription("Versioned REST API for the Project Leads application.")
    .setVersion("1.0.0")
    .build();

  const document = SwaggerModule.createDocument(app, config);
  const healthPath = document.paths["/api/v1/health"];
  const healthSchema = document.components?.schemas?.HealthResponseDto;

  if (!healthPath || !healthSchema || document.openapi !== "3.1.0") {
    await app.close();
    throw new Error("Generated OpenAPI document is missing its OpenAPI 3.1 health contract.");
  }

  const outputPath = resolve(process.cwd(), "../../docs/api/openapi.generated.json");
  await mkdir(dirname(outputPath), { recursive: true });
  await writeFile(outputPath, `${JSON.stringify(document, null, 2)}\n`, "utf8");
  await app.close();

  process.stdout.write(`Generated OpenAPI 3.1 document: ${outputPath}\n`);
}

void generateOpenApiDocument();
