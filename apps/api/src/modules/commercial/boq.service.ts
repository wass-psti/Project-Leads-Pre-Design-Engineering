import { currentHostedActor, disposableIdentityMode } from "../../identity/request-identity.js";
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { priceBoqLine, summarizeBoq } from "@plpde/domain";
import type { BoqPricingContext } from "@plpde/domain";
import type { Prisma } from "@plpde/database";
import { DatabaseService } from "../../database/database.module.js";
import { isHandoverLocked, requireOpenHandover } from "../operations/handover-lock.js";
import { invalidateProcurement } from "../operations/procurement-evidence.js";
import { resolveActor, writeAudit } from "../lead-management/shared.js";
import { decimalText, mapClipboard, noteFlag } from "./boq-helpers.js";
import type { CatalogToBoqDto } from "./catalog.dto.js";
import type { ArchiveBoqLineDto, BoqImportDto, BoqLineDto, BoqSettingDto, CloneBoqDto, CommitBoqImportDto, CreateBoqLineDto, CurrencyDto, FxEntryDto, ReorderBoqDto, UpdateBoqLineDto } from "./boq.dto.js";

const lineInclude = { unit: { select: { id: true, code: true, label: true } } } satisfies Prisma.BoqLineInclude;
type Line = Prisma.BoqLineGetPayload<{ include: typeof lineInclude }>;
type Access = { actor: string | null; commercial: boolean; admin: boolean };
type PriceDates = Record<string, string | null>;
type Snapshot = ReturnType<typeof buildSnapshot>;
const asJson = (value: unknown) => JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
const DAY = 86400000;

function buildSnapshot(lines: Line[], context: BoqPricingContext, priceDates: PriceDates, staleDays: number, version: number) {
  const priced = lines.map((line) => {
    const price = priceBoqLine({ quantity: line.quantity.toString(), buyingPrice: line.buyingPrice?.toString() ?? null, buyingCurrencyCode: line.buyingCurrencyCode }, context);
    const recorded = priceDates[line.id] ?? null;
    return {
      id: line.id, version: line.version, position: line.position, section: line.section, description: line.description,
      modelPartNo: line.modelPartNo, quantity: line.quantity.toString(), unit: line.unit, note: line.note, noteFlag: line.noteFlag,
      buyingPrice: line.buyingPrice?.toString() ?? null, buyingCurrencyCode: line.buyingCurrencyCode,
      priceRecordedAt: recorded, stalePrice: line.buyingPrice !== null && (!recorded || context.calculationDate.getTime() - new Date(recorded).getTime() > staleDays * DAY),
      pricingState: price.state, sellingUnitPrice: price.calculation?.sellingUnitPrice ?? null, sellingTotal: price.calculation?.lineTotal ?? null,
      costTotal: price.calculation?.costTotal ?? null, marginTotal: price.calculation?.marginTotal ?? null, marginPct: price.calculation?.marginPct ?? null,
      price
    };
  });
  const totals = summarizeBoq(priced.map((line) => line.price), context.currencyMinorUnit);
  return {
    version, currencyCode: context.quoteCurrencyCode, markupPct: context.globalMarkupPct, calculatedAt: context.calculationDate.toISOString(), staleDays,
    lines: priced.map(({ price, ...line }) => { void price; return line; }), totals
  };
}

// Never rely on selectable audit attribution as authenticated authorization.
// The privileged projection is restricted to explicit disposable CI/local synthetic data.
function syntheticMode() { return disposableIdentityMode(); }

