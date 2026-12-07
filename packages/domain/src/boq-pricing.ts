import { Decimal } from "decimal.js";
import { calculateSellingLine, MissingFxRateError, roundMoney } from "./pricing.js";
import type { FxRate, PricingResult } from "./pricing.js";

export type BoqPricingContext = {
  rates: FxRate[]; calculationDate: Date; baseCurrencyCode: string;
  quoteCurrencyCode: string; globalMarkupPct: string; currencyMinorUnit: number;
};
export type BoqPriceInput = { quantity: string; buyingPrice: string | null; buyingCurrencyCode: string | null };
export type BoqPrice = { state: "PRICED" | "PENDING_PRICE" | "MISSING_FX"; calculation: PricingResult | null };

export function priceBoqLine(line: BoqPriceInput, context: BoqPricingContext): BoqPrice {
  if (line.buyingPrice === null || line.buyingCurrencyCode === null) return { state: "PENDING_PRICE", calculation: null };
  try {
    return { state: "PRICED", calculation: calculateSellingLine({ ...context, buyingUnitPrice: line.buyingPrice, buyingCurrencyCode: line.buyingCurrencyCode, quantity: line.quantity }) };
  } catch (error) {
    if (error instanceof MissingFxRateError) return { state: "MISSING_FX", calculation: null };
    throw error;
  }
}

export function summarizeBoq(prices: BoqPrice[], minorUnit: number) {
  let cost = new Decimal(0);
  let selling = new Decimal(0);
  let pending = 0;
  let missingFx = 0;
  for (const price of prices) {
    if (price.state === "PENDING_PRICE") pending++;
    if (price.state === "MISSING_FX") missingFx++;
    if (price.calculation) {
      cost = cost.plus(price.calculation.costTotal);
      selling = selling.plus(price.calculation.lineTotal);
    }
  }
  const margin = selling.minus(cost);
  return {
    sellingTotal: selling.toFixed(minorUnit), costTotal: roundMoney(cost, minorUnit).toFixed(minorUnit),
    marginTotal: roundMoney(margin, minorUnit).toFixed(minorUnit),
    marginPct: selling.isZero() ? "0.00" : margin.div(selling).mul(100).toFixed(2),
    pending, missingFx, priced: prices.length - pending - missingFx,
    ready: prices.length > 0 && pending === 0 && missingFx === 0
  };
}
