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
  let siteId = "";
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
      preferredCurrencyCode: "PHP",
      preferredLanguage: "en-PH"
    }, actorId);
    expect(created.status).toBe(201);
    clientId = String(record(created.body).id);

    const updatedClient = await send(baseUrl, `/clients/${clientId}`, "PATCH", {
      version: 1,
      preferredLanguage: "en-PH"
    }, actorId);
    expect(updatedClient.status).toBe(200);
    expect(Number(record(updatedClient.body).version)).toBe(2);

    const unattributed = await send(baseUrl, "/clients", "POST", { name: "Unattributed audit client" });
    expect(unattributed.status).toBe(201);
    const unattributedAudit = await database.prisma.auditLog.findFirst({
      where: { entityId: String(record(unattributed.body).id) },
      orderBy: { createdAt: "desc" }
    });
    expect(unattributedAudit?.actorId).toBeNull();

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
    siteId = String(record(site.body).id);

    const updatedSite = await send(baseUrl, `/clients/${clientId}/sites/${siteId}`, "PATCH", {
      version: 1,
      name: "Main plant",
      address: "Mandaue City, Cebu, Philippines"
    }, actorId);
    expect(updatedSite.status).toBe(200);
    expect(Number(record(updatedSite.body).latitude)).toBeCloseTo(10.3236);
    expect(Number(record(updatedSite.body).longitude)).toBeCloseTo(123.9223);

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
    expect(client.preferredLanguage).toBe("en-PH");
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

    const incompleteProject = await send(baseUrl, "/leads", "POST", {
      name: "Incomplete project",
      clientId,
      typeKey: "project",
      sourceKey: "referral",
      assignees: [{ userId: actorId, roleOnLead: "lead engineer" }]
    }, actorId);
    expect(incompleteProject.status).toBe(400);
    expect((record(incompleteProject.body).missing as string[]).includes("Design objectives")).toBe(true);

    const siteVisitGate = await send(baseUrl, "/leads", "POST", {
      name: "Site visit costing gate",
      clientId,
      typeKey: "site_visit",
      sourceKey: "email",
      siteId,
      timelineStart: "2026-12-12",
      assignees: [{ userId: actorId, roleOnLead: "lead engineer" }]
    }, actorId);
    expect(siteVisitGate.status, JSON.stringify(siteVisitGate.body)).toBe(201);
    const missingObjectives = await send(baseUrl, `/leads/${record(siteVisitGate.body).id}/stage`, "POST", {
      version: 1,
      stageKey: "costing"
    }, actorId);
    expect(missingObjectives.status).toBe(409);
    expect((record(missingObjectives.body).missing as string[]).some((item) => item.includes("design objectives"))).toBe(true);

    const created = await send(baseUrl, "/leads", "POST", {
      name: "Northgate dosing line",
      clientId,
      typeKey: "project",
      sourceKey: "referral",
      designObjectives: "Upgrade the dosing control system and document the operating requirements.",
      scopeIn: "Control panel and field instrumentation",
      scopeOut: "Civil works",
      timelineStart: "2026-12-15",
      timelineEnd: "2027-02-15",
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
    expect(record(created.body).quoteCurrencyCode).toBe("PHP");
    expect(Number(record(record(created.body).completeness).percent)).toBe(100);

    const noteSearch = await send(baseUrl, "/leads?q=Initial%20client%20record");
    expect((record(noteSearch.body).items as Array<Record<string, unknown>>).some((item) => item.id === leadId)).toBe(true);

    const duplicate = await send(baseUrl, "/leads/duplicate-check", "POST", {
      name: "Northgate dosing line",
      clientId
    });
    expect(duplicate.status).toBe(201);
    expect((record(duplicate.body).duplicates as unknown[]).length).toBeGreaterThan(0);

    const invalidTimeline = await send(baseUrl, `/leads/${leadId}`, "PATCH", {
      version: 1,
      timelineStart: "2027-03-01"
    }, actorId);
    expect(invalidTimeline.status).toBe(400);

    const updated = await send(baseUrl, `/leads/${leadId}`, "PATCH", {
      version: 1,
      designObjectives: "Confirm the dosing control system upgrade and operating requirements.",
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
      version: 2,
      stageKey: "costing",
      reason: "Design objectives and assignee confirmed"
    }, actorId);
    expect(costing.status).toBe(201);
    expect(record(record(costing.body).stage).key).toBe("costing");
    const stageHistory = record(costing.body).stageHistory as Array<Record<string, unknown>>;
    const latestStageChange = record(stageHistory[stageHistory.length - 1]);
    expect(latestStageChange.reason).toBe("Design objectives and assignee confirmed");
    expect(latestStageChange.changedAt).toBeTruthy();

    const quotedGate = await send(baseUrl, `/leads/${leadId}/stage`, "POST", {
      version: 3,
      stageKey: "quoted"
    }, actorId);
    expect(quotedGate.status).toBe(409);
    expect((record(quotedGate.body).missing as string[]).some((item) => item.includes("Send a quote"))).toBe(true);

    const poGate = await send(baseUrl, `/leads/${leadId}/stage`, "POST", {
      version: 3,
      stageKey: "po_received"
    }, actorId);
    expect(poGate.status).toBe(409);

    const handoverGate = await send(baseUrl, `/leads/${leadId}/stage`, "POST", {
      version: 3,
      stageKey: "handed_over"
    }, actorId);
    expect(handoverGate.status).toBe(409);

    const lostGate = await send(baseUrl, `/leads/${leadId}/stage`, "POST", {
      version: 3,
      stageKey: "lost"
    }, actorId);
    expect(lostGate.status).toBe(409);

    const stuckGate = await send(baseUrl, `/leads/${leadId}/stage`, "POST", {
      version: 3,
      stageKey: "stuck"
    }, actorId);
    expect(stuckGate.status).toBe(409);

    const stuck = await send(baseUrl, `/leads/${leadId}/stage`, "POST", {
      version: 3,
      stageKey: "stuck",
      stuckReason: "Waiting for confirmed plant shutdown window",
      stuckOwnerId: actorId,
      reason: "Awaiting client schedule"
    }, actorId);
    expect(stuck.status).toBe(201);
    expect(record(record(stuck.body).stage).key).toBe("stuck");

    const reassigned = await send(baseUrl, `/leads/${leadId}/assignees`, "PUT", {
      version: 4,
      assignees: [
        { userId: actorId, roleOnLead: "sales" },
        { userId: replacementId, roleOnLead: "lead engineer" }
      ],
      reason: "Split commercial and technical ownership"
    }, actorId);
    expect(reassigned.status).toBe(200);
    expect((record(reassigned.body).assignees as unknown[]).length).toBe(2);

    const finalAssignment = await send(baseUrl, `/leads/${leadId}/assignees`, "PUT", {
      version: 5,
      assignees: [{ userId: replacementId, roleOnLead: "lead engineer" }],
      reason: "Transfer lead ownership"
    }, actorId);
    expect(finalAssignment.status).toBe(200);
    expect((record(finalAssignment.body).assignmentHistory as unknown[]).length).toBeGreaterThanOrEqual(4);

    const staleAssignment = await send(baseUrl, `/leads/${leadId}/assignees`, "PUT", {
      version: 5,
      assignees: [{ userId: replacementId, roleOnLead: "lead engineer" }]
    }, actorId);
    expect(staleAssignment.status).toBe(409);

    const phpQuoteNo = `QT-${leadId.slice(0, 8)}-PHP`;
    const usdQuoteNo = `QT-${leadId.slice(0, 8)}-USD`;
    await database.prisma.quote.createMany({
      data: [
        {
          leadId,
          quoteNo: phpQuoteNo,
          revision: 1,
          status: "SENT",
          currencyCode: "PHP",
          markupPctSnapshot: "0",
          fxSnapshot: {},
          taxRuleSnapshot: {},
          taxRateSnapshot: "0",
          grandTotal: "1000.0000"
        },
        {
          leadId,
          quoteNo: phpQuoteNo,
          revision: 2,
          status: "ACCEPTED",
          currencyCode: "PHP",
          markupPctSnapshot: "0",
          fxSnapshot: {},
          taxRuleSnapshot: {},
          taxRateSnapshot: "0",
          grandTotal: "1200.0000"
        },
        {
          leadId,
          quoteNo: usdQuoteNo,
          revision: 1,
          status: "SENT",
          currencyCode: "USD",
          markupPctSnapshot: "0",
          fxSnapshot: {},
          taxRuleSnapshot: {},
          taxRateSnapshot: "0",
          grandTotal: "100.0000"
        }
      ]
    });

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
      industry: "Food and beverage",
      preferredLanguage: "en-US"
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
    const sourceSiteId = String(record(sourceSite.body).id);

    const sourceLead = await send(baseUrl, "/leads", "POST", {
      name: "Secondary plant assessment",
      clientId: sourceClientId,
      typeKey: "site_visit",
      sourceKey: "email",
      siteId: sourceSiteId,
      timelineStart: "2026-12-20",
      assignees: [{ userId: actorId, roleOnLead: "sales" }]
    }, actorId);
    expect(sourceLead.status).toBe(201);
    sourceLeadId = String(record(sourceLead.body).id);

    const staleMerge = await send(baseUrl, `/clients/${sourceClientId}/merge`, "POST", {
      targetClientId: clientId,
      sourceVersion: 1,
      targetVersion: 99
    }, actorId);
    expect(staleMerge.status).toBe(409);

    const merge = await send(baseUrl, `/clients/${sourceClientId}/merge`, "POST", {
      targetClientId: clientId,
      sourceVersion: 1,
      targetVersion: 2
    }, actorId);
    expect(merge.status).toBe(201);
    expect(record(record(merge.body).moved).leads).toBe(1);
    expect(record(record(merge.body).moved).contacts).toBe(1);
    expect(record(record(merge.body).moved).sites).toBe(1);

    const movedLead = await send(baseUrl, `/leads/${sourceLeadId}`);
    expect(record(movedLead.body).clientId).toBe(clientId);
    const mergedClient = await send(baseUrl, `/clients/${clientId}`);
    expect(record(mergedClient.body).metrics).toBeTruthy();
    expect(Number(record(record(mergedClient.body).metrics).leadCount)).toBe(3);
    expect(record(mergedClient.body).preferredLanguage).toBe("en-PH");
    const quoteMetrics = record(mergedClient.body).metrics as Record<string, unknown>;
    expect(quoteMetrics.quoteCount).toBe(2);
    expect(quoteMetrics.acceptedQuoteCount).toBe(1);
    expect(quoteMetrics.quoteWinRateCount).toBe(50);
    expect(quoteMetrics.quoteWinRateValue).toBeNull();
    const currencyMetrics = quoteMetrics.quoteValuesByCurrency as Array<Record<string, unknown>>;
    expect(currencyMetrics).toHaveLength(2);
    const phpMetrics = currencyMetrics.find((item) => item.currencyCode === "PHP");
    const usdMetrics = currencyMetrics.find((item) => item.currencyCode === "USD");
    expect(phpMetrics?.quotedValue).toBe("1200.0000");
    expect(phpMetrics?.wonValue).toBe("1200.0000");
    expect(phpMetrics?.quoteWinRateValue).toBe(100);
    expect(usdMetrics?.quotedValue).toBe("100.0000");
    expect(usdMetrics?.wonValue).toBe("0.0000");
    expect(usdMetrics?.quoteWinRateValue).toBe(0);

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
        designObjectives: "Confirm the project objectives.",
        scopeIn: "Panel design",
        scopeOut: "Civil works",
        timelineStart: "2026-12-20",
        timelineEnd: "2027-01-20",
        assignees: [{ userId: actorId, roleOnLead: "sales" }]
      }, actorId),
      send(baseUrl, "/leads", "POST", {
        name: "Concurrent project two",
        clientId,
        typeKey: "project",
        sourceKey: "email",
        designObjectives: "Confirm the project objectives.",
        scopeIn: "Panel design",
        scopeOut: "Civil works",
        timelineStart: "2026-12-20",
        timelineEnd: "2027-01-20",
        assignees: [{ userId: actorId, roleOnLead: "sales" }]
      }, actorId)
    ]);
    expect(concurrent.map((item) => item.status)).toEqual([201, 201]);
    const numbers = concurrent.map((item) => String(record(item.body).leadNo));
    expect(new Set(numbers).size).toBe(2);

    await database.prisma.task.updateMany({
      where: { leadId, assignedToId: null, archivedAt: null, status: "OPEN" },
      data: { assignedToId: actorId }
    });
    const workload = await send(baseUrl, "/users/workload?discipline=PLC");
    expect(workload.status).toBe(200);
    const workloadItems = record(workload.body).items as Array<Record<string, unknown>>;
    expect(workloadItems.every((item) => (item.disciplineTags as string[]).includes("PLC"))).toBe(true);
    const actorWorkload = workloadItems.find((item) => item.id === actorId);
    expect(Number(actorWorkload?.openLeadCount)).toBeGreaterThan(0);
    expect(Number(actorWorkload?.openTaskCount)).toBeGreaterThan(0);

    const bulkItems = concurrent.map((item) => ({
      leadId: String(record(item.body).id),
      version: Number(record(item.body).version)
    }));
    const bulkAssignment = await send(baseUrl, "/leads/bulk/assign", "POST", {
      items: bulkItems,
      assignee: { userId: replacementId, roleOnLead: "estimator" },
      reason: "Bulk assignment acceptance"
    }, actorId);
    expect(bulkAssignment.status).toBe(201);
    expect(Number(record(bulkAssignment.body).updatedCount)).toBe(2);

    const refreshedBulkLeads = await Promise.all(bulkItems.map((item) => send(baseUrl, `/leads/${item.leadId}`)));
    const bulkStage = await send(baseUrl, "/leads/bulk/stage", "POST", {
      items: refreshedBulkLeads.map((item) => ({
        leadId: String(record(item.body).id),
        version: Number(record(item.body).version)
      })),
      stageKey: "costing",
      reason: "Bulk costing acceptance"
    }, actorId);
    expect(bulkStage.status).toBe(201);
    expect(Number(record(bulkStage.body).updatedCount)).toBe(2);

    const afterBulkStage = await Promise.all(bulkItems.map((item) => send(baseUrl, `/leads/${item.leadId}`)));
    const blockedBulkStage = await send(baseUrl, "/leads/bulk/stage", "POST", {
      items: afterBulkStage.map((item) => ({
        leadId: String(record(item.body).id),
        version: Number(record(item.body).version)
      })),
      stageKey: "quoted"
    }, actorId);
    expect(Number(record(blockedBulkStage.body).failedCount)).toBe(2);

    // A partial PATCH must validate the effective persisted record, not just the DTO.
    const [firstPartialLead] = afterBulkStage;
    if (!firstPartialLead) throw new Error("Expected a lead from the bulk stage response.");
    const partialLead = record(firstPartialLead.body);
    const partialId = String(partialLead.id);
    const partialVersion = Number(partialLead.version);
    const clearedRequiredField = await send(baseUrl, `/leads/${partialId}`, "PATCH", {
      version: partialVersion,
      designObjectives: null
    }, actorId);
    expect(clearedRequiredField.status).toBe(400);

    const partialUpdate = await send(baseUrl, `/leads/${partialId}`, "PATCH", {
      version: partialVersion,
      name: "Concurrent project renamed"
    }, actorId);
    expect(partialUpdate.status, JSON.stringify(partialUpdate.body)).toBe(200);
    expect(record(partialUpdate.body).version).toBe(partialVersion + 1);
    expect(record(partialUpdate.body).name).toBe("Concurrent project renamed");
    for (const field of ["designObjectives", "scopeIn", "scopeOut", "timelineStart", "timelineEnd"]) {
      expect(record(partialUpdate.body)[field]).toEqual(partialLead[field]);
    }
  });

  it("requires reassignment before deactivation and preserves historical attribution", async () => {
    const blocked = await send(baseUrl, `/users/${actorId}/deactivate`, "POST", {}, actorId);
    expect(blocked.status).toBe(409);
    expect((record(blocked.body).openLeads as unknown[]).length).toBeGreaterThan(0);
    expect((record(blocked.body).openTasks as unknown[]).length).toBeGreaterThan(0);

    const deactivated = await send(baseUrl, `/users/${actorId}/deactivate`, "POST", {
      reassignToUserId: replacementId
    }, actorId);
    expect(deactivated.status).toBe(201);
    expect(record(deactivated.body).status).toBe("DEACTIVATED");
    expect(Number(record(deactivated.body).openLeadsReassigned)).toBeGreaterThan(0);
    expect(Number(record(deactivated.body).openTasksReassigned)).toBeGreaterThan(0);

    const directory = await send(baseUrl, "/users?includeDeactivated=true");
    const former = (directory.body as Array<Record<string, unknown>>).find((user) => user.id === actorId);
    expect(former?.status).toBe("DEACTIVATED");

    const lead = await send(baseUrl, `/leads/${sourceLeadId}`);
    const history = record(lead.body).assignmentHistory as Array<Record<string, unknown>>;
    expect(history.some((entry) => record(entry.user).id === actorId)).toBe(true);
    expect(history.some((entry) => record(entry.user).id === replacementId)).toBe(true);

    const reassignedTask = await database.prisma.task.findFirst({
      where: { leadId, assignedToId: replacementId, archivedAt: null, status: "OPEN" }
    });
    expect(reassignedTask).not.toBeNull();
  });
});