function project(snapshot: Snapshot, commercial: boolean) {
  const lines = snapshot.lines.map((line) => ({
    id: line.id, version: line.version, position: line.position, section: line.section, description: line.description,
    modelPartNo: line.modelPartNo, quantity: line.quantity, unit: line.unit, note: line.note, noteFlag: line.noteFlag,
    pricingState: line.pricingState, sellingUnitPrice: line.sellingUnitPrice, sellingTotal: line.sellingTotal,
    ...(commercial ? { buyingPrice: line.buyingPrice, buyingCurrencyCode: line.buyingCurrencyCode, priceRecordedAt: line.priceRecordedAt,
      stalePrice: line.stalePrice, costTotal: line.costTotal, marginTotal: line.marginTotal, marginPct: line.marginPct } : {})
  }));
  const { sellingTotal, pending, missingFx, priced, ready } = snapshot.totals;
  return {
    version: snapshot.version, currencyCode: snapshot.currencyCode, calculatedAt: snapshot.calculatedAt, staleDays: snapshot.staleDays, lines,
    totals: { sellingTotal, pending, missingFx, priced, ready, ...(commercial ? {
      costTotal: snapshot.totals.costTotal, marginTotal: snapshot.totals.marginTotal, marginPct: snapshot.totals.marginPct
    } : {}) }, ...(commercial ? { markupPct: snapshot.markupPct } : {})
  };
}

@Injectable()
export class BoqService {
  constructor(private readonly database: DatabaseService) {}

  async access(tx: Prisma.TransactionClient, actorId?: string): Promise<Access> {
    const actor = await resolveActor(tx, actorId);
    const hosted=currentHostedActor();
    if (!actor || (!syntheticMode()&&hosted?.id!==actor)) return { actor, commercial: false, admin: false };
    const user = await tx.user.findUnique({ where: { id: actor }, select: { role: { select: { key: true, isActive: true, archivedAt: true } } } });
    const role = user?.role;
    const enabled = Boolean(role?.isActive && !role.archivedAt);
    return { actor, commercial: enabled && ["admin", "sales_estimator"].includes(role?.key ?? ""), admin: enabled && role?.key === "admin" };
  }

  private async lead(tx: Prisma.TransactionClient, id: string) {
    const lead = await tx.lead.findFirst({ where: { id, archivedAt: null }, select: {
      id: true, version: true, quoteCurrencyCode: true, disciplineTemplate: { select: { defaultSections: true } }
    } });
    if (!lead) throw new NotFoundException("Lead not found.");
    return lead;
  }

  private async lines(tx: Prisma.TransactionClient, id: string) {
    return tx.boqLine.findMany({ where: { leadId: id, archivedAt: null }, orderBy: { position: "asc" }, include: lineInclude });
  }

  private async setting(tx: Prisma.TransactionClient, key: string, now: Date) {
    return (await tx.setting.findFirst({ where: { key, archivedAt: null, effectiveFrom: { lte: now } }, orderBy: { effectiveFrom: "desc" } }))?.value;
  }

  async context(tx: Prisma.TransactionClient, currencyCode: string | null) {
    const now = new Date();
    const [markup, base, stale, currencies, rates] = await Promise.all([
      this.setting(tx, "markup_pct", now), this.setting(tx, "base_currency", now), this.setting(tx, "boq_stale_price_days", now),
      tx.currency.findMany({ where: { isActive: true, archivedAt: null }, orderBy: { code: "asc" } }),
      tx.fxRate.findMany({ where: { archivedAt: null, effectiveDate: { lte: now } } })
    ]);
    const baseCurrencyCode = typeof base === "string" ? base : "PHP";
    const selected = currencies.find((currency) => currency.code === (currencyCode ?? baseCurrencyCode));
    if (!selected) throw new BadRequestException("Choose an active quote currency.");
    const globalMarkupPct = decimalText(String(markup ?? 35), "Global markup", true, 3, 4);
    const staleDays = stale === undefined ? 90 : Number(stale);
    if (!Number.isInteger(staleDays) || staleDays < 1 || staleDays > 3650) throw new BadRequestException("Invalid global price-age setting.");
    const context: BoqPricingContext = {
      rates: rates.map((rate) => ({ fromCurrencyCode: rate.fromCurrencyCode, toCurrencyCode: rate.toCurrencyCode, rate: rate.rate.toString(), effectiveDate: rate.effectiveDate })),
      calculationDate: now, baseCurrencyCode, quoteCurrencyCode: selected.code, globalMarkupPct, currencyMinorUnit: selected.minorUnit
    };
    return { context, currencies, staleDays };
  }

