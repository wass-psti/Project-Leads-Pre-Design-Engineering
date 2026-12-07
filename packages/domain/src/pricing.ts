import Decimal from "decimal.js";

export interface FxRate {
  fromCurrencyCode: string;
  toCurrencyCode: string;
  rate: string;
  effectiveDate: Date;
}

export interface PricingInput {
  buyingUnitPrice: string;
  buyingCurrencyCode: string;
  quoteCurrencyCode: string;
  quantity: string;
  rates: FxRate[];
  calculationDate: Date;
  baseCurrencyCode: string;
  // R2: supplied from the global Setting; never a per-lead or per-line override.
  globalMarkupPct: string; // R2: value read from the single global Setting, never a lead or line override.
  currencyMinorUnit: number;
}

export interface PricingResult {
  convertedBuyingUnitPrice: string;
  sellingUnitPrice: string;
  lineTotal: string;
  costTotal: string;
  marginTotal: string;
  marginPct: string;
}

export class MissingFxRateError extends Error {
  constructor(fromCurrencyCode: string, toCurrencyCode: string) {
    super(`No effective FX rate is available for ${fromCurrencyCode} to ${toCurrencyCode}.`);
    this.name = "MissingFxRateError";
  }
}

function latestRate(
  rates: FxRate[],
  fromCurrencyCode: string,
  toCurrencyCode: string,
  calculationDate: Date
): Decimal | undefined {
  const eligible = rates
    .filter((rate) =>
      rate.fromCurrencyCode === fromCurrencyCode &&
      rate.toCurrencyCode === toCurrencyCode &&
      rate.effectiveDate.getTime() <= calculationDate.getTime()
    )
    .sort((left, right) => right.effectiveDate.getTime() - left.effectiveDate.getTime());

  const selected = eligible[0];
  if (!selected) return undefined;

  const rate = new Decimal(selected.rate);
  if (!rate.isFinite() || rate.lte(0)) {
    throw new Error(`FX rate for ${fromCurrencyCode}/${toCurrencyCode} must be greater than zero.`);
  }

  return rate;
}

function pairRate(
  rates: FxRate[],
  fromCurrencyCode: string,
  toCurrencyCode: string,
  calculationDate: Date
): Decimal | undefined {
  const direct = latestRate(rates, fromCurrencyCode, toCurrencyCode, calculationDate);
  if (direct) return direct;

  const inverse = latestRate(rates, toCurrencyCode, fromCurrencyCode, calculationDate);
  return inverse ? new Decimal(1).div(inverse) : undefined;
}

export function convertCurrency(
  amount: string,
  fromCurrencyCode: string,
  toCurrencyCode: string,
  rates: FxRate[],
  calculationDate: Date,
  baseCurrencyCode: string
): Decimal {
  const value = new Decimal(amount);
  if (!value.isFinite()) throw new Error("Amount must be a finite decimal.");
  if (fromCurrencyCode === toCurrencyCode) return value;

  const directRate = pairRate(rates, fromCurrencyCode, toCurrencyCode, calculationDate);
  if (directRate) return value.mul(directRate);

  if (baseCurrencyCode !== fromCurrencyCode && baseCurrencyCode !== toCurrencyCode) {
    const sourceToBase = pairRate(rates, fromCurrencyCode, baseCurrencyCode, calculationDate);
    const baseToTarget = pairRate(rates, baseCurrencyCode, toCurrencyCode, calculationDate);

    if (sourceToBase && baseToTarget) {
      return value.mul(sourceToBase).mul(baseToTarget);
    }
  }

  throw new MissingFxRateError(fromCurrencyCode, toCurrencyCode);
}

export function roundMoney(amount: Decimal, minorUnit: number): Decimal {
  if (!Number.isInteger(minorUnit) || minorUnit < 0 || minorUnit > 4) {
    throw new Error("Currency minor unit must be an integer between zero and four.");
  }

  return amount.toDecimalPlaces(minorUnit, Decimal.ROUND_HALF_UP);
}

export function calculateSellingLine(input: PricingInput): PricingResult {
  const globalMarkupPct = new Decimal(input.globalMarkupPct);
  const quantity = new Decimal(input.quantity);
  const buyingUnitPrice = new Decimal(input.buyingUnitPrice);

  if (!globalMarkupPct.isFinite() || globalMarkupPct.lt(0)) {
    throw new Error("Global markup must be a finite, non-negative percentage.");
  }
  if (!quantity.isFinite() || quantity.lte(0)) {
    throw new Error("Quantity must be greater than zero.");
  }
  if (!buyingUnitPrice.isFinite() || buyingUnitPrice.lt(0)) {
    throw new Error("Buying price must be a finite, non-negative amount.");
  }

  const convertedBuyingUnitPrice = convertCurrency(
    buyingUnitPrice.toString(),
    input.buyingCurrencyCode,
    input.quoteCurrencyCode,
    input.rates,
    input.calculationDate,
    input.baseCurrencyCode
  );

  const sellingUnitPrice = convertedBuyingUnitPrice.mul(
    new Decimal(1).plus(globalMarkupPct.div(100))
  );

  const costTotal = convertCurrency(
    buyingUnitPrice.mul(quantity).toString(),
    input.buyingCurrencyCode,
    input.quoteCurrencyCode,
    input.rates,
    input.calculationDate,
    input.baseCurrencyCode
  );

  const lineTotal = roundMoney(
    sellingUnitPrice.mul(quantity),
    input.currencyMinorUnit
  );
  const marginTotal = lineTotal.minus(costTotal);
  const marginPct = lineTotal.isZero()
    ? new Decimal(0)
    : marginTotal.div(lineTotal).mul(100);

  return {
    convertedBuyingUnitPrice: convertedBuyingUnitPrice.toString(),
    sellingUnitPrice: sellingUnitPrice.toString(),
    lineTotal: lineTotal.toFixed(input.currencyMinorUnit),
    costTotal: costTotal.toString(),
    marginTotal: marginTotal.toString(),
    marginPct: marginPct.toString()
  };
}
