import { describe, expect, it } from "vitest";
import { reviewSatisfied, technicalReviewKey } from "./technical-review.js";

describe("FR-E6 technical review readiness", () => {
  it("does not treat missing, pending or rejected reviews as signed off", () => {
    expect(reviewSatisfied(null)).toBe(false);
    expect(reviewSatisfied({ status: "IN_REVIEW", reviewedById: "engineer", reviewedAt: new Date() })).toBe(false);
    expect(reviewSatisfied({ status: "REJECTED", reviewedById: "engineer", reviewedAt: new Date() })).toBe(false);
  });
  it("requires reviewer attribution and timestamp on approved review", () => {
    expect(reviewSatisfied({ status: "APPROVED", reviewedById: null, reviewedAt: new Date() })).toBe(false);
    expect(reviewSatisfied({ status: "APPROVED", reviewedById: "engineer", reviewedAt: null })).toBe(false);
    expect(reviewSatisfied({ status: "APPROVED", reviewedById: "engineer", reviewedAt: new Date() })).toBe(true);
  });
  it("keeps policy keys scoped to individual leads", () => {
    expect(technicalReviewKey("first")).not.toBe(technicalReviewKey("second"));
  });
});