  private async latestDates(tx: Prisma.TransactionClient, id: string): Promise<PriceDates> {
    const log = await tx.auditLog.findFirst({ where: { entityType: "boq_revision", entityId: id, action: "boq.revision", archivedAt: null }, orderBy: [{ createdAt: "desc" }, { id: "desc" }] });
    const snapshot = log?.diff as Snapshot | null | undefined;
    return Object.fromEntries((snapshot?.lines ?? []).map((line) => [line.id, line.priceRecordedAt]));
  }

  private async workspace(tx: Prisma.TransactionClient, id: string, access: Access, dates?: PriceDates) {
    const lead = await this.lead(tx, id);
    const [lines, config, priceDates, units, sources, issued] = await Promise.all([
      this.lines(tx, id), this.context(tx, lead.quoteCurrencyCode), dates ?? this.latestDates(tx, id),
      tx.unit.findMany({ where: { isActive: true, archivedAt: null }, orderBy: { code: "asc" }, select: { code: true, label: true } }),
      tx.lead.findMany({ where: { id: { not: id }, archivedAt: null }, orderBy: { name: "asc" }, select: { id: true, name: true, leadNo: true } }),
      tx.quote.count({ where: { leadId: id, archivedAt: null, sentAt: { not: null } } })
    ]);
    const snapshot = buildSnapshot(lines, config.context, priceDates, config.staleDays, lead.version);
    const sections = lead.disciplineTemplate?.defaultSections;
    return { snapshot, response: { ...project(snapshot, access.commercial), commercial: access.commercial, admin: access.admin,
      locked:await isHandoverLocked(tx,id), hostedRole:currentHostedActor()?.role??null, syntheticCosting: syntheticMode(), units, currencies: config.currencies.map(({ code, name }) => ({ code, name })), sources, issuedQuotes: issued,
      suggestedSections: Array.isArray(sections) ? sections.filter((item): item is string => typeof item === "string") : [] } };
  }

  async get(id: string, actorId?: string) {
    return this.database.prisma.$transaction(async (tx) => (await this.workspace(tx, id, await this.access(tx, actorId))).response, { isolationLevel: "RepeatableRead" });
  }

  async mutate(id: string, version: number, actorId: string | undefined, action: string,
    operation: (tx: Prisma.TransactionClient, access: Access, dates: PriceDates) => Promise<void>) {
    return this.database.prisma.$transaction(async (tx) => {
      const access = await this.access(tx, actorId);
      await this.lead(tx, id);
      const claimed = await tx.lead.updateMany({ where: { id, version, archivedAt: null }, data: { version: { increment: 1 }, updatedById: access.actor } });
      if (claimed.count !== 1) throw new ConflictException("The BOQ or lead changed. Reload before saving.");
      await requireOpenHandover(tx,id);
      const dates = await this.latestDates(tx, id);
      await operation(tx, access, dates);
      await invalidateProcurement(tx,id,access.actor,"BOQ changed",true);
      const result = await this.workspace(tx, id, access, dates);
      await writeAudit(tx, { actorId: access.actor, entityType: "boq_revision", entityId: id, action: "boq.revision", diff: asJson({ ...result.snapshot, operation: action }) });
      return result.response;
    });
  }

  async unit(tx: Prisma.TransactionClient, text: string) {
    const normalized = text.trim().toLowerCase();
    const unit = await tx.unit.findFirst({ where: { isActive: true, archivedAt: null, OR: [
      { code: { equals: normalized, mode: "insensitive" } }, { label: { equals: normalized, mode: "insensitive" } },
      { aliases: { some: { normalizedAlias: normalized, archivedAt: null } } }
    ] } });
    if (!unit) throw new BadRequestException("Unknown unit: " + text);
    return unit.id;
  }

