import { Decimal } from "decimal.js";
import { convertCurrency, roundMoney } from "./pricing.js";
import { readIssuedFxSnapshot } from "./handover-pricing.js";

export interface ProcurementBoqLine {
  id: string;
  version: number;
  position: number;
  description: string;
  partNo: string | null;
  quantity: string;
  unit: string;
  note: string | null;
  supplier: { id: string; name: string; active: boolean } | null;
  buyingPrice: string | null;
  buyingCurrencyCode: string | null;
  priced: boolean;
}
export interface ProcurementQuote {
  id: string;
  reference: string;
  currencyCode: string;
  costTotal: string | null;
  fxSnapshot: unknown;
  customerSnapshot: unknown;
  lines: {
    boqLineId: string | null; description: string; quantity: string;
    unit: string; note: string | null; unitCost: string | null;
  }[];
}
export interface ProcurementRow {
  sourceId: string;
  sourceVersion: number;
  description: string;
  partNo: string | null;
  quantity: string;
  unit: string;
  note: string | null;
  supplierId: string | null;
  supplier: string | null;
  budgetUnitCost: string;
  budgetCost: string;
}
export interface ProcurementModel {
  quoteId: string;
  reference: string;
  currencyCode: string;
  budgetTotal: string;
  rows: ProcurementRow[];
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Issued quotation content is incomplete.");
  return value as Record<string, unknown>;
}
function nonnegative(value: string | null): Decimal {
  if (value === null || !/^[0-9]+(?:\.[0-9]+)?$/.test(value)) throw new Error("Approved procurement cost is unavailable.");
  return new Decimal(value);
}
function mismatch(): never {
  throw new Error("Current BOQ differs from the accepted quotation. Reconcile the approved scope and pricing before procurement generation.");
}

// The accepted quote fixes content and historical FX. Supplier identity is a current
// operational reconciliation, not an invented historical quotation field.
export function reconcileProcurement(quote: ProcurementQuote, boq: ProcurementBoqLine[]): ProcurementModel {
  const snapshot = record(quote.customerSnapshot);
  if (snapshot.schemaVersion !== 1 || snapshot.currencyCode !== quote.currencyCode || !Array.isArray(snapshot.lines) ||
      typeof snapshot.minorUnit !== "number" || !Number.isInteger(snapshot.minorUnit) || snapshot.minorUnit < 0 || snapshot.minorUnit > 4) {
    throw new Error("Issued quotation content is incomplete.");
  }
  const issued = readIssuedFxSnapshot(quote.fxSnapshot, quote.currencyCode);
  const minorUnit = snapshot.minorUnit;
  if (!boq.length || boq.length !== quote.lines.length || boq.length !== snapshot.lines.length) mismatch();
  const saved = new Map(quote.lines.map(line => [line.boqLineId, line]));
  const customer = new Map(snapshot.lines.map(value => {
    const line = record(value);
    return [line.boqLineId, line] as const;
  }));
  if (saved.size !== boq.length || customer.size !== boq.length || new Set(boq.map(line => line.id)).size !== boq.length) mismatch();
  let total = new Decimal(0);
  const rows = [...boq].sort((a,b) => a.position-b.position).map(line => {
    const original = saved.get(line.id);
    const content = customer.get(line.id);
    const quantity = nonnegative(line.quantity);
    if (!original || !content || quantity.lte(0) || !quantity.eq(nonnegative(original.quantity)) ||
        typeof content.quantity !== "string" || !quantity.eq(nonnegative(content.quantity)) ||
        original.description !== line.description || original.unit !== line.unit || original.note !== line.note ||
        content.description !== line.description || content.unit !== line.unit || content.partNo !== line.partNo ||
        content.position !== line.position) mismatch();
    if (line.supplier && !line.supplier.active) throw new Error("Reconcile an inactive procurement supplier before generation.");
    if (!line.priced || line.buyingCurrencyCode === null) mismatch();
    const price = nonnegative(line.buyingPrice);
    const stored = nonnegative(original.unitCost);
    const converted = convertCurrency(price.toString(), line.buyingCurrencyCode, quote.currencyCode,
      issued.rates, issued.calculationDate, issued.baseCurrencyCode);
    if (!roundMoney(converted, 4).eq(stored)) mismatch();
    const cost = converted.mul(quantity);
    total = total.plus(cost);
    return {
      sourceId:line.id, sourceVersion:line.version, description:line.description, partNo:line.partNo,
      quantity:quantity.toString(), unit:line.unit, note:line.note,
      supplierId:line.supplier?.id??null, supplier:line.supplier?.name??null,
      budgetUnitCost:stored.toFixed(4), budgetCost:roundMoney(cost,minorUnit).toFixed(minorUnit)
    };
  });
  const approvedTotal = nonnegative(quote.costTotal);
  if (!roundMoney(total,minorUnit).eq(approvedTotal)) mismatch();
  return {quoteId:quote.id,reference:quote.reference,currencyCode:quote.currencyCode,budgetTotal:approvedTotal.toFixed(minorUnit),rows};
}

// Explicit projection before serialization or rendering. No raw quotation, FX, or buying data.
export function projectProcurement(model: ProcurementModel, commercial: boolean) {
  return {
    quoteId:model.quoteId, reference:model.reference, currencyCode:model.currencyCode,
    rows:model.rows.map(row=>({
      description:row.description,partNo:row.partNo,quantity:row.quantity,unit:row.unit,note:row.note,supplier:row.supplier,
      ...(commercial?{budgetUnitCost:row.budgetUnitCost,budgetCost:row.budgetCost}:{})
    })),
    ...(commercial?{budgetTotal:model.budgetTotal}:{})
  };
}
