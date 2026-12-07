import { describe, expect, it } from "vitest";
import { quoteTotals } from "./quote-pricing.js";

describe("Quotation tax and totals", () => {
  it("sums rounded selling lines and rounds tax half up", () => {
    expect(quoteTotals(["270.00","0.00","0.05"],"12",2)).toEqual({subtotal:"270.05",taxTotal:"32.41",grandTotal:"302.46"});
    expect(quoteTotals(["0.05"],"10",2).taxTotal).toBe("0.01");
  });
  it("honors explicit zero tax and currency minor units", () => {
    expect(quoteTotals(["0.000","1.005"],"0",3)).toEqual({subtotal:"1.005",taxTotal:"0.000",grandTotal:"1.005"});
    expect(quoteTotals(["5"],"10",0).grandTotal).toBe("6");
  });
  it("rejects invalid tax and invalid selling values", () => {
    expect(()=>quoteTotals(["10"],"-1",2)).toThrow();
    expect(()=>quoteTotals(["10"],"101",2)).toThrow();
    expect(()=>quoteTotals(["NaN"],"12",2)).toThrow();
  });
});