  private async normalized(tx: Prisma.TransactionClient, input: BoqLineDto, access: Access, before?: Line) {
    const description = input.description.trim();
    if (!description || description.length > 10000 || (input.note?.length ?? 0) > 2000 || (input.section?.length ?? 0) > 120 || (input.modelPartNo?.length ?? 0) > 120) throw new BadRequestException("Enter a valid description and field lengths.");
    const unitId = await this.unit(tx, input.unit);
    const quantity = decimalText(input.quantity, "Quantity", false);
    const note = input.note ?? null;
    const priceSubmitted = input.buyingPrice !== undefined || input.buyingCurrencyCode !== undefined || input.refreshPrice === true;
    if (priceSubmitted && !access.commercial) throw new ForbiddenException("Buying-price changes require the commercial costing context.");
    let buyingPrice = before?.buyingPrice?.toString() ?? null;
    let buyingCurrencyCode = before?.buyingCurrencyCode ?? null;
    if (input.buyingPrice !== undefined) buyingPrice = input.buyingPrice === null || input.buyingPrice.trim() === "" ? null : decimalText(input.buyingPrice, "Buying price", true);
    if (input.buyingCurrencyCode !== undefined) buyingCurrencyCode = input.buyingCurrencyCode?.trim().toUpperCase() || null;
    if (buyingPrice !== null && !buyingCurrencyCode) throw new BadRequestException("Select a buying currency.");
    if (buyingCurrencyCode && !(await tx.currency.findFirst({ where: { code: buyingCurrencyCode, isActive: true, archivedAt: null } }))) throw new BadRequestException("Unknown buying currency.");
    const changedPrice = buyingPrice !== (before?.buyingPrice?.toString() ?? null) || buyingCurrencyCode !== (before?.buyingCurrencyCode ?? null);
    return { data: { description, section: input.section?.trim() || null, modelPartNo: input.modelPartNo?.trim() || null, quantity, unitId, note,
      noteFlag: noteFlag(note), buyingPrice, buyingCurrencyCode, priceStatus: buyingPrice !== null ? "PRICED" as const : before?.priceStatus === "RFQ_SENT" ? "RFQ_SENT" as const : "PENDING" as const },
      refresh: changedPrice || input.refreshPrice === true };
  }

  private async nextPosition(tx: Prisma.TransactionClient, id: string) {
    const maximum = (await tx.boqLine.aggregate({ where: { leadId: id }, _max: { position: true } }))._max.position ?? 0;
    return maximum + 1;
  }

  async addCatalogProduct(id: string, input: CatalogToBoqDto, actorId?: string) {
    return this.mutate(id, input.version, actorId, "catalog", async (tx, access, dates) => {
      if (input.includePrice && !access.commercial) throw new ForbiddenException("Price copying requires the commercial costing context.");
      const product = await tx.product.findFirst({ where: { id: input.productId, isActive: true, archivedAt: null }, include: { unit: true, defaultSupplier: true } });
      if (!product || !product.unit.isActive || product.unit.archivedAt) throw new BadRequestException("Product or unit unavailable.");
      const priced = input.includePrice && product.listBuyingPrice !== null && product.currencyCode !== null;
      const supplierId = product.defaultSupplier?.status === "active" && !product.defaultSupplier.archivedAt ? product.defaultSupplierId : null;
      const line = await tx.boqLine.create({ data: { leadId: id, position: await this.nextPosition(tx, id), catalogProductId: product.id, supplierId, description: product.description, modelPartNo: product.partNo, quantity: "1", unitId: product.unitId, note: "", buyingPrice: priced ? product.listBuyingPrice : null, buyingCurrencyCode: priced ? product.currencyCode : null, priceStatus: priced ? "PRICED" : "PENDING", createdById: access.actor, updatedById: access.actor } });
      // Catalog price age is unknown until an authoritative supplier quote is recorded.
      dates[line.id] = null;
    });
  }

