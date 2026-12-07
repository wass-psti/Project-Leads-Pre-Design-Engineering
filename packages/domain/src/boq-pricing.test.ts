import { describe, expect, it } from "vitest";
import { priceBoqLine, summarizeBoq } from "./boq-pricing.js";
import type { BoqPricingContext } from "./boq-pricing.js";

const context: BoqPricingContext = {
  rates: [{ fromCurrencyCode:"USD",toCurrencyCode:"PHP",rate:"56",effectiveDate:new Date("2026-12-01") }],
  calculationDate:new Date("2026-12-07"),baseCurrencyCode:"PHP",quoteCurrencyCode:"PHP",globalMarkupPct:"35",currencyMinorUnit:2
};
describe("BOQ deterministic aggregate pricing", () => {
  it("preserves zero prices and distinguishes missing price and FX", () => {
    expect(priceBoqLine({quantity:"1",buyingPrice:"0",buyingCurrencyCode:"PHP"},context).calculation?.lineTotal).toBe("0.00");
    expect(priceBoqLine({quantity:"1",buyingPrice:null,buyingCurrencyCode:"PHP"},context).state).toBe("PENDING_PRICE");
    expect(priceBoqLine({quantity:"1",buyingPrice:"1",buyingCurrencyCode:"EUR"},context).state).toBe("MISSING_FX");
  });
  it("sums rounded line totals and calculates margin instead of assuming a constant", () => {
    const a=priceBoqLine({quantity:"2",buyingPrice:"100",buyingCurrencyCode:"PHP"},context);
    const b=priceBoqLine({quantity:"1",buyingPrice:"10",buyingCurrencyCode:"USD"},context);
    expect(summarizeBoq([a,b],2)).toEqual({sellingTotal:"1026.00",costTotal:"760.00",marginTotal:"266.00",marginPct:"25.93",pending:0,missingFx:0,priced:2,ready:true});
    expect(summarizeBoq([],2).ready).toBe(false);
  });
});
