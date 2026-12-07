import { ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import type { INestApplication } from "@nestjs/common";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AppModule } from "../../app.module.js";
import { DatabaseService } from "../../database/database.module.js";

const integrationEnabled = process.env.CI === "true" && Boolean(process.env.DATABASE_URL);

type ApiResult = {
  status: number;
  body: unknown;
};

async function send(
  baseUrl: string,
  path: string,
  method = "GET",
  body?: Record<string, unknown>,
  actorId?: string
): Promise<ApiResult> {
  const response = await fetch(`${baseUrl}/api/v1${path}`, {
    method,
    headers: {
      ...(body ? { "content-type": "application/json" } : {}),
      ...(actorId ? { "x-actor-id": actorId } : {})
    },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  const payload = await response.json() as unknown;
  return { status: response.status, body: payload };
}

function record(value: unknown): Record<string, unknown> {
  return value as Record<string, unknown>;
}

describe.skipIf(!integrationEnabled)("CP-PL-PDE-01B client and lead workflow", () => {
  let app: INestApplication;
  let baseUrl = "";
  let actorId = "";
  let replacementId = "";
  let clientId = "";
  let leadId = "";
  let sourceClientId = "";
  let sourceLeadId = "";
  let database: DatabaseService;

  beforeAll(async () => {
    app = await NestFactory.create(AppModule, { logger: false });
    app.setGlobalPrefix("api/v1");
    app.useGlobalPipes(new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: true
    }));
    await app.listen(0, "127.0.0.1");
    baseUrl = await app.getUrl();
    database = app.get(DatabaseService);

    const actor = await send(baseUrl, "/users", "POST", {
      email: `lead-owner-${crypto.randomUUID()}@example.test`,
      name: "Lead workflow owner",
      roleKey: "admin",
      jobTitle: "Sales estimator",
      disciplineTags: ["PLC", "SCADA"]
    });
    expect(actor.status).toBe(201);
    actorId = String(record(actor.body).id);

    const replacement = await send(baseUrl, "/users", "POST", {
      email: `lead-replacement-${crypto.randomUUID()}@example.test`,
      name: "Lead workflow replacement",
      roleKey: "engineer",
      jobTitle: "Lead engineer",
      disciplineTags: ["PLC"]
    }, actorId);
    expect(replacement.status).toBe(201);
    replacementId = String(record(replacement.body).id);
  }, 30000);

  afterAll(async () => {
    if (app) await app.close();
  });

  it("creates and manages clients, contacts and sites with duplicate detection", async () => {
    const configuration = await send(baseUrl, "/configuration/lead-intake");
    expect(configuration.status).toBe(200);
    const config = record(configuration.body);
    expect((config.stages as unknown[]).length).toBe(8);
    expect((config.leadTypes as unknown[]).length).toBe(7);
    expect((config.leadSources as unknown[]).length).toBe(6);
    expect((config.lostReasons as unknown[]).length).toBeGreaterThanOrEqual(1);

    const created = await send(baseUrl, "/clients", "POST", {
      name: "Northgate Feedmill",
      industry: "Food and beverage",
      address: "Mandaue City, Philippines",
      notes: "Initial client record",
      preferredCurrencyCode: "PHP"
    }, actorId);
    expect(created.status).toBe(201);
    clientId = String(record(created.body).id);

    const duplicate = await send(baseUrl, "/clients/duplicate-check", "POST", {
      name: "Northgate Feedmil"
    });
    expect(duplicate.status).toBe(201);
    const duplicates = record(duplicate.body).duplicates as Array<Record<string, unknown>>;
    expect(duplicates.some((item) => item.id === clientId && Number(item.similarityPercent) >= 90)).toBe(true);

    const contact = await send(baseUrl, `/clients/${clientId}/contacts`, "POST", {
      name: "Operations contact",
      roleTitle: "Plant manager",
      email: "operations@example.test",
      phone: "+63 900 000 0000",
      preferredLanguage: "en-PH",
      isPrimary: true
    }, actorId);
    expect(contact.status).toBe(201);
    const contactId = String(record(contact.body).id);

    const site = await send(baseUrl, `/clients/${clientId}/sites`, "POST", {
      name: "Main plant",
      address: "Mandaue City, Philippines",
      latitude: 10.3236,
      longitude: 123.9223
    }, actorId);
    expect(site.status).toBe(201);
    const siteId = String(record(site.body).id);

    const updatedContact = await send(
      baseUrl,
      `/clients/${clientId}/contacts/${contactId}`,
      "PATCH",
      {
        version: 1,
        name: "Operations contact",
        roleTitle: "Engineering manager",
        email: "operations@example.test",
        phone: "+63 900 000 0000",
        preferredLanguage: "en-PH",
        isPrimary: true
      },
      actorId
    );
    expect(updatedContact.status).toBe(200);

    const detail = await send(baseUrl, `/clients/${clientId}`);
    expect(detail.status).toBe(200);
    const client = record(detail.body);
    expect((client.contacts as unknown[]).length).toBe(1);
    expect((client.sites as unknown[]).length).toBe(1);
    expect(client.preferredCurrencyCode).toBe("PHP");
    expect(siteId).toBeTruthy();
  });

  it("creates leads, records assignments, enforces stage gates and supports client merge", async () => {
    const leadType = await database.prisma.leadTypeDefinition.findFirstOrThrow({
      where: { key: "project" },
      select: { id: true, defaultChecklist: true }
    });
    const source = await database.prisma.leadSourceDefinition.findFirstOrThrow({
      where: { key: "referral" },
      select: { key: true }
    });
    expect(Array.isArray(leadType.defaultChecklist)).toBe(true);
    expect(source.key).toBe("referral");

    const created = await send(baseUrl, "/leads", "POST", {
      name: "Northgate dosing line",
      clientId,
      typeKey: "project",
      sourceKey: "referral",
      assignees: [{ userId: actorId, roleOnLead: "lead engineer" }]
    }, actorId);
    expect(created.status).toBe(201);
    leadId = String(record(created.body).id);
    expect(record(created.body).leadNo).toMatch(/^LD-\d{4}-\d{4,}$/);
    expect(record(record(created.body).stage).key).toBe("new");
    expect((record(created.body).assignees as unknown[]).length).toBe(1);
    expect((record(created.body).tasks as unknown[]).length).toBe(4);
    expect((record(created.body).stageHistory as unknown[]).length).toBe(1);
    expect((record(created.body).assignmentHistory as unknown[]).length).toBe(1);

    const duplicate = await send(baseUrl, "/leads/duplicate-check", "POST", {
      name: "Northgate dosing line",
      clientId
    });
    expect(duplicate.status).toBe(201);
    expect((record(duplicate.body).duplicates as unknown[]).length).toBeGreaterThan(0);

    const missingObjectives = await send(baseUrl, `/leads/${leadId}/stage`, "POST", {
      stageKey: "costing"
    }, actorId);
    expect(missingObjectives.status).toBe(409);
    expect((record(missingObjectives.body).missing as string[]).some((item) => item.includes("design objectives"))).toBe(true);

    const updated = await send(baseUrl, `/leads/${leadId}`, "PATCH", {
      version: 1,
      designObjectives: "Upgrade the dosing control system and document the operating requirements.",
      scopeIn: "Control panel and field instrumentation",
      scopeOut: "Civil works"
    }, actorId);
    expect(updated.status).toBe(200);
    expect(record(updated.body).version).toBe(2);

    const staleUpdate = await send(baseUrl, `/leads/${leadId}`, "PATCH", {
      version: 1,
      name: "Stale overwrite attempt"
    }, actorId);
    expect(staleUpdate.status).toBe(409);

    const costing = await send(baseUrl, `/leads/${leadId}/stage`, "POST", {
      stageKey: "costing",
      reason: "Design objectives and assignee confirmed"
    }, actorId);
    expect(costing.status).toBe(201);
    expect(record(record(costing.body).stage).key).toBe("costing");

    const quotedGate = await send(baseUrl, `/leads/${leadId}/stage`, "POST", {
      stageKey: "quoted"
    }, actorId);
    expect(quotedGate.status).toBe(409);
    expect((record(quotedGate.body).missing as string[]).some((item) => item.includes("Send a quote"))).toBe(true);

    const stuckGate = await send(baseUrl, `/leads/${leadId}/stage`, "POST", {
      stageKey: "stuck"
    }, actorId);
    expect(stuckGate.status).toBe(409);

    const stuck = await send(baseUrl, `/leads/${leadId}/stage`, "POST", {
      stageKey: "stuck",
      stuckReason: "Waiting for confirmed plant shutdown window",
      stuckOwnerId: actorId,
      reason: "Awaiting client schedule"
    }, actorId);
    expect(stuck.status).toBe(201);
    expect(record(record(stuck.body).stage).key).toBe("stuck");

    const reassigned = await send(baseUrl, `/leads/${leadId}/assignees`, "PUT", {
      assignees: [
        { userId: actorId, roleOnLead: "sales" },
        { userId: replacementId, roleOnLead: "lead engineer" }
      ],
      reason: "Split commercial and technical ownership"
    }, actorId);
    expect(reassigned.status).toBe(200);
    expect((record(reassigned.body).assignees as unknown[]).length).toBe(2);

    const finalAssignment = await send(baseUrl, `/leads/${leadId}/assignees`, "PUT", {
      assignees: [{ userId: replacementId, roleOnLead: "lead engineer" }],
      reason: "Transfer lead ownership"
    }, actorId);
    expect(finalAssignment.status).toBe(200);
    expect((record(finalAssignment.body).assignmentHistory as unknown[]).length).toBeGreaterThanOrEqual(4);

    const savedView = await send(baseUrl, `/users/${actorId}/saved-views`, "POST", {
      name: "My stuck projects",
      configuration: { stageKey: "stuck", typeKey: "project" },
      isDefault: true
    }, actorId);
    expect(savedView.status).toBe(201);
    const savedViews = await send(baseUrl, `/users/${actorId}/saved-views`);
    expect(savedViews.status).toBe(200);
    expect((savedViews.body as unknown[]).length).toBe(1);

    const list = await send(baseUrl, "/leads?view=kanban&stageKey=stuck");
    expect(list.status).toBe(200);
    expect(record(list.body).view).toBe("kanban");
    expect((record(list.body).items as unknown[]).length).toBeGreaterThan(0);

    const calendar = await send(baseUrl, "/leads?view=calendar");
    expect(record(calendar.body).view).toBe("calendar");
    const timeline = await send(baseUrl, "/leads?view=timeline");
    expect(record(timeline.body).view).toBe("timeline");

    const sourceClient = await send(baseUrl, "/clients", "POST", {
      name: "Northgate Feedmil",
      industry: "Food and beverage"
    }, actorId);
    expect(sourceClient.status).toBe(201);
    sourceClientId = String(record(sourceClient.body).id);

    const sourceContact = await send(baseUrl, `/clients/${sourceClientId}/contacts`, "POST", {
      name: "Duplicate contact",
      email: "duplicate@example.test"
    }, actorId);
    expect(sourceContact.status).toBe(201);

    const sourceSite = await send(baseUrl, `/clients/${sourceClientId}/sites`, "POST", {
      name: "Secondary plant",
      address: "Lapu-Lapu City, Philippines"
    }, actorId);
    expect(sourceSite.status).toBe(201);

    const sourceLead = await send(baseUrl, "/leads", "POST", {
      name: "Secondary plant assessment",
      clientId: sourceClientId,
      typeKey: "site_visit",
      sourceKey: "email",
      assignees: [{ userId: actorId, roleOnLead: "sales" }]
    }, actorId);
    expect(sourceLead.status).toBe(201);
    sourceLeadId = String(record(sourceLead.body).id);

    const merge = await send(baseUrl, `/clients/${sourceClientId}/merge`, "POST", {
      targetClientId: clientId
    }, actorId);
    expect(merge.status).toBe(201);
    expect(record(record(merge.body).moved).leads).toBe(1);
    expect(record(record(merge.body).moved).contacts).toBe(1);
    expect(record(record(merge.body).moved).sites).toBe(1);

    const movedLead = await send(baseUrl, `/leads/${sourceLeadId}`);
    expect(record(movedLead.body).clientId).toBe(clientId);
    const mergedClient = await send(baseUrl, `/clients/${clientId}`);
    expect(record(mergedClient.body).metrics).toBeTruthy();
    expect(Number(record(record(mergedClient.body).metrics).leadCount)).toBe(2);

    const mergeAudit = await database.prisma.auditLog.findFirst({
      where: { action: "client.merged", entityId: clientId },
      orderBy: { createdAt: "desc" }
    });
    expect(mergeAudit).not.toBeNull();

    const concurrent = await Promise.all([
      send(baseUrl, "/leads", "POST", {
        name: "Concurrent project one",
        clientId,
        typeKey: "project",
        sourceKey: "email",
        assignees: [{ userId: actorId, roleOnLead: "sales" }]
      }, actorId),
      send(baseUrl, "/leads", "POST", {
        name: "Concurrent project two",
        clientId,
        typeKey: "project",
        sourceKey: "email",
        assignees: [{ userId: actorId, roleOnLead: "sales" }]
      }, actorId)
    ]);
    expect(concurrent.map((item) => item.status)).toEqual([201, 201]);
    const numbers = concurrent.map((item) => String(record(item.body).leadNo));
    expect(new Set(numbers).size).toBe(2);
  });

  it("requires reassignment before deactivation and preserves historical attribution", async () => {
    const blocked = await send(baseUrl, `/users/${actorId}/deactivate`, "POST", {}, actorId);
    expect(blocked.status).toBe(409);
    expect((record(blocked.body).openLeads as unknown[]).length).toBeGreaterThan(0);

    const deactivated = await send(baseUrl, `/users/${actorId}/deactivate`, "POST", {
      reassignToUserId: replacementId
    }, actorId);
    expect(deactivated.status).toBe(201);
    expect(record(deactivated.body).status).toBe("DEACTIVATED");
    expect(Number(record(deactivated.body).openLeadsReassigned)).toBeGreaterThan(0);

    const directory = await send(baseUrl, "/users?includeDeactivated=true");
    const former = (directory.body as Array<Record<string, unknown>>).find((user) => user.id === actorId);
    expect(former?.status).toBe("DEACTIVATED");

    const lead = await send(baseUrl, `/leads/${sourceLeadId}`);
    const history = record(lead.body).assignmentHistory as Array<Record<string, unknown>>;
    expect(history.some((entry) => record(entry.user).id === actorId)).toBe(true);
    expect(history.some((entry) => record(entry.user).id === replacementId)).toBe(true);
  });
});
