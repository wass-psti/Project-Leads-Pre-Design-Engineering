import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient } from "./client.js";

const integrationEnabled = process.env.CI === "true" && Boolean(process.env.DATABASE_URL);
const prisma = integrationEnabled ? createPrismaClient() : undefined;

function database() {
  if (!prisma) throw new Error("PostgreSQL integration tests require the disposable CI database.");
  return prisma;
}

describe.skipIf(!integrationEnabled)("PostgreSQL foundation", () => {
  beforeAll(async () => {
    await database().$connect();
  });

  afterAll(async () => {
    if (prisma) await prisma.$disconnect();
  });

  it("seeds the four roles, eight stages, seven lead types and five currencies", async () => {
    const db = database();
    const [roles, stages, leadTypes, currencies, lostReasons] = await Promise.all([
      db.role.findMany({ select: { key: true }, orderBy: { key: "asc" } }),
      db.stageDefinition.findMany({
        select: { key: true, label: true, requiresStuckReason: true, requiresLostReason: true },
        orderBy: { sortOrder: "asc" }
      }),
      db.leadTypeDefinition.findMany({ orderBy: { sortOrder: "asc" } }),
      db.currency.findMany({ select: { id: true, code: true, isBase: true, minorUnit: true }, orderBy: { code: "asc" } }),
      db.lostReason.findMany({ select: { key: true }, orderBy: { key: "asc" } })
    ]);

    expect(roles.map((role) => role.key)).toEqual(["admin", "engineer", "sales_estimator", "viewer"]);
    expect(stages.map((stage) => stage.label)).toEqual([
      "New", "Engineering", "Costing", "Quoted", "PO received", "Handed over", "Stuck", "Lost"
    ]);
    expect(stages.find((stage) => stage.key === "stuck")?.requiresStuckReason).toBe(true);
    expect(stages.find((stage) => stage.key === "lost")?.requiresLostReason).toBe(true);
    expect(leadTypes.map((type) => type.key)).toEqual([
      "project", "quotation_request", "technical_support", "service", "site_visit", "pre_bid", "telemarketing"
    ]);
    const rawLeadTypes = await db.$queryRaw<Array<{ key: string; requiredFields: string[]; defaultChecklist: unknown }>>`
      SELECT "key", "requiredFields", "defaultChecklist"
      FROM "lead_type_definitions"
      ORDER BY "sortOrder" ASC
    `;
    console.log("Lead type data diagnostic:", JSON.stringify({
      prisma: leadTypes.map((type) => ({
        key: type.key,
        requiredFields: type.requiredFields,
        defaultChecklist: type.defaultChecklist
      })),
      raw: rawLeadTypes
    }));
    expect(leadTypes.every((type) =>
      Array.isArray(type.requiredFields) &&
      type.requiredFields.length > 0 &&
      Array.isArray(type.defaultChecklist)
    )).toBe(true);
    expect(lostReasons.map((reason) => reason.key)).toEqual(["cancelled", "competitor", "no-response", "other", "price", "scope", "timing"]);
    expect(currencies.map((currency) => currency.code)).toEqual(["EUR", "PHP", "SAR", "SGD", "USD"]);
    expect(currencies.every((currency) => /^[0-9a-f-]{36}$/i.test(currency.id))).toBe(true);
    expect(currencies.filter((currency) => currency.isBase).map((currency) => currency.code)).toEqual(["PHP"]);
    expect(currencies.every((currency) => currency.minorUnit === 2)).toBe(true);
  });

  it("seeds PHP, global 35 percent markup and initial operating defaults", async () => {
    const settings = await database().setting.findMany({
      where: { key: { in: ["markup_pct", "base_currency", "quote_validity_days", "stale_lead_days"] } },
      select: { key: true, value: true }
    });
    const values = new Map(settings.map((setting) => [setting.key, setting.value]));
    expect(values.get("markup_pct")).toBe(35);
    expect(values.get("base_currency")).toBe("PHP");
    expect(values.get("quote_validity_days")).toBe(30);
    expect(values.get("stale_lead_days")).toBe(14);
  });

  it("matches the approved four-role capability matrix as configuration data", async () => {
    const commonRead = [
      "lead.read",
      "client.read",
      "stage.read",
      "assignee.read",
      "boq.read",
      "quote.read",
      "quote.selling.read",
      "quote.total.read",
      "catalog.read",
      "activity.read"
    ];

    const expected = {
      admin: [
        ...commonRead,
        "lead.write", "lead.stage.change", "client.write", "cost.read",
        "boq.write", "boq.note.write", "boq.price.write", "quote.write",
        "catalog.price.read", "catalog.write", "catalog.price.write",
        "supplier.read", "rfq.manage", "activity.write", "handover.manage",
        "project.code.issue", "fx.manage", "markup.manage", "users.manage",
        "roles.manage", "configuration.manage", "audit.read", "data.export",
        "data.export.cost"
      ],
      sales_estimator: [
        ...commonRead,
        "lead.write", "lead.stage.change", "client.write", "cost.read",
        "boq.write", "boq.note.write", "boq.price.write", "quote.write",
        "catalog.price.read", "catalog.write", "catalog.price.write",
        "supplier.read", "rfq.manage", "activity.write", "handover.manage",
        "project.code.issue", "data.export", "data.export.cost"
      ],
      engineer: [...commonRead, "boq.note.write", "activity.write"],
      viewer: [...commonRead]
    };

    const rows = await database().role.findMany({
      where: { key: { in: Object.keys(expected) } },
      include: { permissions: { include: { permission: { select: { key: true } } } } }
    });

    const actual = Object.fromEntries(
      rows.map((role) => [
        role.key,
        role.permissions.map((link) => link.permission.key).sort()
      ])
    );

    expect(Object.keys(actual).sort()).toEqual(Object.keys(expected).sort());
    for (const [roleKey, permissionKeys] of Object.entries(expected)) {
      expect(actual[roleKey]).toEqual([...permissionKeys].sort());
    }
  });

  it("enforces unique role keys", async () => {
    await expect(
      database().role.create({ data: { key: "admin", name: "Duplicate admin" } })
    ).rejects.toMatchObject({ code: "P2002" });
  });

  it("enforces currency foreign keys", async () => {
    await expect(
      database().client.create({
        data: {
          name: "Invalid currency integration fixture",
          normalizedName: `invalid-currency-${randomUUID()}`,
          preferredCurrencyCode: "ZZZ"
        }
      })
    ).rejects.toMatchObject({ code: "P2003" });
  });

  it("allows only one concurrent update for the same expected version", async () => {
    const db = database();
    const record = await db.setting.create({
      data: {
        key: `ci.optimistic-version.${randomUUID()}`,
        value: 0,
        effectiveFrom: new Date("2026-12-07T00:00:00.000Z")
      }
    });

    try {
      const attempts = await Promise.all([
        db.setting.updateMany({
          where: { id: record.id, version: 1 },
          data: { value: 1, version: { increment: 1 } }
        }),
        db.setting.updateMany({
          where: { id: record.id, version: 1 },
          data: { value: 2, version: { increment: 1 } }
        })
      ]);
      expect(attempts.map((attempt) => attempt.count).sort()).toEqual([0, 1]);

      const saved = await db.setting.findUniqueOrThrow({ where: { id: record.id } });
      expect(saved.version).toBe(2);
      expect([1, 2]).toContain(saved.value);
    } finally {
      await db.setting.delete({ where: { id: record.id } });
    }
  });
});
