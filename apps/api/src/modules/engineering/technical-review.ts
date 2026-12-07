import type { Prisma } from "@plpde/database";

export const technicalReviewKind = "Technical review";

export function technicalReviewKey(leadId: string) {
  return "engineering_review_required:" + leadId;
}

export function reviewSatisfied(review: { status: string; reviewedById: string | null; reviewedAt: Date | null } | null): boolean {
  return Boolean(review?.status === "APPROVED" && review.reviewedById && review.reviewedAt);
}

// FR-E6 is opt-in; the certified default costing gate is unchanged.
export async function readTechnicalReview(tx: Prisma.TransactionClient, leadId: string) {
  const [setting, review] = await Promise.all([
    tx.setting.findFirst({ where: { key: technicalReviewKey(leadId), archivedAt: null, effectiveFrom: { lte: new Date() } }, orderBy: { effectiveFrom: "desc" } }),
    tx.designDeliverable.findFirst({ where: { leadId, kind: technicalReviewKind, archivedAt: null }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { id: true, status: true, revision: true, reviewedById: true, reviewedAt: true } })
  ]);
  return { required: setting?.value === true, signedOff: reviewSatisfied(review), review };
}
