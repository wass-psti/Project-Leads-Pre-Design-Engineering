import { ValidationPipe } from "@nestjs/common";
import type { INestApplication } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { withHostedFixture } from "../../identity/hosted-http-fixture.js";
import { AppModule } from "../../app.module.js";
import { DatabaseService } from "../../database/database.module.js";

type Data = Record<string, unknown>;
const record = (value: unknown) => value as Data;
const enabled = process.env.CI === "true" && Boolean(process.env.DATABASE_URL);
const lines = (workspace: Data) => workspace.lines as Data[];
const totals = (workspace: Data) => record(workspace.totals);

describe.skipIf(!enabled)("CP-PL-PDE-01D BOQ PostgreSQL acceptance", () => {
  let app: INestApplication;
  let database: DatabaseService;
  let base = "";
  let admin = "";
  let sales = "";
  let engineer = "";
  let viewer = "";
  let leadId = "";
  let cloneId = "";
  let legacyId = "";
  let endpoint = "";
  let quoteId = "";
  const item = { description: "PLC processor", quantity: "2", unit: "pcs", section: "PLC and I/O", note: " x ", modelPartNo: "PLC-001" };

  async function request(path: string, method = "GET", data?: Data, actor = admin) {
    const response = await fetch(base + path, { method, headers: { ...(data ? { "content-type": "application/json" } : {}), ...(actor ? { "x-actor-id": actor } : {}) }, ...(data ? { body: JSON.stringify(data) } : {}) });
    return { status: response.status, payload: await response.json() as unknown };
  }
  async function send(path: string, method = "GET", data?: Data, status = 200, actor = admin) {
    const result = await request(path, method, data, actor);
    expect(result.status, JSON.stringify(result.payload)).toBe(status);
    return record(result.payload);
  }
  beforeAll(async () => {
    const db = new URL(process.env.DATABASE_URL ?? "");
    if (!["localhost","127.0.0.1"].includes(db.hostname) || db.pathname !== "/plpde" || process.env.PLPDE_SYNTHETIC_COSTING !== "true") throw new Error("BOQ acceptance requires disposable synthetic CI.");
    app = await NestFactory.create(AppModule, { logger: false });
    app.setGlobalPrefix("api/v1");
    app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }));
    await app.listen(0, "127.0.0.1");
    base = await app.getUrl() + "/api/v1";
    database = app.get(DatabaseService);
    async function user(roleKey: string) {
      return String((await send("/users", "POST", { name: "BOQ " + roleKey, email: "boq-" + crypto.randomUUID() + "@example.test", roleKey }, 201)).id);
    }
    admin = await user("admin"); sales = await user("sales_estimator"); engineer = await user("engineer"); viewer = await user("viewer");
    const client = await send("/clients", "POST", { name: "BOQ synthetic client " + crypto.randomUUID(), preferredCurrencyCode: "PHP" }, 201);
    const data = { clientId: client.id, typeKey: "project", sourceKey: "email", assignees: [{ userId: admin, roleOnLead: "lead engineer" }], designObjectives: "Upgrade PLC", scopeIn: "Controls", scopeOut: "Civil", timelineStart: "2026-12-15", timelineEnd: "2027-01-15" };
    leadId = String((await send("/leads", "POST", { ...data, name: "BOQ primary synthetic" }, 201)).id);
    cloneId = String((await send("/leads", "POST", { ...data, name: "BOQ clone synthetic" }, 201)).id);
    legacyId = String((await send("/leads", "POST", { ...data, name: "BOQ legacy synthetic" }, 201)).id);
    endpoint = "/leads/" + leadId + "/boq";
  }, 30000);
  afterAll(async () => { if (app) await app.close(); });

  it("FR-F1–F5 creates normalized lines, preserves notes and distinguishes zero from missing", async () => {
    const initial = await send(endpoint);
    expect(initial.commercial).toBe(true);
    expect(initial.markupPct).toBe("35");
    expect(initial.staleDays).toBe(90);
    expect(totals(initial).ready).toBe(false);
    const priced = await send(endpoint + "/lines", "POST", { ...item, version: initial.version, buyingPrice: "100.00", buyingCurrencyCode: "PHP" }, 201);
    expect(lines(priced)[0]).toMatchObject({ description: item.description, quantity: "2", note: " x ", noteFlag: "LOW_INFORMATION", buyingPrice: "100", sellingTotal: "270.00", unit: { code: "pc" } });
    expect(totals(priced)).toMatchObject({ sellingTotal: "270.00", costTotal: "200.00", marginTotal: "70.00", marginPct: "25.93", ready: true });
    const zero = await send(endpoint + "/lines", "POST", { ...item, version: priced.version, description: "Free issue", buyingPrice: "0", buyingCurrencyCode: "PHP" }, 201);
    expect(lines(zero)[1]).toMatchObject({ pricingState: "PRICED", sellingTotal: "0.00", buyingPrice: "0" });
    const pending = await send(endpoint + "/lines", "POST", { ...item, version: zero.version, description: "Unpriced switch" }, 201);
    expect(lines(pending)[2]).toMatchObject({ pricingState: "PENDING_PRICE", sellingTotal: null });
    expect(totals(pending)).toMatchObject({ pending: 1, ready: false });
    await send(endpoint + "/lines", "POST", { ...item, version: pending.version, unit: "unknown-unit" }, 400);
    await send(endpoint + "/lines", "POST", { ...item, version: pending.version, quantity: "0" }, 400);
    await send(endpoint + "/lines", "POST", { ...item, version: pending.version, buyingPrice: "-1", buyingCurrencyCode: "PHP" }, 400);
    expect((await send(endpoint)).version).toBe(pending.version);
  });

  it("FR-F6 mixed currencies use dated rates, report missing FX and preserve issued quote snapshots", async () => {
    const rate = { fromCurrencyCode: "USD", toCurrencyCode: "PHP", rate: "56", effectiveDate: "2026-11-01", source: "Synthetic fixture" };
    await send(endpoint + "/fx", "POST", rate, 201);
    await send(endpoint + "/fx", "POST", { ...rate, rate: "99", effectiveDate: "2099-01-01" }, 201);
    await send(endpoint + "/fx", "POST", { ...rate, fromCurrencyCode: "PHP", toCurrencyCode: "EUR", rate: "0.015625" }, 201);
    await send(endpoint + "/fx", "POST", { ...rate, fromCurrencyCode: "PHP", toCurrencyCode: "SGD", rate: "0.025" }, 201);
    const current = await send(endpoint);
    const usd = await send(endpoint + "/lines", "POST", { ...item, version: current.version, description: "USD module", quantity: "1", buyingPrice: "10", buyingCurrencyCode: "USD" }, 201);
    expect(lines(usd).find((line) => line.description === "USD module")?.sellingTotal).toBe("756.00");
    const eur = await send(endpoint + "/lines", "POST", { ...item, version: usd.version, description: "EUR module", quantity: "1", buyingPrice: "10", buyingCurrencyCode: "EUR" }, 201);
    expect(lines(eur).find((line) => line.description === "EUR module")?.sellingTotal).toBe("864.00");
    const quote = await database.prisma.quote.create({ data: { leadId, quoteNo: "BOQ-TEST-" + crypto.randomUUID().slice(0,8), status: "SENT", currencyCode: "PHP", markupPctSnapshot: "35", fxSnapshot: { USD: "56" }, taxRuleSnapshot: {}, taxRateSnapshot: "0", subtotal: "270", grandTotal: "270", sentAt: new Date() } });
    quoteId = quote.id;
    const sgd = await send(endpoint + "/currency", "PATCH", { version: eur.version, currencyCode: "SGD" });
    expect(lines(sgd).find((line) => line.description === "USD module")?.sellingTotal).toBe("18.90");
    const sar = await send(endpoint + "/currency", "PATCH", { version: sgd.version, currencyCode: "SAR" });
    expect(totals(sar).missingFx).toBe(4);
    expect(totals(sar).ready).toBe(false);
    const php = await send(endpoint + "/currency", "PATCH", { version: sar.version, currencyCode: "PHP" });
    expect(totals(php).sellingTotal).toBe("1890.00");
    const preserved = await database.prisma.quote.findUniqueOrThrow({ where: { id: quoteId } });
    expect(preserved.fxSnapshot).toEqual(quote.fxSnapshot);
    expect(preserved.grandTotal.toString()).toBe("270");
    expect(preserved.currencyCode).toBe("PHP");
    expect(preserved.version).toBe(quote.version);
  });

  it("FR-F1 edits, reorders and archives with parent/line versions and immutable revisions", async () => {
    const current = await send(endpoint);
    const first = lines(current)[0]!;
    const originalDate = first.priceRecordedAt;
    const updated = await send(endpoint + "/lines/" + first.id, "PATCH", { ...item, version: current.version, lineVersion: first.version, note: "Revised engineering note", buyingPrice: "100.0000", buyingCurrencyCode: "PHP" });
    expect(lines(updated)[0]?.priceRecordedAt).toBe(originalDate);
    await send(endpoint + "/lines/" + first.id, "PATCH", { ...item, version: current.version, lineVersion: first.version }, 409);
    await send(endpoint + "/lines/" + first.id, "PATCH", { ...item, version: updated.version, lineVersion: first.version }, 409);
    const ids = lines(updated).map((line) => line.id).reverse();
    const reordered = await send(endpoint + "/order", "PUT", { version: updated.version, lineIds: ids });
    expect(lines(reordered).map((line) => line.id)).toEqual(ids);
    const pending = lines(reordered).find((line) => line.description === "Unpriced switch")!;
    const archived = await send(endpoint + "/lines/" + pending.id + "/archive", "POST", { version: reordered.version, lineVersion: pending.version }, 201);
    expect(totals(archived).ready).toBe(true);
    expect((await database.prisma.boqLine.findUniqueOrThrow({ where: { id: String(pending.id) } })).archivedAt).toBeTruthy();
    const history = (await request(endpoint + "/history")).payload as Data[];
    expect(history.length).toBeGreaterThan(5);
    expect(history.some((revision) => lines(record(revision.snapshot)).some((line) => line.note === " x "))).toBe(true);
    expect(history.some((revision) => lines(record(revision.snapshot)).some((line) => line.description === "Unpriced switch"))).toBe(true);
    expect(history[0]?.actor).toBe("BOQ admin");
  });

  it("FR-F1 Excel preview/import is mapped, atomic and preserves x/y note text", async () => {
    const current = await send(endpoint);
    const mapping = { description: 0, quantity: 1, unit: 2, note: 3, section: 4, buyingPrice: 5, buyingCurrencyCode: 6 };
    const data = { text: 'Item\tQty\tUnit\tNote\tSection\tPrice\tCurrency\r\n"Cable\tshielded"\t2\tlenght\t"y"\tWiring\t12.5\tPHP', mapping, hasHeader: true };
    const preview = await send(endpoint + "/import/preview", "POST", data, 201);
    expect(preview.count).toBe(1);
    expect((preview.rows as Data[])[0]).toMatchObject({ description: "Cable\tshielded", note: "y", noteFlag: "LOW_INFORMATION", unit: "length", buyingPrice: "12.5", buyingCurrencyCode: "PHP", section: "Wiring" });
    const invalid = { ...data, text: data.text + "\r\nBad row\t0\tpc\tx\tWiring\t1\tPHP", version: current.version };
    await send(endpoint + "/import", "POST", invalid, 400);
    expect(lines(await send(endpoint))).toHaveLength(lines(current).length);
    const imported = await send(endpoint + "/import", "POST", { ...data, version: current.version }, 201);
    expect(lines(imported).at(-1)).toMatchObject({ description: "Cable\tshielded", quantity: "2", note: "y", unit: { code: "length" }, sellingTotal: "33.75" });
    await send(endpoint + "/import", "POST", { ...data, version: current.version }, 409);
  });

  it("FR-F1 cloning appends independent lines and retains price age only when explicitly requested", async () => {
    const source = await send(endpoint);
    const target = "/leads/" + cloneId + "/boq";
    const empty = await send(target);
    const copied = await send(target + "/clone", "POST", { version: empty.version, sourceLeadId: leadId, includePrices: true }, 201);
    expect(lines(copied)).toHaveLength(lines(source).length);
    expect(lines(copied).map((line) => line.priceRecordedAt)).toEqual(lines(source).map((line) => line.priceRecordedAt));
    expect(lines(copied).some((line) => lines(source).some((original) => original.id === line.id))).toBe(false);
    expect((await send(endpoint)).version).toBe(source.version);
    const technical = await send(target + "/clone", "POST", { version: copied.version, sourceLeadId: leadId, includePrices: false }, 201);
    expect(lines(technical).slice(lines(copied).length).every((line) => line.buyingPrice === null)).toBe(true);
    await send(target + "/clone", "POST", { version: technical.version, sourceLeadId: cloneId, includePrices: false }, 400);
  });

  it("FR-F9 flags unknown legacy age, refreshes explicitly, and reads dated configuration", async () => {
    const target = "/leads/" + legacyId + "/boq";
    const unit = await database.prisma.unit.findUniqueOrThrow({ where: { code: "pc" } });
    await database.prisma.boqLine.create({ data: { leadId: legacyId, position: 1, description: "Legacy part", quantity: "1", unitId: unit.id, buyingPrice: "50", buyingCurrencyCode: "PHP", priceStatus: "PRICED" } });
    const before = await send(target);
    expect(lines(before)[0]).toMatchObject({ priceRecordedAt: null, stalePrice: true });
    const line = lines(before)[0]!;
    const refreshed = await send(target + "/lines/" + line.id, "PATCH", { description: "Legacy part", quantity: "1", unit: "pc", version: before.version, lineVersion: line.version, refreshPrice: true });
    expect(lines(refreshed)[0]?.priceRecordedAt).toBeTruthy();
    expect(lines(refreshed)[0]?.stalePrice).toBe(false);
    await send(target + "/configuration", "POST", { key: "boq_stale_price_days", value: "7", effectiveDate: "2099-01-01T00:00:00Z" }, 201);
    expect((await send(target)).staleDays).toBe(90);
    const setting = await send(target + "/configuration", "POST", { key: "boq_stale_price_days", value: "60", effectiveDate: new Date().toISOString() }, 201);
    expect(setting.staleDays).toBe(60);
    const snapshot = await database.prisma.auditLog.findFirstOrThrow({ where: { entityType: "boq_revision", entityId: legacyId }, orderBy: { createdAt: "desc" } });
    const old = JSON.parse(JSON.stringify(snapshot.diff)) as { lines: { priceRecordedAt: string }[] };
    old.lines[0]!.priceRecordedAt = new Date(Date.now() - 75 * 86400000).toISOString();
    // Seed a separate historical revision in disposable CI, not a mutation of existing audit history.
    await database.prisma.auditLog.create({ data: { action: "boq.revision", entityType: "boq_revision", entityId: legacyId, actorId: admin, diff: old, createdAt: new Date() } });
    expect(lines(await send(target))[0]?.stalePrice).toBe(true);
  });

  it("R5 omits protected fields in ordinary projections, rejects price writes, and never trusts the selector outside synthetic mode", async () => {
    for (const actor of [engineer, viewer, ""]) {
      const view = await send(endpoint, "GET", undefined, 200, actor);
      expect(view.commercial).toBe(false);
      for (const line of lines(view)) {
        expect(line).not.toHaveProperty("buyingPrice");
        expect(line).not.toHaveProperty("buyingCurrencyCode");
        expect(line).not.toHaveProperty("costTotal");
        expect(line).not.toHaveProperty("marginPct");
      }
      expect(view.totals).not.toHaveProperty("costTotal");
      expect(view.totals).not.toHaveProperty("marginTotal");
      expect(view).not.toHaveProperty("markupPct");
      const history = (await request(endpoint + "/history", "GET", undefined, actor)).payload as Data[];
      expect(lines(record(history[0]?.snapshot))[0]).not.toHaveProperty("buyingPrice");
      await send(endpoint + "/lines", "POST", { ...item, version: view.version, buyingPrice: "1", buyingCurrencyCode: "PHP" }, 403, actor);
    }
    expect((await send(endpoint, "GET", undefined, 200, sales)).commercial).toBe(true);
    const snapshot=await send(endpoint);
    const value = process.env.PLPDE_SYNTHETIC_COSTING;
    delete process.env.PLPDE_SYNTHETIC_COSTING;
    try {
      // A non-disposable request now requires genuine configured identity, even for reads.
      const view=await send(endpoint,"GET",undefined,503);
      expect(view).not.toHaveProperty("lines");
      expect(view).not.toHaveProperty("totals");
      await send(endpoint + "/lines", "POST", { ...item, version: snapshot.version, buyingPrice: "1", buyingCurrencyCode: "PHP" }, 503);
    } finally { if (value !== undefined) process.env.PLPDE_SYNTHETIC_COSTING = value; }
    expect((await send(endpoint)).version).toBe(snapshot.version);
  });

  it("applies effective global markup without rewriting historical quote snapshots", async () => {
    const before = await send(endpoint);
    const original = lines(before).find((line) => line.description === item.description)!;
    const effectiveDate = new Date().toISOString();
    const data = { key: "markup_pct", value: "40", effectiveDate };
    await send(endpoint + "/configuration", "POST", data, 403, sales);
    const changed = await send(endpoint + "/configuration", "POST", data, 201);
    expect(changed.markupPct).toBe("40");
    expect(lines(changed).find((line) => line.id === original.id)?.sellingTotal).toBe("280.00");
    await send(endpoint + "/configuration", "POST", data, 409);
    await send(endpoint + "/lines", "POST", { ...item, version: changed.version, markupPct: "5" }, 400);
    const quote = await database.prisma.quote.findUniqueOrThrow({ where: { id: quoteId } });
    expect(quote.markupPctSnapshot.toString()).toBe("35");
    expect(quote.grandTotal.toString()).toBe("270");
    const restored = await send(endpoint + "/configuration", "POST", { ...data, value: "35", effectiveDate: new Date().toISOString() }, 201);
    expect(restored.markupPct).toBe("35");
  });

  it("serializes concurrent writes and keeps template sections and issued quotes intact", async () => {
    const engineering = "/leads/" + leadId + "/engineering";
    const before = await send(engineering);
    const template = (before.templates as Data[]).find((entry) => entry.key === "plc_upgrade")!;
    await send(engineering + "/template", "POST", { version: record(before.lead).version, templateId: template.id }, 201);
    const current = await send(endpoint);
    expect(current.suggestedSections).toContain("PLC and I/O");
    const body = { ...item, version: current.version, description: "Concurrent line" };
    const outcomes = await Promise.all([request(endpoint + "/lines", "POST", body), request(endpoint + "/lines", "POST", body)]);
    expect(outcomes.map((outcome) => outcome.status).sort()).toEqual([201,409]);
    const final = await send(endpoint);
    expect(lines(final).filter((line) => line.description === "Concurrent line")).toHaveLength(1);
    const quote = await database.prisma.quote.findUniqueOrThrow({ where: { id: quoteId } });
    expect(quote.grandTotal.toString()).toBe("270");
    expect(quote.markupPctSnapshot.toString()).toBe("35");
  });

  it("hosted HTTP identity preserves financial projections and permits Engineer note-only updates",async()=>{
    const fixtureLead=String((await send("/leads","POST",{name:"Hosted identity acceptance "+crypto.randomUUID(),clientId:String((await send("/clients","POST",{name:"Hosted client "+crypto.randomUUID(),preferredCurrencyCode:"PHP"},201)).id),typeKey:"project",sourceKey:"email",assignees:[{userId:admin,roleOnLead:"lead engineer"}],designObjectives:"PLC upgrade",scopeIn:"Controls",scopeOut:"Civil",timelineStart:"2026-12-15",timelineEnd:"2027-01-15"},201)).id);
    const path="/leads/"+fixtureLead+"/boq";
    await withHostedFixture({admin,sales,engineer,viewer},async headers=>{
      async function call(url:string,role:string,method="GET",data?:Data,status=200){
        const response=await fetch(base+url,{method,headers:{...headers(role),...(data?{"content-type":"application/json"}:{})},...(data?{body:JSON.stringify(data)}:{})});
        const value=record(await response.json());expect(response.status,JSON.stringify(value)).toBe(status);return value;
      }
      expect((await fetch(base+path,{headers:{"x-actor-id":admin}})).status).toBe(401);
      expect(await call("/identity/session","engineer")).toEqual({id:engineer,role:"engineer"});
      const first=await call(path,"sales");
      const priced=await call(path+"/lines","sales","POST",{...item,version:first.version,buyingPrice:"100",buyingCurrencyCode:"PHP"},201);
      const line=lines(priced)[0]!;
      expect(line.buyingPrice).toBe("100");
      expect(await database.prisma.boqLine.findUniqueOrThrow({where:{id:String(line.id)}})).toMatchObject({createdById:sales,updatedById:sales});
      const adminView=await call(path,"admin");expect(lines(adminView)[0]?.buyingPrice).toBe("100");
      for(const role of ["engineer","viewer"]){
        const ordinary=await call(path,role);
        expect(ordinary.commercial).toBe(false);
        expect(lines(ordinary)[0]).not.toHaveProperty("buyingPrice");
        expect(ordinary.totals).not.toHaveProperty("costTotal");
        expect(lines(ordinary)[0]?.sellingTotal).toBe(line.sellingTotal);
      }
      const edit={...item,version:priced.version,lineVersion:line.version,note:"Engineer note only"};
      await call(path+"/lines/"+line.id,"engineer","PATCH",{...edit,quantity:"3"},403);
      await call(path+"/lines/"+line.id,"engineer","PATCH",{...edit,buyingPrice:"1"},403);
      await call(path+"/lines/"+line.id,"viewer","PATCH",edit,403);
      const edited=await call(path+"/lines/"+line.id,"engineer","PATCH",edit);
      expect(lines(edited)[0]).toMatchObject({quantity:"2",note:"Engineer note only"});
      expect(lines(edited)[0]).not.toHaveProperty("buyingPrice");
      expect(await database.prisma.boqLine.findUniqueOrThrow({where:{id:String(line.id)}})).toMatchObject({updatedById:engineer,quantity:expect.anything()});
      expect(lines(await call(path,"admin"))[0]?.buyingPrice).toBe("100");
      await call("/users/"+admin+"/saved-views","engineer","GET",undefined,403);
      const saved=await call("/users/"+engineer+"/saved-views","engineer","POST",{name:"Hosted personal view",configuration:{}},201);
      expect(saved.userId).toBe(engineer);expect(saved.createdById).toBe(engineer);
    });
  },60000);
});
