import { ValidationPipe } from "@nestjs/common";
import type { INestApplication } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AppModule } from "../../app.module.js";
import { DatabaseService } from "../../database/database.module.js";

const integrationEnabled = process.env.CI === "true" && Boolean(process.env.DATABASE_URL);
type RecordData = Record<string, unknown>;
function record(value: unknown): RecordData { return value as RecordData; }

describe.skipIf(!integrationEnabled)("CP-PL-PDE-01C FR-E1–E5 engineering workflow", () => {
  let app: INestApplication;
  let database: DatabaseService;
  let baseUrl = "";
  let actorId = "";
  let leadId = "";
  let otherLeadId = "";
  let endpoint = "";
  async function send(path: string, method = "GET", body?: RecordData, expected = 200) {
    const response = await fetch(baseUrl + "/api/v1" + path, {
      method, headers: { ...(body ? { "content-type": "application/json" } : {}), ...(actorId ? { "x-actor-id": actorId } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {})
    });
    const payload: unknown = await response.json();
    expect(response.status, JSON.stringify(payload)).toBe(expected);
    return record(payload);
  }

  beforeAll(async () => {
    app = await NestFactory.create(AppModule, { logger: false });
    app.setGlobalPrefix("api/v1");
    app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }));
    await app.listen(0, "127.0.0.1");
    baseUrl = await app.getUrl();
    database = app.get(DatabaseService);
    const user = await send("/users", "POST", { name: "Engineering integration owner", email: "engineering-" + crypto.randomUUID() + "@example.test", roleKey: "engineer" }, 201);
    actorId = String(user.id);
    const client = await send("/clients", "POST", { name: "Engineering integration client " + crypto.randomUUID() }, 201);
    const lead = { clientId: client.id, typeKey: "project", sourceKey: "email", assignees: [{ userId: actorId, roleOnLead: "lead engineer" }], designObjectives: "Replace PLC", scopeIn: "Controls", scopeOut: "Civil", timelineStart: "2026-12-10", timelineEnd: "2027-01-10" };
    leadId = String((await send("/leads", "POST", { ...lead, name: "Engineering integration primary" }, 201)).id);
    otherLeadId = String((await send("/leads", "POST", { ...lead, name: "Engineering integration secondary" }, 201)).id);
    endpoint = "/leads/" + leadId + "/engineering";
  }, 30000);

  afterAll(async () => { if (app) await app.close(); });

  it("FR-E1 persists structured brief, preserves intake fields and rejects stale concurrent edits", async () => {
    const initial = await send(endpoint);
    const version = Number(record(initial.lead).version);
    const body = { version, standards: "IEC 61131", siteConditions: "Indoor plant", ioCounts: { di: 16, do: 8, ai: 4, ao: 2 }, protocols: ["Modbus TCP", "Modbus TCP"], powerRatings: "24 VDC", environment: "IP54 enclosure" };
    const saved = await send(endpoint + "/brief", "PATCH", body);
    expect(record(saved.lead).ioCounts).toEqual(body.ioCounts);
    expect(record(saved.lead).protocols).toEqual(["Modbus TCP"]);
    expect(record(saved.lead).designObjectives).toBe("Replace PLC");
    expect(record(saved.progress).requirementsComplete).toBe(9);
    await send(endpoint + "/brief", "PATCH", { ...body, standards: "Stale" }, 409);
    await send(endpoint + "/brief", "PATCH", { ...body, version: Number(record(saved.lead).version), ioCounts: { di: -1, do: 0, ai: 0, ao: 0 } }, 400);
    expect(record((await send(endpoint)).lead).standards).toBe("IEC 61131");
    const audits = await database.prisma.auditLog.findMany({ where: { entityId: leadId, action: "engineering.brief.updated" } });
    expect(audits).toHaveLength(1);
    expect(audits[0]?.actorId).toBe(actorId);
  });

  it("FR-E2 seeds seven templates and applies questions idempotently without deleting existing items", async () => {
    const initial = await send(endpoint);
    const templates = initial.templates as RecordData[];
    expect(templates).toHaveLength(7);
    const template = templates.find((item) => item.key === "plc_upgrade");
    expect(template).toBeDefined();
    const applied = await send(endpoint + "/template", "POST", { version: record(initial.lead).version, templateId: template?.id }, 201);
    expect((applied.register as unknown[])).toHaveLength(3);
    expect(record(record(applied.lead).disciplineTemplate).defaultSections).toEqual(["PLC and I/O", "Communications", "Panel and installation"]);
    const repeated = await send(endpoint + "/template", "POST", { version: record(applied.lead).version, templateId: template?.id }, 201);
    expect(repeated.register).toEqual(applied.register);
    expect(await database.prisma.boqLine.count({ where: { leadId } })).toBe(0);
  });

  it("FR-E3 creates all register types, resolves a risk and rejects cross-lead or stale writes", async () => {
    for (const kind of ["ASSUMPTION", "RISK", "OPEN_QUESTION"]) {
      const data = { kind, title: "Integration " + kind, description: "Engineering note", ownerId: actorId, status: "OPEN", dueDate: "2026-12-20" };
      const item = await send(endpoint + "/register", "POST", data, 201);
      expect(item.ownerId).toBe(actorId);
      if (kind === "RISK") {
        const patch = { ...data, version: item.version, status: "RESOLVED" };
        await send("/leads/" + otherLeadId + "/engineering/register/" + item.id, "PATCH", patch, 404);
        const resolved = await send(endpoint + "/register/" + item.id, "PATCH", patch);
        expect(resolved.resolvedAt).toBeTruthy();
        await send(endpoint + "/register/" + item.id, "PATCH", patch, 409);
        const audit = await database.prisma.auditLog.findFirst({ where: { entityId: String(item.id), action: "engineering.register.updated" } });
        expect(audit?.actorId).toBe(actorId);
      }
    }
    expect(record((await send(endpoint)).progress).outstandingItems).toBe(5);
  });

  it("FR-E4 persists checklist, findings and HTTPS photo references with version checks", async () => {
    const body = { scheduledAt: "2026-12-15T03:00:00.000Z", status: "PLANNED", findings: "Survey planned", checklist: [{ label: "Inspect panel", done: false }], photoUrls: ["https://example.com/site.jpg"] };
    const visit = await send(endpoint + "/site-visits", "POST", body, 201);
    await send(endpoint + "/site-visits/" + visit.id, "PATCH", { ...body, version: visit.version, photoUrls: ["javascript:alert(1)"] }, 400);
    const done = await send(endpoint + "/site-visits/" + visit.id, "PATCH", { ...body, version: visit.version, status: "COMPLETED", findings: "Panel inspected", checklist: [{ label: "Inspect panel", done: true }] });
    expect(done.completedAt).toBeTruthy();
    expect(record(done.checklist).photoUrls).toEqual(body.photoUrls);
    await send(endpoint + "/site-visits/" + visit.id, "PATCH", { ...body, version: visit.version }, 409);
    expect(record((await send(endpoint)).progress).completedVisits).toBe(1);
  });

  it("FR-E5 preserves revision review history, resets new revisions and keeps the existing pipeline gate", async () => {
    const body = { kind: "I/O list", title: "PLC I/O schedule", revision: "A", status: "DRAFT", reviewedById: null, reviewNotes: "", dueDate: "2026-12-20" };
    const item = await send(endpoint + "/deliverables", "POST", body, 201);
    await send(endpoint + "/deliverables/" + item.id, "PATCH", { ...body, version: item.version, status: "APPROVED", reviewedById: actorId }, 400);
    const review = await send(endpoint + "/deliverables/" + item.id, "PATCH", { ...body, version: item.version, status: "IN_REVIEW" });
    const approved = await send(endpoint + "/deliverables/" + item.id, "PATCH", { ...body, version: review.version, status: "APPROVED", reviewedById: actorId, reviewNotes: "Reviewed" });
    expect(approved.reviewedById).toBe(actorId);
    expect(approved.reviewedAt).toBeTruthy();
    expect(record((await send(endpoint)).progress).approvedDeliverables).toBe(1);
    const revised = await send(endpoint + "/deliverables/" + item.id, "PATCH", { ...body, revision: "B", version: approved.version, status: "APPROVED", reviewedById: actorId });
    expect(revised.status).toBe("DRAFT");
    expect(revised.reviewedAt).toBeNull();
    expect(revised.reviewedById).toBeNull();
    const audit = await database.prisma.auditLog.findMany({ where: { entityId: String(item.id), action: "engineering.deliverable.updated" } });
    expect(audit).toHaveLength(3);
    expect(audit.some((entry) => record(record(entry.diff).before).status === "APPROVED")).toBe(true);
    const current = await send("/leads/" + leadId);
    const costing = await send("/leads/" + leadId + "/stage", "POST", { version: current.version, stageKey: "costing" }, 201);
    expect(record(costing.stage).key).toBe("costing");
  });

  it("FR-E6 opt-in review gate preserves default costing and requires an assigned lead engineer sign-off", async () => {
    const otherEndpoint = "/leads/" + otherLeadId + "/engineering";
    const initial = await send(otherEndpoint);
    expect(record(initial.technicalReview).required).toBe(false);
    const policy = await send(otherEndpoint + "/review-policy", "PATCH", { version: record(initial.lead).version, required: true });
    expect(record(policy.technicalReview).required).toBe(true);
    const blocked = await send("/leads/" + otherLeadId + "/stage", "POST", { version: record(policy.lead).version, stageKey: "costing" }, 409);
    expect(blocked.missing).toContain("Record the lead engineer technical review sign-off.");
    const data = { kind: "Technical review", title: "Technical review", revision: "A", status: "IN_REVIEW", reviewNotes: "", reviewedById: null };
    const review = await send(otherEndpoint + "/deliverables", "POST", data, 201);
    const submitted = await send(otherEndpoint);
    expect(Number(record(submitted.lead).version)).toBeGreaterThan(Number(record(policy.lead).version));
    await send("/leads/" + otherLeadId + "/stage", "POST", { version: record(policy.lead).version, stageKey: "costing" }, 409);
    const outsider = await send("/users", "POST", { name: "Unassigned reviewer", email: "reviewer-" + crypto.randomUUID() + "@example.test", roleKey: "engineer" }, 201);
    await send(otherEndpoint + "/deliverables/" + review.id, "PATCH", { ...data, version: review.version, status: "APPROVED", reviewedById: outsider.id }, 400);
    const approved = await send(otherEndpoint + "/deliverables/" + review.id, "PATCH", { ...data, version: review.version, status: "APPROVED", reviewedById: actorId, reviewNotes: "Ready for costing" });
    const signed = await send(otherEndpoint);
    expect(record(signed.technicalReview).signedOff).toBe(true);
    expect(Number(record(signed.lead).version)).toBeGreaterThan(Number(record(submitted.lead).version));
    const revised = await send(otherEndpoint + "/deliverables/" + review.id, "PATCH", { ...data, version: approved.version, revision: "B" });
    const reset = await send(otherEndpoint);
    expect(record(reset.technicalReview).signedOff).toBe(false);
    await send("/leads/" + otherLeadId + "/stage", "POST", { version: record(signed.lead).version, stageKey: "costing" }, 409);
    const gate = await send("/leads/" + otherLeadId + "/stage", "POST", { version: record(reset.lead).version, stageKey: "costing" }, 409);
    expect(gate.missing).toContain("Record the lead engineer technical review sign-off.");
    const resubmitted = await send(otherEndpoint + "/deliverables/" + review.id, "PATCH", { ...data, version: revised.version, revision: "B" });
    await send(otherEndpoint + "/deliverables/" + review.id, "PATCH", { ...data, version: resubmitted.version, revision: "B", status: "APPROVED", reviewedById: actorId, reviewNotes: "Revision B ready" });
    const final = await send(otherEndpoint);
    const moved = await send("/leads/" + otherLeadId + "/stage", "POST", { version: record(final.lead).version, stageKey: "costing" }, 201);
    expect(record(moved.stage).key).toBe("costing");
    expect(record((await send(endpoint)).technicalReview).required).toBe(false);
  });
});
