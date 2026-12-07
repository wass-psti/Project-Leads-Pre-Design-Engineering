import { Decimal } from "decimal.js";
import { roundMoney } from "./pricing.js";

export function quoteTotals(lineTotals: string[], taxRatePct: string, minorUnit: number) {
  const rate = new Decimal(taxRatePct);
  if (!rate.isFinite() || rate.lt(0) || rate.gt(100)) throw new Error("Invalid tax rate.");
  const subtotal = lineTotals.reduce((sum, value) => {
    const amount = new Decimal(value);
    if (!amount.isFinite() || amount.lt(0)) throw new Error("Invalid selling line total.");
    return sum.plus(amount);
  }, new Decimal(0));
  const tax = roundMoney(subtotal.mul(rate).div(100), minorUnit);
  return { subtotal: subtotal.toFixed(minorUnit), taxTotal: tax.toFixed(minorUnit), grandTotal: subtotal.plus(tax).toFixed(minorUnit) };
}
