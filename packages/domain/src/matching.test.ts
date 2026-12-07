import { describe, expect, it } from "vitest";
import { normalizeName, similarityRatio } from "./matching.js";

describe("name matching", () => {
  it("normalizes case, punctuation, whitespace and accents", () => {
    expect(normalizeName("  Tánduay  Distillers, Inc. ")).toBe("tanduay distillers inc");
  });

  it("detects the approved 90 percent near-match example", () => {
    expect(similarityRatio("Tanduay Distillers", "Tanduay Distiller")).toBeGreaterThanOrEqual(0.9);
  });

  it("does not match unrelated names", () => {
    expect(similarityRatio("Tanduay Distillers", "Harbor Cement")).toBeLessThan(0.9);
  });

  it("handles empty and exact values", () => {
    expect(similarityRatio("", "Client")).toBe(0);
    expect(similarityRatio("Northgate Feedmill", "Northgate Feedmill")).toBe(1);
  });
});
