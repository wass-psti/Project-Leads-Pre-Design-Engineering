import { Decimal } from "decimal.js";
import { describe, expect, it } from "vitest";
import {
  calculateSellingLine,
  convertCurrency,
  MissingFxRateError,
  roundMoney,
  type FxRate
} from "./pricing.js";

const calculationDate = new Date("2026-12-07T00:00:00.000Z");
const phpBase = "PHP";

describe("deterministic pricing (R2, R3)", () => {
  it("applies the global 35% markup to a PHP buying price", () => {
    const result = calculateSellingLine({
      buyingUnitPrice: "100.00",
      buyingCurrencyCode: "PHP",
      quoteCurrencyCode: "PHP",
      quantity: "1",
      rates: [],
      calculationDate,
      baseCurrencyCode: phpBase,
      globalMarkupPct: "35",
      currencyMinorUnit: 2
    });

    expect(result.sellingUnitPrice).toBe("135");
    expect(result.lineTotal).toBe("135.00");
    expect(new Decimal(result.marginPct).toDecimalPlaces(2).toString()).toBe("25.93");
  });

  it("uses the latest effective direct rate on or before the calculation date", () => {
    const rates: FxRate[] = [
      { fromCurrencyCode: "USD", toCurrencyCode: "PHP", rate: "55", effectiveDate: new Date("2026-12-01T00:00:00.000Z") },
      { fromCurrencyCode: "USD", toCurrencyCode: "PHP", rate: "56", effectiveDate: new Date("2026-12-06T00:00:00.000Z") },
      { fromCurrencyCode: "USD", toCurrencyCode: "PHP", rate: "60", effectiveDate: new Date("2026-12-08T00:00:00.000Z") }
    ];

    expect(convertCurrency("2", "USD", "PHP", rates, calculationDate, phpBase).toString()).toBe("112");
  });

  it("uses the inverse rate when the direct pair is absent", () => {
    const rates: FxRate[] = [
      { fromCurrencyCode: "PHP", toCurrencyCode: "EUR", rate: "0.015", effectiveDate: new Date("2026-12-01T00:00:00.000Z") }
    ];

    const converted = convertCurrency("1", "EUR", "PHP", rates, calculationDate, phpBase);
    expect(converted.toDecimalPlaces(4).toString()).toBe("66.6667");
  });

  it("triangulates through the configured base currency", () => {
    const rates: FxRate[] = [
      { fromCurrencyCode: "USD", toCurrencyCode: "PHP", rate: "56", effectiveDate: new Date("2026-12-01T00:00:00.000Z") },
      { fromCurrencyCode: "PHP", toCurrencyCode: "SGD", rate: "0.024", effectiveDate: new Date("2026-12-01T00:00:00.000Z") }
    ];

    expect(convertCurrency("10", "USD", "SGD", rates, calculationDate, phpBase).toString()).toBe("13.44");
  });

  it("blocks conversion when no effective rate exists", () => {
    expect(() => convertCurrency("10", "USD", "SAR", [], calculationDate, phpBase))
      .toThrow(MissingFxRateError);
  });

  it("rounds line money half up to the currency minor unit", () => {
    expect(roundMoney(new Decimal("1.005"), 2).toFixed(2)).toBe("1.01");
    expect(roundMoney(new Decimal("1.5"), 0).toFixed(0)).toBe("2");
    expect(roundMoney(new Decimal("1.2345"), 3).toFixed(3)).toBe("1.235");
  });

  it("rejects invalid quantities and negative buying prices", () => {
    const baseInput = {
      buyingUnitPrice: "10",
      buyingCurrencyCode: "PHP",
      quoteCurrencyCode: "PHP",
      quantity: "1",
      rates: [],
      calculationDate,
      baseCurrencyCode: phpBase,
      globalMarkupPct: "35",
      currencyMinorUnit: 2
    };

    expect(() => calculateSellingLine({ ...baseInput, quantity: "0" }))
      .toThrow("Quantity must be greater than zero.");
    expect(() => calculateSellingLine({ ...baseInput, buyingUnitPrice: "-1" }))
      .toThrow("Buying price must be a finite, non-negative amount.");
  });
});