  async create(id: string, input: CreateBoqLineDto, actorId?: string) {
    return this.mutate(id, input.version, actorId, "create", async (tx, access, dates) => {
      const { data } = await this.normalized(tx, input, access);
      const line = await tx.boqLine.create({ data: { ...data, leadId: id, position: await this.nextPosition(tx, id), createdById: access.actor, updatedById: access.actor } });
      dates[line.id] = data.buyingPrice === null ? null : new Date().toISOString();
    });
  }

  async update(id: string, lineId: string, input: UpdateBoqLineDto, actorId?: string) {
    return this.mutate(id, input.version, actorId, "update", async (tx, access, dates) => {
      const line = await tx.boqLine.findFirst({ where: { id: lineId, leadId: id, archivedAt: null }, include: lineInclude });
      if (!line) throw new NotFoundException("BOQ line not found.");
      // Engineers may change notes, not material identity, quantity, units or price.
      if(currentHostedActor()?.role==="engineer"){
        if(input.buyingPrice!==undefined||input.buyingCurrencyCode!==undefined||input.refreshPrice===true||
           input.description.trim()!==line.description||(input.section?.trim()||null)!==line.section||
           (input.modelPartNo?.trim()||null)!==line.modelPartNo||
           !line.quantity.eq(decimalText(input.quantity,"Quantity",false))||await this.unit(tx,input.unit)!==line.unitId){
          throw new ForbiddenException("Engineers may edit BOQ notes only.");
        }
        const updated=await tx.boqLine.updateMany({where:{id:lineId,leadId:id,version:input.lineVersion,archivedAt:null},data:{note:input.note??null,noteFlag:noteFlag(input.note??null),updatedById:access.actor,version:{increment:1}}});
        if(!updated.count)throw new ConflictException("The BOQ line changed.");
        return;
      }
      const { data, refresh } = await this.normalized(tx, input, access, line);
      const updated = await tx.boqLine.updateMany({ where: { id: lineId, leadId: id, version: input.lineVersion, archivedAt: null }, data: { ...data, updatedById: access.actor, version: { increment: 1 } } });
      if (updated.count !== 1) throw new ConflictException("The BOQ line changed.");
      if (data.buyingPrice === null) dates[lineId] = null;
      else if (refresh) dates[lineId] = new Date().toISOString();
    });
  }

  async archive(id: string, lineId: string, input: ArchiveBoqLineDto, actorId?: string) {
    return this.mutate(id, input.version, actorId, "archive", async (tx, access) => {
      const result = await tx.boqLine.updateMany({ where: { id: lineId, leadId: id, version: input.lineVersion, archivedAt: null },
        data: { archivedAt: new Date(), updatedById: access.actor, version: { increment: 1 } } });
      if (result.count !== 1) throw new ConflictException("The BOQ line is missing or changed.");
    });
  }

  async reorder(id: string, input: ReorderBoqDto, actorId?: string) {
    return this.mutate(id, input.version, actorId, "reorder", async (tx, access) => {
      const lines = await this.lines(tx, id);
      const map = new Map(lines.map((line) => [line.id, line]));
      if (input.lineIds.length !== lines.length || new Set(input.lineIds).size !== lines.length || input.lineIds.some((lineId) => !map.has(lineId))) throw new BadRequestException("Supply every active BOQ line exactly once.");
      // Use unused temporary positions before assigning the existing active position slots.
      const start = await this.nextPosition(tx, id);
      for (const [index, lineId] of input.lineIds.entries()) {
        await tx.boqLine.update({ where: { id: lineId }, data: { position: start + index } });
      }
      for (const [index, lineId] of input.lineIds.entries()) {
        const slot = lines[index];
        if (!slot) throw new Error("Invalid reorder slot.");
        await tx.boqLine.update({ where: { id: lineId }, data: { position: slot.position, version: { increment: 1 }, updatedById: access.actor } });
      }
    });
  }

  async currency(id: string, input: CurrencyDto, actorId?: string) {
    return this.mutate(id, input.version, actorId, "currency", async (tx, access) => {
      const code = input.currencyCode.trim().toUpperCase();
      await this.context(tx, code);
      await tx.lead.update({ where: { id }, data: { quoteCurrencyCode: code, updatedById: access.actor } });
    });
  }

