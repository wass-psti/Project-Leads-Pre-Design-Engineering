import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import type { Prisma } from "@plpde/database";
import { DatabaseService } from "../../database/database.module.js";
import { dateOrNull, resolveActor, writeAudit } from "../lead-management/shared.js";
import { readTechnicalReview, technicalReviewKey, technicalReviewKind } from "./technical-review.js";
import type { TechnicalReviewPolicyDto, ApplyTemplateDto, DeliverableDto, EngineeringBriefDto, RegisterDto, SiteVisitDto, UpdateDeliverableDto, UpdateRegisterDto, UpdateSiteVisitDto } from "./engineering.dto.js";

function requiredText(value: string, label: string) {
  if (!value.trim()) throw new BadRequestException(label + " is required.");
  return value.trim();
}

function ensureUpdated(count: number) {
  if (count !== 1) throw new ConflictException("This record changed. Reload the engineering workspace before saving.");
}

function snapshot(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

function textArray(value: Prisma.JsonValue | null): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function nonempty(value: unknown): boolean {
  if (typeof value === "string") return Boolean(value.trim());
  if (Array.isArray(value)) return value.some(nonempty);
  if (value && typeof value === "object") return Object.values(value).some(nonempty);
  return typeof value === "number";
}

@Injectable()
export class EngineeringService {
  constructor(private readonly database: DatabaseService) {}

  private async requireLead(tx: Prisma.TransactionClient, leadId: string) {
    const lead = await tx.lead.findFirst({
      where: { id: leadId, archivedAt: null },
      select: {
        id: true, version: true, designObjectives: true, scopeIn: true, scopeOut: true, standards: true,
        siteConditions: true, ioCounts: true, protocols: true, powerRatings: true, environment: true,
        disciplineTemplateId: true, disciplineTemplate: true
      }
    });
    if (!lead) throw new NotFoundException("Lead not found.");
    return lead;
  }

  private async requireActiveUser(tx: Prisma.TransactionClient, id?: string | null) {
    if (!id) return null;
    return resolveActor(tx, id);
  }

  async getWorkspace(leadId: string) {
    const tx = this.database.prisma;
    const lead = await this.requireLead(tx, leadId);
    const [templates, register, visits, deliverables, technicalReview] = await Promise.all([
      tx.disciplineTemplate.findMany({ where: { isActive: true, archivedAt: null }, orderBy: { label: "asc" } }),
      tx.engineeringRegisterItem.findMany({ where: { leadId, archivedAt: null }, orderBy: { createdAt: "asc" }, include: { owner: { select: { id: true, name: true } } } }),
      tx.siteVisit.findMany({ where: { leadId, archivedAt: null }, orderBy: { scheduledAt: "desc" } }),
      tx.designDeliverable.findMany({ where: { leadId, archivedAt: null }, orderBy: { createdAt: "asc" }, include: { reviewedBy: { select: { id: true, name: true } } } }),
      readTechnicalReview(tx, leadId)
    ]);
    const requirements = [
      lead.designObjectives, lead.scopeIn, lead.scopeOut, lead.standards, lead.siteConditions,
      lead.ioCounts, lead.protocols, lead.powerRatings, lead.environment
    ];
    return {
      lead, templates, register, visits, deliverables, technicalReview,
      progress: {
        requirementsComplete: requirements.filter(nonempty).length,
        requirementsTotal: requirements.length,
        outstandingItems: register.filter((item) => !["RESOLVED", "CLOSED"].includes(item.status)).length,
        approvedDeliverables: deliverables.filter((item) => item.status === "APPROVED").length,
        totalDeliverables: deliverables.length,
        completedVisits: visits.filter((visit) => visit.status === "COMPLETED").length
      }
    };
  }

  async saveReviewPolicy(leadId: string, input: TechnicalReviewPolicyDto, actorId?: string) {
    await this.database.prisma.$transaction(async (tx) => {
      const actor = await resolveActor(tx, actorId);
      await this.requireLead(tx, leadId);
      const before = await readTechnicalReview(tx, leadId);
      ensureUpdated((await tx.lead.updateMany({ where: { id: leadId, version: input.version, archivedAt: null }, data: { version: { increment: 1 }, updatedById: actor } })).count);
      await tx.setting.create({ data: { key: technicalReviewKey(leadId), value: input.required, effectiveFrom: new Date(), createdById: actor, updatedById: actor } });
      await writeAudit(tx, { actorId: actor, action: "engineering.review-policy.updated", entityType: "lead", entityId: leadId, diff: { before: before.required, after: input.required } });
    });
    return this.getWorkspace(leadId);
  }

  // FR-E1: retain the existing lead intake fields and update the additional engineering brief.
  async saveBrief(leadId: string, input: EngineeringBriefDto, actorId?: string) {
    await this.database.prisma.$transaction(async (tx) => {
      const actor = await resolveActor(tx, actorId);
      const before = await this.requireLead(tx, leadId);
      const data = {
        standards: input.standards.trim(),
        siteConditions: { notes: input.siteConditions.trim() },
        ioCounts: { di: input.ioCounts.di, do: input.ioCounts.do, ai: input.ioCounts.ai, ao: input.ioCounts.ao },
        protocols: [...new Set(input.protocols.map((item) => item.trim()).filter(Boolean))],
        powerRatings: { notes: input.powerRatings.trim() },
        environment: { notes: input.environment.trim() }
      };
      ensureUpdated((await tx.lead.updateMany({ where: { id: leadId, version: input.version, archivedAt: null },
        data: { ...data, updatedById: actor, version: { increment: 1 } } })).count);
      await writeAudit(tx, { actorId: actor, action: "engineering.brief.updated", entityType: "lead", entityId: leadId,
        diff: { before: snapshot(before), after: snapshot(data) } });
    });
    return this.getWorkspace(leadId);
  }

  // FR-E2: preloading is explicit, additive and idempotent. BOQ sections remain suggestions.
  async applyTemplate(leadId: string, input: ApplyTemplateDto, actorId?: string) {
    await this.database.prisma.$transaction(async (tx) => {
      const actor = await resolveActor(tx, actorId);
      await this.requireLead(tx, leadId);
      const template = await tx.disciplineTemplate.findFirst({ where: { id: input.templateId, isActive: true, archivedAt: null } });
      if (!template) throw new BadRequestException("Select an active discipline template.");
      ensureUpdated((await tx.lead.updateMany({ where: { id: leadId, version: input.version, archivedAt: null },
        data: { disciplineTemplateId: template.id, updatedById: actor, version: { increment: 1 } } })).count);
      const existing = await tx.engineeringRegisterItem.findMany({ where: { leadId, kind: "OPEN_QUESTION", archivedAt: null }, select: { title: true } });
      const titles = new Set(existing.map((item) => item.title.trim().toLowerCase()));
      const questions = [...new Set(textArray(template.scopeQuestions))].filter((title) => !titles.has(title.trim().toLowerCase()));
      for (const title of questions) {
        const item = await tx.engineeringRegisterItem.create({ data: { leadId, kind: "OPEN_QUESTION", title, createdById: actor, updatedById: actor } });
        await writeAudit(tx, { actorId: actor, action: "engineering.register.created", entityType: "engineering_register_item", entityId: item.id, diff: { leadId, templateId: template.id, title } });
      }
      await writeAudit(tx, { actorId: actor, action: "engineering.template.applied", entityType: "lead", entityId: leadId,
        diff: { templateId: template.id, questionsAdded: questions.length } });
    });
    return this.getWorkspace(leadId);
  }

  private async registerData(tx: Prisma.TransactionClient, input: RegisterDto, previous?: { resolvedAt: Date | null; ownerId: string | null }) {
    const ownerId = input.ownerId === previous?.ownerId ? previous?.ownerId ?? null : await this.requireActiveUser(tx, input.ownerId);
    return {
      kind: input.kind, title: requiredText(input.title, "Register title"), description: input.description.trim() || null,
      ownerId, status: input.status, dueDate: dateOrNull(input.dueDate),
      resolvedAt: ["RESOLVED", "CLOSED"].includes(input.status) ? previous?.resolvedAt ?? new Date() : null
    };
  }

  async createRegister(leadId: string, input: RegisterDto, actorId?: string) {
    return this.database.prisma.$transaction(async (tx) => {
      const actor = await resolveActor(tx, actorId);
      await this.requireLead(tx, leadId);
      const data = await this.registerData(tx, input);
      const item = await tx.engineeringRegisterItem.create({ data: { ...data, leadId, createdById: actor, updatedById: actor } });
      await writeAudit(tx, { actorId: actor, action: "engineering.register.created", entityType: "engineering_register_item", entityId: item.id, diff: snapshot(item) });
      return item;
    });
  }

  async updateRegister(leadId: string, id: string, input: UpdateRegisterDto, actorId?: string) {
    return this.database.prisma.$transaction(async (tx) => {
      const actor = await resolveActor(tx, actorId);
      await this.requireLead(tx, leadId);
      const before = await tx.engineeringRegisterItem.findFirst({ where: { id, leadId, archivedAt: null } });
      if (!before) throw new NotFoundException("Engineering register item not found.");
      const data = await this.registerData(tx, input, before);
      ensureUpdated((await tx.engineeringRegisterItem.updateMany({ where: { id, leadId, version: input.version, archivedAt: null },
        data: { ...data, updatedById: actor, version: { increment: 1 } } })).count);
      const after = await tx.engineeringRegisterItem.findUniqueOrThrow({ where: { id } });
      await writeAudit(tx, { actorId: actor, action: "engineering.register.updated", entityType: "engineering_register_item", entityId: id, diff: { before: snapshot(before), after: snapshot(after) } });
      return after;
    });
  }

  private visitData(input: SiteVisitDto, completedAt?: Date | null) {
    return {
      scheduledAt: new Date(input.scheduledAt), status: input.status, findings: input.findings.trim() || null,
      completedAt: input.status === "COMPLETED" ? completedAt ?? new Date() : null,
      checklist: { items: input.checklist.map((item) => ({ label: requiredText(item.label, "Checklist item"), done: item.done })), photoUrls: [...new Set(input.photoUrls)] }
    };
  }

  async createVisit(leadId: string, input: SiteVisitDto, actorId?: string) {
    return this.database.prisma.$transaction(async (tx) => {
      const actor = await resolveActor(tx, actorId);
      await this.requireLead(tx, leadId);
      const item = await tx.siteVisit.create({ data: { ...this.visitData(input), leadId, createdById: actor, updatedById: actor } });
      await writeAudit(tx, { actorId: actor, action: "engineering.visit.created", entityType: "site_visit", entityId: item.id, diff: snapshot(item) });
      return item;
    });
  }

  async updateVisit(leadId: string, id: string, input: UpdateSiteVisitDto, actorId?: string) {
    return this.database.prisma.$transaction(async (tx) => {
      const actor = await resolveActor(tx, actorId);
      await this.requireLead(tx, leadId);
      const before = await tx.siteVisit.findFirst({ where: { id, leadId, archivedAt: null } });
      if (!before) throw new NotFoundException("Site visit not found.");
      ensureUpdated((await tx.siteVisit.updateMany({ where: { id, leadId, version: input.version, archivedAt: null },
        data: { ...this.visitData(input, before.completedAt), updatedById: actor, version: { increment: 1 } } })).count);
      const after = await tx.siteVisit.findUniqueOrThrow({ where: { id } });
      await writeAudit(tx, { actorId: actor, action: "engineering.visit.updated", entityType: "site_visit", entityId: id, diff: { before: snapshot(before), after: snapshot(after) } });
      return after;
    });
  }

  private async deliverableData(tx: Prisma.TransactionClient, leadId: string, input: DeliverableDto, before?: { kind: string; revision: string; status: string; reviewedById: string | null; reviewedAt: Date | null }) {
    const revision = requiredText(input.revision, "Revision");
    const kind = requiredText(input.kind, "Deliverable type");
    const changedRevision = Boolean(before && (before.revision !== revision || before.kind !== kind));
    const status = changedRevision ? "DRAFT" : input.status;
    const reviewed = status === "APPROVED" || status === "REJECTED";
    if (reviewed && (!before || !["IN_REVIEW", status].includes(before.status))) {
      throw new BadRequestException("Send this revision for review before recording its review result.");
    }
    const reviewedById = reviewed ? await this.requireActiveUser(tx, input.reviewedById) : null;
    if (reviewed && !reviewedById) throw new BadRequestException("Select the reviewer.");
    if (kind === technicalReviewKind && status === "APPROVED" && reviewedById) {
      const designation = await tx.leadAssignee.findFirst({ where: { leadId, userId: reviewedById, archivedAt: null, roleOnLead: { equals: "lead engineer", mode: "insensitive" } } });
      if (!designation) throw new BadRequestException("Select an assigned lead engineer for the technical sign-off.");
    }
    return {
      kind, title: requiredText(input.title, "Deliverable title"),
      revision, status, dueDate: dateOrNull(input.dueDate), reviewedById,
      reviewedAt: reviewed ? before?.status === status && before.reviewedById === reviewedById ? before.reviewedAt ?? new Date() : new Date() : null,
      reviewNotes: changedRevision ? null : input.reviewNotes.trim() || null
    };
  }

  // Serialize sign-off changes with the existing version-checked pipeline transition.
  // The lead version increment and deliverable write share a transaction.
  private async touchTechnicalReviewLead(tx: Prisma.TransactionClient, leadId: string, actor: string | null) {
    ensureUpdated((await tx.lead.updateMany({ where: { id: leadId, archivedAt: null }, data: { updatedById: actor, version: { increment: 1 } } })).count);
  }

  async createDeliverable(leadId: string, input: DeliverableDto, actorId?: string) {
    return this.database.prisma.$transaction(async (tx) => {
      const actor = await resolveActor(tx, actorId);
      await this.requireLead(tx, leadId);
      if (input.kind.trim() === technicalReviewKind) await this.touchTechnicalReviewLead(tx, leadId, actor);
      const data = await this.deliverableData(tx, leadId, input);
      const item = await tx.designDeliverable.create({ data: { ...data, leadId, createdById: actor, updatedById: actor } });
      await writeAudit(tx, { actorId: actor, action: "engineering.deliverable.created", entityType: "design_deliverable", entityId: item.id, diff: snapshot(item) });
      return item;
    });
  }

  async updateDeliverable(leadId: string, id: string, input: UpdateDeliverableDto, actorId?: string) {
    return this.database.prisma.$transaction(async (tx) => {
      const actor = await resolveActor(tx, actorId);
      await this.requireLead(tx, leadId);
      const before = await tx.designDeliverable.findFirst({ where: { id, leadId, archivedAt: null } });
      if (!before) throw new NotFoundException("Design deliverable not found.");
      if (before.kind === technicalReviewKind || input.kind.trim() === technicalReviewKind) await this.touchTechnicalReviewLead(tx, leadId, actor);
      const data = await this.deliverableData(tx, leadId, input, before);
      ensureUpdated((await tx.designDeliverable.updateMany({ where: { id, leadId, version: input.version, archivedAt: null },
        data: { ...data, updatedById: actor, version: { increment: 1 } } })).count);
      const after = await tx.designDeliverable.findUniqueOrThrow({ where: { id } });
      await writeAudit(tx, { actorId: actor, action: "engineering.deliverable.updated", entityType: "design_deliverable", entityId: id, diff: { before: snapshot(before), after: snapshot(after) } });
      return after;
    });
  }
}
