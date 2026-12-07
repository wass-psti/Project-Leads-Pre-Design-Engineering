import { describe, expect, it } from "vitest";
import { decimalText, mapClipboard, noteFlag, parseClipboard } from "./boq-helpers.js";

describe("BOQ clipboard and validation", () => {
  it("preserves quoted tabs, multiline text and literal x/y context notes", () => {
    expect(parseClipboard('A\tB\r\n"line 1\nline 2"\t"quoted ""text"""')).toEqual([["A","B"],["line 1\nline 2",'quoted "text"']]);
    expect(mapClipboard("Desc\tQty\tUnit\tNote\nPart\t1\tpc\t x ", { description:0,quantity:1,unit:2,note:3 }, true)[0]?.note).toBe(" x ");
    expect(noteFlag(" x ")).toBe("LOW_INFORMATION");
    expect(noteFlag("y")).toBe("LOW_INFORMATION");
    expect(noteFlag("z")).toBe("LOW_INFORMATION");
    expect(noteFlag("xy context")).toBe("NORMAL");
  });
  it("rejects malformed clipboard and duplicate/unknown mappings", () => {
    expect(() => parseClipboard('"unterminated')).toThrow();
    expect(() => mapClipboard("A\t1\tpc", { description:0,quantity:1,unit:1 }, false)).toThrow();
    expect(() => mapClipboard("A\t1\tpc", { description:0,quantity:1,unit:2,markup:3 }, false)).toThrow();
  });
  it("normalizes valid decimals without silently rounding or allowing exponent notation", () => {
    expect(decimalText("000100.0000","Price",true)).toBe("100");
    expect(decimalText("0.0000","Price",true)).toBe("0");
    expect(() => decimalText("0","Quantity",false)).toThrow();
    expect(() => decimalText("1.12345","Quantity",false)).toThrow();
    expect(() => decimalText("1e3","Quantity",false)).toThrow();
  });
});
