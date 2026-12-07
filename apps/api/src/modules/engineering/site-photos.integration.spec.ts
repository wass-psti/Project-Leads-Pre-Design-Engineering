import { createHash } from "node:crypto";
import { ValidationPipe } from "@nestjs/common";
import type { INestApplication } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AppModule } from "../../app.module.js";
import { DatabaseService } from "../../database/database.module.js";
import { presign } from "./site-photo-storage.js";

const enabled = process.env.CI === "true" && Boolean(process.env.DATABASE_URL);
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR0sAAAAASUVORK5CYII=", "base64");
type Data = Record<string, unknown>;
const record = (value: unknown) => value as Data;

describe.skipIf(!enabled)("FR-E4 native photos: actual S3 and ClamD integration", () => {
  let app: INestApplication;
  let database: DatabaseService;
  let base = "";
  let actor = "";
  let leadId = "";
  let visitId = "";
  let otherVisitId = "";
  let otherLeadId = "";
  let endpoint = "";
  let attachmentId = "";
  let objectKey = "";
  async function json(path: string, method = "GET", body?: Data, status = 200) {
    const response = await fetch(base + path, { method, headers: { ...(body ? { "content-type": "application/json" } : {}), ...(actor ? { "x-actor-id": actor } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const value: unknown = await response.json();
    expect(response.status, JSON.stringify(value)).toBe(status);
    return value;
  }
  async function upload(bytes: Buffer, mime = "image/png", status = 201, path = endpoint) {
    const form = new FormData();
    form.append("photo", new Blob([new Uint8Array(bytes)], { type: mime }), "site-panel.png");
    const response = await fetch(base + path, { method: "POST", headers: { "x-actor-id": actor }, body: form });
    const value: unknown = await response.json();
    expect(response.status, JSON.stringify(value)).toBe(status);
    return record(value);
  }
  beforeAll(async () => {
    if (process.env.S3_ENDPOINT !== "http://127.0.0.1:9000" || process.env.S3_BUCKET !== "plpde-ci-photos" || process.env.CLAMD_HOST !== "127.0.0.1") {
      throw new Error("Native photo integration requires disposable CI services.");
    }
    app = await NestFactory.create(AppModule, { logger: false });
    app.setGlobalPrefix("api/v1");
    app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }));
    await app.listen(0, "127.0.0.1");
    base = await app.getUrl() + "/api/v1";
    database = app.get(DatabaseService);
    actor = String(record(await json("/users", "POST", { name: "Site photo integration engineer", email: "photo-" + crypto.randomUUID() + "@example.test", roleKey: "engineer" }, 201)).id);
    const clientId = record(await json("/clients", "POST", { name: "Site photo integration " + crypto.randomUUID() }, 201)).id;
    const data = { clientId, typeKey: "project", sourceKey: "email", assignees: [{ userId: actor, roleOnLead: "lead engineer" }], designObjectives: "Inspect panel", scopeIn: "Controls", scopeOut: "Civil", timelineStart: "2026-12-15", timelineEnd: "2027-01-15" };
    leadId = String(record(await json("/leads", "POST", { ...data, name: "Site photo primary lead" }, 201)).id);
    otherLeadId = String(record(await json("/leads", "POST", { ...data, name: "Site photo other lead" }, 201)).id);
    const visit = { scheduledAt: "2026-12-17T03:00:00Z", status: "PLANNED", findings: "Inspect panel", checklist: [], photoUrls: ["https://example.com/external.jpg"] };
    visitId = String(record(await json("/leads/" + leadId + "/engineering/site-visits", "POST", visit, 201)).id);
    otherVisitId = String(record(await json("/leads/" + leadId + "/engineering/site-visits", "POST", { ...visit, findings: "Other visit" }, 201)).id);
    endpoint = "/leads/" + leadId + "/engineering/site-visits/" + visitId + "/photos";
  }, 30000);
  afterAll(async () => { if (app) await app.close(); });

  it("uploads actual bytes, persists metadata and audit, and returns an exact signed download", async () => {
    expect(await json(endpoint)).toEqual([]);
    const saved = await upload(png);
    attachmentId = String(saved.id);
    expect(saved.originalName).toBe("site-panel.png");
    expect(saved.mimeType).toBe("image/png");
    expect(saved.sizeBytes).toBe(png.length);
    expect(saved.checksum).toBe(createHash("sha256").update(png).digest("hex"));
    expect(saved.status).toBe("READY");
    expect(saved.scannedAt).toBeTruthy();
    expect(saved.uploadedById).toBe(actor);
    const attachment = await database.prisma.attachment.findUniqueOrThrow({ where: { id: attachmentId }, include: { file: true } });
    expect(attachment.ownerType).toBe("site_visit");
    expect(attachment.ownerId).toBe(visitId);
    expect(attachment.kind).toBe("PHOTO");
    expect(attachment.file.id).toBe(saved.fileId);
    expect(attachment.file.sizeBytes).toBe(BigInt(png.length));
    objectKey = attachment.file.storageKey;
    const audit = await database.prisma.auditLog.findFirst({ where: { entityId: visitId, action: "engineering.visit.photo.uploaded" } });
    expect(audit?.actorId).toBe(actor);
    expect(await json(endpoint)).toEqual([saved]);
    const signed = record(await json(endpoint + "/" + attachmentId + "/download"));
    expect(signed.expiresInSeconds).toBe(300);
    const url = new URL(String(signed.url));
    expect(url.searchParams.get("X-Amz-Expires")).toBe("300");
    const download = await fetch(url);
    expect(download.status).toBe(200);
    expect(Buffer.from(await download.arrayBuffer())).toEqual(png);
    expect(download.headers.get("content-disposition")).toContain("site-panel.png");
    expect((await fetch(url.origin + url.pathname)).status).toBe(403);
    url.searchParams.set("X-Amz-Signature", "0".repeat(64));
    expect((await fetch(url)).status).toBe(403);
    const expired = presign({ endpoint: "http://127.0.0.1:9000", publicEndpoint: "http://127.0.0.1:9000", bucket: "plpde-ci-photos", region: "us-east-1", accessKey: process.env.S3_ACCESS_KEY_ID ?? "", secretKey: process.env.S3_SECRET_ACCESS_KEY ?? "" }, "GET", objectKey, new Date(Date.now() - 600_000), 300);
    expect((await fetch(expired)).status).toBe(403);
  }, 30000);

  it("rejects cross-visit and cross-lead associations and unscanned files", async () => {
    const other = "/leads/" + leadId + "/engineering/site-visits/" + otherVisitId + "/photos";
    expect(await json(other)).toEqual([]);
    await json(other + "/" + attachmentId + "/download", "GET", undefined, 404);
    const wrong = "/leads/" + otherLeadId + "/engineering/site-visits/" + visitId + "/photos";
    await json(wrong, "GET", undefined, 404);
    await upload(png, "image/png", 404, wrong);
    const file = await database.prisma.storedFile.findUniqueOrThrow({ where: { storageKey: objectKey } });
    await database.prisma.storedFile.update({ where: { id: file.id }, data: { status: "UPLOADED" } });
    try {
      expect(await json(endpoint)).toEqual([]);
      await json(endpoint + "/" + attachmentId + "/download", "GET", undefined, 404);
    } finally {
      await database.prisma.storedFile.update({ where: { id: file.id }, data: { status: "READY" } });
    }
  });

  it("rejects wrong media, scanner test signature and scanner/storage outages without new attachments", async () => {
    const count = await database.prisma.attachment.count({ where: { ownerType: "site_visit", ownerId: visitId } });
    await upload(Buffer.from("not an image but claimed PNG"), "image/png", 400);
    await upload(png, "image/jpeg", 400);
    const rejected = await upload(Buffer.concat([png, Buffer.from("PLPDE_CI_SCAN_MARKER")]), "image/png", 400);
    expect(rejected.message).toBe("Photo rejected by malware scanning.");
    const originalPort = process.env.CLAMD_PORT;
    process.env.CLAMD_PORT = "1";
    try { await upload(png, "image/png", 503); }
    finally { if (originalPort === undefined) delete process.env.CLAMD_PORT; else process.env.CLAMD_PORT = originalPort; }
    const originalEndpoint = process.env.S3_ENDPOINT;
    process.env.S3_ENDPOINT = "http://127.0.0.1:1";
    try { await upload(png, "image/png", 503); }
    finally { if (originalEndpoint === undefined) delete process.env.S3_ENDPOINT; else process.env.S3_ENDPOINT = originalEndpoint; }
    expect(await database.prisma.attachment.count({ where: { ownerType: "site_visit", ownerId: visitId } })).toBe(count);
    const visit = await database.prisma.siteVisit.findUniqueOrThrow({ where: { id: visitId } });
    expect(record(visit.checklist).photoUrls).toEqual(["https://example.com/external.jpg"]);
  }, 30000);
});