  private async importRows(tx: Prisma.TransactionClient, input: BoqImportDto, access: Access) {
    const rows = mapClipboard(input.text, input.mapping, input.hasHeader);
    const results = [];
    for (const [index, row] of rows.entries()) {
      try {
        const data = await this.normalized(tx, { description: row.description ?? "", quantity: row.quantity ?? "", unit: row.unit ?? "",
          ...(row.section !== undefined ? { section: row.section } : {}), ...(row.modelPartNo !== undefined ? { modelPartNo: row.modelPartNo } : {}),
          ...(row.note !== undefined ? { note: row.note } : {}), ...(row.buyingPrice !== undefined ? { buyingPrice: row.buyingPrice } : {}),
          ...(row.buyingCurrencyCode !== undefined ? { buyingCurrencyCode: row.buyingCurrencyCode } : {}) }, access);
        results.push(data.data);
      } catch (error) {
        if (error instanceof ForbiddenException) throw error;
        if (!(error instanceof BadRequestException)) throw error;
        throw new BadRequestException("Data row " + (index + 1) + ": " + error.message);
      }
    }
    return results;
  }

  async preview(id: string, input: BoqImportDto, actorId?: string) {
    return this.database.prisma.$transaction(async (tx) => {
      await this.lead(tx, id);
      const access = await this.access(tx, actorId);
      const rows = await this.importRows(tx, input, access);
      const units = await tx.unit.findMany({ where: { id: { in: [...new Set(rows.map((row) => row.unitId))] } }, select: { id: true, code: true } });
      const codes = new Map(units.map((unit) => [unit.id, unit.code]));
      return { count: rows.length, rows: rows.map((row) => ({ description: row.description, quantity: row.quantity, unit: codes.get(row.unitId), note: row.note, noteFlag: row.noteFlag, section: row.section, modelPartNo: row.modelPartNo, ...(access.commercial ? { buyingPrice: row.buyingPrice, buyingCurrencyCode: row.buyingCurrencyCode } : {}) })) };
    });
  }

  async import(id: string, input: CommitBoqImportDto, actorId?: string) {
    return this.mutate(id, input.version, actorId, "import", async (tx, access, dates) => {
      const rows = await this.importRows(tx, input, access);
      const start = await this.nextPosition(tx, id);
      for (const [index, data] of rows.entries()) {
        const line = await tx.boqLine.create({ data: { ...data, leadId: id, position: start + index, createdById: access.actor, updatedById: access.actor } });
        dates[line.id] = data.buyingPrice === null ? null : new Date().toISOString();
      }
    });
  }

  async clone(id: string, input: CloneBoqDto, actorId?: string) {
    return this.mutate(id, input.version, actorId, "clone", async (tx, access, dates) => {
      if (id === input.sourceLeadId) throw new BadRequestException("Choose a different source lead.");
      if (input.includePrices && !access.commercial) throw new ForbiddenException("Price cloning requires the commercial costing context.");
      const sourceLead = await this.lead(tx, input.sourceLeadId);
      const source = await this.lines(tx, input.sourceLeadId);
      if (!source.length) throw new BadRequestException("The source BOQ has no active lines.");
      const sourceDates = await this.latestDates(tx, input.sourceLeadId);
      if ((await this.lead(tx, input.sourceLeadId)).version !== sourceLead.version) throw new ConflictException("Source BOQ changed. Reload and clone again.");
      const start = await this.nextPosition(tx, id);
      for (const [index, line] of source.entries()) {
        const copied = await tx.boqLine.create({ data: { leadId: id, position: start + index, description: line.description, section: line.section, modelPartNo: line.modelPartNo,
          quantity: line.quantity, unitId: line.unitId, note: line.note, noteFlag: line.noteFlag, catalogProductId: line.catalogProductId, supplierId: line.supplierId,
          buyingPrice: input.includePrices ? line.buyingPrice : null, buyingCurrencyCode: input.includePrices ? line.buyingCurrencyCode : null,
          priceStatus: input.includePrices && line.buyingPrice !== null ? "PRICED" : "PENDING", createdById: access.actor, updatedById: access.actor } });
        dates[copied.id] = input.includePrices ? sourceDates[line.id] ?? null : null;
      }
    });
  }

