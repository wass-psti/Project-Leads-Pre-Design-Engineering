import { Decimal } from "decimal.js";
import { convertCurrency, roundMoney } from "./pricing.js";
import type { FxRate } from "./pricing.js";

interface PurchaseOrderVarianceInput {
  amount: string;
  currencyCode: string;
  quoteGrandTotal: string;
  quoteCurrencyCode: string;
  fxSnapshot: unknown;
  note?: string | null;
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Invalid issued quotation FX snapshot.");
  }
  return value as Record<string, unknown>;
}

function currency(value: unknown): string {
  if (typeof value !== "string" || !/^[A-Z]{3}$/.test(value)) {
    throw new Error("Invalid currency code.");
  }
  return value;
}

function snapshotDate(value: unknown): Date {
  if (typeof value !== "string") throw new Error("Invalid FX snapshot date.");
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) throw new Error("Invalid FX snapshot date.");
  return date;
}

function amount(value: string): Decimal {
  if (!/^[0-9]{1,14}(?:\.[0-9]{1,4})?$/.test(value)) {
    throw new Error("Amount must be a nonnegative decimal with at most four decimal places.");
  }
  return new Decimal(value);
}

function storedMoney(value: Decimal): Decimal {
  const rounded = roundMoney(value, 4);
  if (rounded.abs().gte("100000000000000")) {
    throw new Error("Amount exceeds purchase order monetary storage precision.");
  }
  return rounded;
}

export function readIssuedFxSnapshot(fxSnapshot: unknown, to: string) {
  const snapshot = record(fxSnapshot);
  if (currency(snapshot.quoteCurrencyCode) !== to) {
    throw new Error("FX snapshot does not match the accepted quotation currency.");
  }
  const base = currency(snapshot.baseCurrencyCode);
  const date = snapshotDate(snapshot.calculationDate);
  if (!Array.isArray(snapshot.rates)) throw new Error("Invalid FX snapshot rates.");
  const rates: FxRate[] = snapshot.rates.map((value: unknown) => {
    const rate = record(value);
    if (typeof rate.rate !== "string") throw new Error("Invalid FX snapshot rate.");
    const decimal = new Decimal(rate.rate);
    if (!decimal.isFinite() || decimal.lte(0)) throw new Error("Invalid FX snapshot rate.");
    return {
      fromCurrencyCode: currency(rate.fromCurrencyCode),
      toCurrencyCode: currency(rate.toCurrencyCode),
      rate: rate.rate,
      effectiveDate: snapshotDate(rate.effectiveDate)
    };
  });
  return {rates, calculationDate:date, baseCurrencyCode:base};
}

// FR-N2, R3: only the accepted quote's stored FX data is used.
export function purchaseOrderVariance(input: PurchaseOrderVarianceInput) {
  const po = amount(input.amount);
  const quote = amount(input.quoteGrandTotal);
  const from = currency(input.currencyCode);
  const to = currency(input.quoteCurrencyCode);
  const {rates, calculationDate:date, baseCurrencyCode:base} = readIssuedFxSnapshot(input.fxSnapshot,to);
  const converted = storedMoney(convertCurrency(po.toString(), from, to, rates, date, base));
  const variance = storedMoney(converted.minus(quote));
  const noteRequired = !variance.isZero();
  const note = input.note?.trim() || null;
  return {
    amount: po.toFixed(4),
    currencyCode: from,
    convertedAmount: converted.toFixed(4),
    quoteGrandTotal: quote.toFixed(4),
    quoteCurrencyCode: to,
    variance: variance.toFixed(4),
    noteRequired,
    note,
    ready: !noteRequired || note !== null
  };
}
