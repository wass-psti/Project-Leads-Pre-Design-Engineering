import { describe, expect, it } from "vitest";
import { purchaseOrderVariance } from "./handover-pricing.js";
import { MissingFxRateError } from "./pricing.js";

const rate = (fromCurrencyCode: string, toCurrencyCode: string, rate: string, effectiveDate = "2026-12-01T00:00:00.000Z") =>
  ({ fromCurrencyCode, toCurrencyCode, rate, effectiveDate });

const snapshot = {
  quoteCurrencyCode: "PHP",
  baseCurrencyCode: "PHP",
  calculationDate: "2026-12-07T00:00:00.000Z",
  rates: [rate("USD", "PHP", "58"), rate("USD", "PHP", "60", "2026-12-08T00:00:00.000Z")]
};

const input = {
  amount: "580", currencyCode: "PHP", quoteGrandTotal: "580.00",
  quoteCurrencyCode: "PHP", fxSnapshot: snapshot
};

describe("FR-N2: purchase order variance using issued quote FX", () => {
  it("recognizes exact same-currency reconciliation without a note", () => {
    expect(purchaseOrderVariance(input)).toMatchObject({ variance: "0.0000", noteRequired: false, ready: true });
  });
  it("reports positive and negative variance and requires a nonblank note", () => {
    expect(purchaseOrderVariance({ ...input, amount: "581", note: " " })).toMatchObject({ variance: "1.0000", ready: false });
    expect(purchaseOrderVariance({ ...input, amount: "579", note: " Approved deduction " })).toMatchObject({ variance: "-1.0000", note: "Approved deduction", ready: true });
  });
  it("uses the quote calculation date rather than newer rates", () => {
    expect(purchaseOrderVariance({ ...input, amount: "10", currencyCode: "USD" })).toMatchObject({ amount: "10.0000", convertedAmount: "580.0000", variance: "0.0000" });
  });
  it("uses the existing inverse conversion rule", () => {
    const fxSnapshot = { ...snapshot, rates: [rate("PHP", "USD", "0.02")] };
    expect(purchaseOrderVariance({ ...input, amount: "10", currencyCode: "USD", fxSnapshot })).toMatchObject({ convertedAmount: "500.0000", variance: "-80.0000" });
  });
  it("triangulates only through the snapshotted base currency", () => {
    const fxSnapshot = { ...snapshot, quoteCurrencyCode: "EUR", rates: [rate("USD", "PHP", "60"), rate("EUR", "PHP", "75")] };
    expect(purchaseOrderVariance({ ...input, amount: "10", currencyCode: "USD", quoteGrandTotal: "8", quoteCurrencyCode: "EUR", fxSnapshot })).toMatchObject({ convertedAmount: "8.0000", variance: "0.0000" });
  });
  it("blocks conversion when the issued snapshot has no effective rate", () => {
    expect(() => purchaseOrderVariance({ ...input, currencyCode: "EUR" })).toThrow(MissingFxRateError);
  });
  it("rejects malformed snapshot currency, date and nonpositive rate", () => {
    for (const fxSnapshot of [
      { ...snapshot, quoteCurrencyCode: "USD" },
      { ...snapshot, calculationDate: "invalid" },
      { ...snapshot, rates: [rate("USD", "PHP", "0")] }
    ]) expect(() => purchaseOrderVariance({ ...input, fxSnapshot })).toThrow();
  });
  it("preserves four-place storage precision and rejects overflow", () => {
    const fxSnapshot = { ...snapshot, rates: [rate("USD", "PHP", "1.23455")] };
    expect(purchaseOrderVariance({ ...input, amount: "1", currencyCode: "USD", quoteGrandTotal: "1.2345", fxSnapshot })).toMatchObject({ convertedAmount: "1.2346", variance: "0.0001", noteRequired: true });
    expect(() => purchaseOrderVariance({ ...input, amount: "99999999999999", currencyCode: "USD" })).toThrow("storage precision");
    expect(() => purchaseOrderVariance({ ...input, amount: "-1" })).toThrow();
  });
});