  async history(id: string, actorId?: string) {
    const tx = this.database.prisma;
    await this.lead(tx, id);
    const access = await this.access(tx, actorId);
    const logs = await tx.auditLog.findMany({ where: { entityType: "boq_revision", entityId: id, action: "boq.revision", archivedAt: null }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { id: true, createdAt: true, diff: true, actor: { select: { name: true } } } });
    return logs.map((log) => ({ id: log.id, createdAt: log.createdAt, actor: log.actor?.name ?? null, snapshot: project(log.diff as unknown as Snapshot, access.commercial) }));
  }

  async fx(id: string, input: FxEntryDto, actorId?: string) {
    return this.database.prisma.$transaction(async (tx) => {
      await this.lead(tx, id);
      const access = await this.access(tx, actorId);
      if (!access.admin) throw new ForbiddenException("FX configuration requires the synthetic Admin context.");
      const fromCurrencyCode = input.fromCurrencyCode.toUpperCase(), toCurrencyCode = input.toCurrencyCode.toUpperCase();
      if (fromCurrencyCode === toCurrencyCode || await tx.currency.count({ where: { code: { in: [fromCurrencyCode, toCurrencyCode] }, isActive: true, archivedAt: null } }) !== 2) throw new BadRequestException("Select two different active currencies.");
      const rate = decimalText(input.rate, "FX rate", false, 10, 10);
      const effectiveDate = new Date(input.effectiveDate.slice(0, 10) + "T00:00:00Z");
      if (!input.source.trim()) throw new BadRequestException("Enter the FX rate source.");
      const key = { fromCurrencyCode, toCurrencyCode, effectiveDate };
      const created = await tx.fxRate.createMany({ data: [{ ...key, rate, source: input.source.trim(), enteredById: access.actor, createdById: access.actor, updatedById: access.actor }], skipDuplicates: true });
      if (created.count !== 1) throw new ConflictException("A rate already exists for this pair and date.");
      const row = await tx.fxRate.findUniqueOrThrow({ where: { fromCurrencyCode_toCurrencyCode_effectiveDate: key } });
      await writeAudit(tx, { actorId: access.actor, action: "boq.fx.created", entityType: "fx_rate", entityId: row.id, diff: asJson(row) });
      return (await this.workspace(tx, id, access)).response;
    });
  }

  async configuration(id: string, input: BoqSettingDto, actorId?: string) {
    return this.database.prisma.$transaction(async (tx) => {
      await this.lead(tx, id);
      const access = await this.access(tx, actorId);
      if (!access.admin) throw new ForbiddenException("Global pricing configuration requires the synthetic Admin context.");
      const value = input.key === "markup_pct" ? Number(decimalText(input.value, "Markup", true, 3, 4)) : Number(decimalText(input.value, "Price age", false, 4, 1));
      if (input.key === "boq_stale_price_days" && (!Number.isInteger(value) || value > 3650)) throw new BadRequestException("Price age must be 1 to 3650 days.");
      const effectiveFrom = new Date(input.effectiveDate);
      const key = { key: input.key, effectiveFrom };
      const created = await tx.setting.createMany({ data: [{ ...key, value, createdById: access.actor, updatedById: access.actor }], skipDuplicates: true });
      if (created.count !== 1) throw new ConflictException("A setting already exists at that effective time.");
      const row = await tx.setting.findUniqueOrThrow({ where: { key_effectiveFrom: key } });
      await writeAudit(tx, { actorId: access.actor, action: "boq.configuration.created", entityType: "setting", entityId: row.id, diff: asJson(row) });
      return (await this.workspace(tx, id, access)).response;
    });
  }
}
