import { requireOpenHandover } from "../operations/handover-lock.js";
import { notify } from "../collaboration/notifications.js";
import {
  BadRequestException,
  ConflictException,
  HttpException,
  Injectable,
  NotFoundException
} from "@nestjs/common";
import { normalizeName, similarityRatio } from "@plpde/domain";
import type { Prisma } from "@plpde/database";
import { DatabaseService } from "../../database/database.module.js";
import {
  BulkAssignLeadsDto,
  BulkChangeLeadStageDto,
  ChangeLeadStageDto,
  CreateLeadDto,
  LeadDuplicateCheckDto,
  LeadListQueryDto,
  ReplaceLeadAssigneesDto,
  UpdateLeadDto,
  UpdateTaskDto
} from "./dto.js";
import { dateOrNull, resolveActor, writeAudit } from "./shared.js";
import { readTechnicalReview } from "../engineering/technical-review.js";

const duplicateThreshold = 0.9;
const leadInclude = {
  client: { select: { id: true, name: true } },
  type: { select: { id: true, key: true, label: true, requiredFields: true, defaultChecklist: true } },
  source: { select: { id: true, key: true, label: true } },
  stage: { select: { id: true, key: true, label: true, color: true } },
  contact: { select: { id: true, name: true, email: true, phone: true } },
  site: { select: { id: true, name: true, address: true } },
  assignees: {
    where: { archivedAt: null },
    include: { user: { select: { id: true, name: true, email: true, avatarUrl: true, jobTitle: true } } }
  }
} satisfies Prisma.LeadInclude;

const requiredFieldLabels: Record<string, string> = {
  name: "Lead name",
  clientId: "Client",
  typeKey: "Lead type",
  sourceKey: "Lead source",
  assignees: "Assignee",
  contactId: "Client contact",
  siteId: "Client site",
  description: "Description",
  designObjectives: "Design objectives",
  dueDate: "Due date",
  timelineStart: "Timeline start",
  timelineEnd: "Timeline end",
  scopeIn: "Scope in",
  scopeOut: "Scope out",
  standards: "Applicable standards",
  priority: "Priority"
};

function missingRequiredFields(requiredFields: string[], values: Record<string, unknown>) {
  return requiredFields
    .filter((field) => {
      const value = values[field];
      if (Array.isArray(value)) return value.length === 0;
      if (typeof value === "string") return value.trim().length === 0;
      return value === null || value === undefined;
    })
    .map((field) => requiredFieldLabels[field] ?? field);
}

function completeness(lead: {
  clientId: string | null;
  designObjectives: string | null;
  timelineStart: Date | null;
  timelineEnd: Date | null;
  dueDate: Date | null;
  scopeIn: string | null;
  scopeOut: string | null;
  siteId: string | null;
  contactId: string | null;
  description: string | null;
  standards: string | null;
  priority: string;
  assignees: Array<unknown>;
  type: { requiredFields: string[] } | null;
}) {
  const missing = new Set<string>();
  if (!lead.clientId) missing.add("Client");
  if (!lead.assignees.length) missing.add("Assignee");
  if (!lead.designObjectives?.trim()) missing.add("Design objectives");
  if (!lead.timelineStart || !lead.timelineEnd) missing.add("Timeline dates");

  const fieldLabels: Record<string, { label: string; present: boolean }> = {
    designObjectives: { label: "Design objectives", present: Boolean(lead.designObjectives?.trim()) },
    scopeIn: { label: "Scope in", present: Boolean(lead.scopeIn?.trim()) },
    scopeOut: { label: "Scope out", present: Boolean(lead.scopeOut?.trim()) },
    timelineStart: { label: "Timeline start", present: Boolean(lead.timelineStart) },
    timelineEnd: { label: "Timeline end", present: Boolean(lead.timelineEnd) },
    dueDate: { label: "Due date", present: Boolean(lead.dueDate) },
    siteId: { label: "Site", present: Boolean(lead.siteId) },
    contactId: { label: "Client contact", present: Boolean(lead.contactId) },
    description: { label: "Description", present: Boolean(lead.description?.trim()) },
    standards: { label: "Applicable standards", present: Boolean(lead.standards?.trim()) },
    priority: { label: "Priority", present: Boolean(lead.priority?.trim()) }
  };
  const baselineFields = new Set(["name", "clientId", "typeKey", "sourceKey", "assignees", "designObjectives", "timelineStart", "timelineEnd"]);
  for (const field of lead.type?.requiredFields ?? []) {
    if (baselineFields.has(field)) continue;
    const definition = fieldLabels[field];
    if (definition && !definition.present) missing.add(definition.label);
  }
  const additionalRequiredFields = new Set(
    (lead.type?.requiredFields ?? []).filter((field) => field in fieldLabels && !baselineFields.has(field))
  );
  const total = 4 + additionalRequiredFields.size;
  return {
    complete: Math.max(0, total - missing.size),
    total,
    percent: total ? Math.round(((total - missing.size) / total) * 100) : 100,
    missing: [...missing]
  };
}

@Injectable()
export class LeadsService {
  constructor(private readonly database: DatabaseService) {}

  async list(query: LeadListQueryDto) {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 25;
    const search = query.q?.trim();
    const cutoff = query.inactiveDays
      ? new Date(Date.now() - query.inactiveDays * 24 * 60 * 60 * 1000)
      : undefined;

    const where: Prisma.LeadWhereInput = {
      archivedAt: null,
      ...(query.stageKey ? { stage: { key: query.stageKey } } : {}),
      ...(query.typeKey ? { type: { key: query.typeKey } } : {}),
      ...(query.clientId ? { clientId: query.clientId } : {}),
      ...(query.sourceKey ? { source: { key: query.sourceKey } } : {}),
      ...(query.assigneeId ? { assignees: { some: { userId: query.assigneeId, archivedAt: null } } } : {}),
      ...(query.stuck === "true" ? { stage: { key: "stuck" } } : {}),
      ...(query.stuck === "false" ? { stage: { key: { not: "stuck" } } } : {}),
      ...(query.fromDate || query.toDate
        ? {
            dueDate: {
              ...(query.fromDate ? { gte: new Date(query.fromDate) } : {}),
              ...(query.toDate ? { lte: new Date(query.toDate) } : {})
            }
          }
        : {}),
      ...(cutoff
        ? {
            updatedAt: { lt: cutoff },
            posts: { none: { createdAt: { gt: cutoff }, archivedAt: null } }
          }
        : {}),
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: "insensitive" } },
              { leadNo: { contains: search, mode: "insensitive" } },
              { description: { contains: search, mode: "insensitive" } },
              { designObjectives: { contains: search, mode: "insensitive" } },
              { scopeIn: { contains: search, mode: "insensitive" } },
              { scopeOut: { contains: search, mode: "insensitive" } },
              { standards: { contains: search, mode: "insensitive" } },
              { client: { is: { OR: [
                { name: { contains: search, mode: "insensitive" } },
                { industry: { contains: search, mode: "insensitive" } },
                { address: { contains: search, mode: "insensitive" } },
                { notes: { contains: search, mode: "insensitive" } }
              ] } } },
              { boqLines: { some: { OR: [
                { description: { contains: search, mode: "insensitive" } },
                { modelPartNo: { contains: search, mode: "insensitive" } },
                { note: { contains: search, mode: "insensitive" } }
              ] } } },
              { posts: { some: { body: { contains: search, mode: "insensitive" }, archivedAt: null } } }
            ]
          }
        : {})
    };

    const [rows, total] = await Promise.all([
      this.database.prisma.lead.findMany({
        where,
        orderBy: [{ updatedAt: "desc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          ...leadInclude,
          posts: {
            where: { archivedAt: null },
            orderBy: { createdAt: "desc" },
            take: 1,
            select: { createdAt: true }
          }
        }
      }),
      this.database.prisma.lead.count({ where })
    ]);

    const items = rows.map((lead) => ({
      ...lead,
      lastActivityAt: lead.posts[0]?.createdAt ?? lead.updatedAt,
      completeness: completeness(lead)
    }));

    return { items, page, pageSize, total, view: query.view ?? "table" };
  }

  async checkDuplicates(input: LeadDuplicateCheckDto) {
    const normalizedName = normalizeName(input.name);
    if (!normalizedName) {
      throw new BadRequestException({ message: "Enter a lead name to check for duplicates.", field: "name" });
    }

    const candidates = await this.database.prisma.lead.findMany({
      where: {
        clientId: input.clientId,
        archivedAt: null,
        ...(input.excludeLeadId ? { id: { not: input.excludeLeadId } } : {})
      },
      select: { id: true, leadNo: true, name: true, stage: { select: { label: true } } },
      orderBy: { updatedAt: "desc" }
    });

    const duplicates = candidates
      .map((lead) => ({
        ...lead,
        similarity: similarityRatio(normalizedName, lead.name)
      }))
      .filter((lead) => lead.similarity >= duplicateThreshold)
      .sort((left, right) => right.similarity - left.similarity)
      .slice(0, 5);

    return {
      threshold: duplicateThreshold,
      duplicates: duplicates.map((lead) => ({
        id: lead.id,
        leadNo: lead.leadNo,
        name: lead.name,
        stage: lead.stage.label,
        similarityPercent: Math.round(lead.similarity * 100)
      }))
    };
  }

  async create(input: CreateLeadDto, actorId?: string) {
    const normalizedName = normalizeName(input.name);
    if (!normalizedName) {
      throw new BadRequestException({ message: "Enter a valid lead name.", field: "name" });
    }
    if (input.timelineStart && input.timelineEnd && input.timelineStart > input.timelineEnd) {
      throw new BadRequestException("Timeline end must be on or after timeline start.");
    }
    const uniqueUserIds = new Set(input.assignees.map((assignee) => assignee.userId));
    if (uniqueUserIds.size !== input.assignees.length) {
      throw new BadRequestException("Each assignee can appear only once.");
    }

    return this.database.prisma.$transaction(async (tx) => {
      const actor = await resolveActor(tx, actorId);
      const [client, type, source, stage, users] = await Promise.all([
        tx.client.findFirst({ where: { id: input.clientId, archivedAt: null } }),
        tx.leadTypeDefinition.findFirst({ where: { key: input.typeKey, isActive: true, archivedAt: null } }),
        tx.leadSourceDefinition.findFirst({ where: { key: input.sourceKey, isActive: true, archivedAt: null } }),
        tx.stageDefinition.findFirst({ where: { key: "new", isActive: true, archivedAt: null } }),
        tx.user.findMany({
          where: { id: { in: [...uniqueUserIds] }, status: "ACTIVE", archivedAt: null },
          select: { id: true }
        })
      ]);
      if (!client) throw new BadRequestException("Select an existing active client.");
      if (!type) throw new BadRequestException("Select an active lead type.");
      if (!source) throw new BadRequestException("Select an active lead source.");
      if (!stage) throw new BadRequestException("The New pipeline stage is not configured.");
      if (users.length !== uniqueUserIds.size) {
        throw new BadRequestException("Every assignee must be an active team member.");
      }

      const missingFields = missingRequiredFields(type.requiredFields, {
        ...input,
        clientId: client.id,
        typeKey: type.key,
        sourceKey: source.key,
        assignees: input.assignees,
        priority: input.priority ?? "normal"
      });
      if (missingFields.length) {
        throw new BadRequestException({
          message: `Complete the configured required fields for ${type.label}.`,
          missing: missingFields
        });
      }

      if (input.contactId) {
        const contact = await tx.contact.findFirst({
          where: { id: input.contactId, clientId: client.id, archivedAt: null }
        });
        if (!contact) throw new BadRequestException("Select a contact belonging to the chosen client.");
      }
      if (input.siteId) {
        const site = await tx.site.findFirst({
          where: { id: input.siteId, clientId: client.id, archivedAt: null }
        });
        if (!site) throw new BadRequestException("Select a site belonging to the chosen client.");
      }

      await tx.$executeRaw`SELECT pg_advisory_xact_lock(20261207, 1)`;
      const yearPrefix = `LD-${new Date().getUTCFullYear()}-`;
      const lastLead = await tx.lead.findFirst({
        where: { leadNo: { startsWith: yearPrefix } },
        orderBy: { leadNo: "desc" },
        select: { leadNo: true }
      });
      const nextNumber = Number(lastLead?.leadNo.slice(yearPrefix.length) ?? 0) + 1;
      const leadNo = `${yearPrefix}${String(nextNumber).padStart(4, "0")}`;

      const lead = await tx.lead.create({
        data: {
          leadNo,
          name: input.name.trim(),
          description: input.description?.trim() || null,
          designObjectives: input.designObjectives?.trim() || null,
          clientId: client.id,
          contactId: input.contactId ?? null,
          siteId: input.siteId ?? null,
          typeId: type.id,
          sourceId: source.id,
          stageId: stage.id,
          dueDate: dateOrNull(input.dueDate),
          timelineStart: dateOrNull(input.timelineStart),
          timelineEnd: dateOrNull(input.timelineEnd),
          scopeIn: input.scopeIn?.trim() || null,
          scopeOut: input.scopeOut?.trim() || null,
          standards: input.standards?.trim() || null,
          quoteCurrencyCode: client.preferredCurrencyCode,
          priority: input.priority ?? "normal",
          createdById: actor,
          updatedById: actor,
          assignees: {
            create: input.assignees.map((assignee) => ({
              userId: assignee.userId,
              roleOnLead: assignee.roleOnLead.trim(),
              createdById: actor,
              updatedById: actor
            }))
          }
        },
        include: leadInclude
      });

      await tx.leadAssignmentHistory.createMany({
        data: input.assignees.map((assignee) => ({
          leadId: lead.id,
          userId: assignee.userId,
          assignedById: actor,
          createdById: actor,
          action: "ASSIGNED",
          reason: "Initial lead assignment"
        }))
      });
      await tx.stageHistory.create({
        data: {
          leadId: lead.id,
          fromStageId: null,
          toStageId: stage.id,
          changedById: actor,
          createdById: actor,
          reason: "Lead created in the New stage"
        }
      });

      const checklist = Array.isArray(type.defaultChecklist)
        ? type.defaultChecklist as Array<{ key?: unknown; label?: unknown }>
        : [];
      const tasks = checklist
        .filter((item) => typeof item.label === "string" && item.label.trim())
        .map((item) => ({
          leadId: lead.id,
          title: String(item.label).trim(),
          description: `Default checklist item: ${String(item.key ?? "checklist")}`,
          createdById: actor,
          updatedById: actor
        }));
      if (tasks.length) await tx.task.createMany({ data: tasks });
      await notify(tx,input.assignees.map(row=>row.userId),"assignment","lead",lead.id,{leadId:lead.id,title:lead.name},actor);

      await writeAudit(tx, {
        actorId: actor,
        action: "lead.created",
        entityType: "lead",
        entityId: lead.id,
        diff: {
          leadNo,
          name: lead.name,
          clientId: client.id,
          typeKey: type.key,
          sourceKey: source.key,
          assignees: input.assignees.map((assignee) => ({
            userId: assignee.userId,
            roleOnLead: assignee.roleOnLead
          }))
        } as Prisma.InputJsonValue
      });

      return this.getLeadWithinTransaction(tx, lead.id);
    });
  }

  async getById(id: string) {
    const lead = await this.database.prisma.lead.findFirst({
      where: { id, archivedAt: null },
      include: {
        ...leadInclude,
        stageHistory: {
          orderBy: { changedAt: "asc" },
          include: {
            fromStage: { select: { label: true, key: true } },
            toStage: { select: { label: true, key: true } },
            changedBy: { select: { id: true, name: true } }
          }
        },
        assignmentHistory: {
          orderBy: { changedAt: "asc" },
          include: {
            user: { select: { id: true, name: true } },
            assignedBy: { select: { id: true, name: true } }
          }
        },
        tasks: { where: { archivedAt: null }, orderBy: { createdAt: "asc" } },
        quotes: {
          where: { archivedAt: null },
          orderBy: [{ quoteNo: "asc" }, { revision: "desc" }],
          select: { id: true, quoteNo: true, revision: true, status: true, currencyCode: true, grandTotal: true, createdAt: true }
        },
        purchaseOrders: {
          where: { archivedAt: null },
          orderBy: { poDate: "desc" },
          select: { id: true, poNo: true, poDate: true, amount: true, currencyCode: true }
        },
        posts: {
          where: { archivedAt: null },
          orderBy: { createdAt: "desc" },
          take: 20,
          include: { author: { select: { id: true, name: true } } }
        }
      }
    });
    if (!lead) throw new NotFoundException("Lead not found.");
    return { ...lead, completeness: completeness(lead) };
  }

  async update(id: string, input: UpdateLeadDto, actorId?: string) {
    return this.database.prisma.$transaction(async (tx) => {
      const actor = await resolveActor(tx, actorId);
      const before = await tx.lead.findFirst({
        where: { id, archivedAt: null },
        include: {
          source: { select: { key: true } },
          assignees: { where: { archivedAt: null }, select: { userId: true } }
        }
      });
      if (!before) throw new NotFoundException("Lead not found.");
      if (before.version !== input.version) {
        throw new ConflictException({
          message: "Someone else changed this lead. Review the current record, then save again.",
          currentVersion: before.version
        });
      }
      const effectiveTimelineStart = input.timelineStart !== undefined
        ? input.timelineStart
        : before.timelineStart?.toISOString().slice(0, 10) ?? null;
      const effectiveTimelineEnd = input.timelineEnd !== undefined
        ? input.timelineEnd
        : before.timelineEnd?.toISOString().slice(0, 10) ?? null;
      if (effectiveTimelineStart && effectiveTimelineEnd && effectiveTimelineStart > effectiveTimelineEnd) {
        throw new BadRequestException("Timeline end must be on or after timeline start.");
      }

      const clientChanged = input.clientId !== undefined && input.clientId !== before.clientId;
      const clientId = input.clientId !== undefined ? input.clientId : before.clientId;
      const effectiveContactId = input.contactId !== undefined ? input.contactId : clientChanged ? null : before.contactId;
      const effectiveSiteId = input.siteId !== undefined ? input.siteId : clientChanged ? null : before.siteId;
      if (clientId) {
        const client = await tx.client.findFirst({ where: { id: clientId, archivedAt: null } });
        if (!client) throw new BadRequestException("Select an existing active client.");
      }
      if (effectiveContactId) {
        if (!clientId) throw new BadRequestException("Select a client before choosing a contact.");
        const contact = await tx.contact.findFirst({ where: { id: effectiveContactId, clientId, archivedAt: null } });
        if (!contact) throw new BadRequestException("Select a contact belonging to the chosen client.");
      }
      if (effectiveSiteId) {
        if (!clientId) throw new BadRequestException("Select a client before choosing a site.");
        const site = await tx.site.findFirst({ where: { id: effectiveSiteId, clientId, archivedAt: null } });
        if (!site) throw new BadRequestException("Select a site belonging to the chosen client.");
      }

      const type = input.typeKey
        ? await tx.leadTypeDefinition.findFirst({ where: { key: input.typeKey, isActive: true, archivedAt: null } })
        : null;
      if (input.typeKey && !type) throw new BadRequestException("Select an active lead type.");
      const source = input.sourceKey
        ? await tx.leadSourceDefinition.findFirst({ where: { key: input.sourceKey, isActive: true, archivedAt: null } })
        : null;
      if (input.sourceKey && !source) throw new BadRequestException("Select an active lead source.");

      const effectiveType = type ?? (before.typeId
        ? await tx.leadTypeDefinition.findUnique({ where: { id: before.typeId } })
        : null);
      if (effectiveType) {
        // Transformed PATCH DTOs may contain undefined properties for omitted fields.
        // Only supplied values replace persisted values; explicit null still clears a field.
        const suppliedFields = Object.fromEntries(
          Object.entries(input).filter(([, value]) => value !== undefined)
        );
        const missingFields = missingRequiredFields(effectiveType.requiredFields, {
          ...before,
          ...suppliedFields,
          sourceKey: source?.key ?? before.source?.key,
          clientId,
          contactId: effectiveContactId,
          siteId: effectiveSiteId,
          timelineStart: effectiveTimelineStart,
          timelineEnd: effectiveTimelineEnd,
          typeKey: effectiveType.key
        });
        if (missingFields.length) {
          throw new BadRequestException({
            message: `Complete the configured required fields for ${effectiveType.label}.`,
            missing: missingFields
          });
        }
      }

      const updateData: Prisma.LeadUncheckedUpdateManyInput = {
        ...(input.name !== undefined ? { name: input.name.trim() } : {}),
        ...(input.clientId !== undefined ? { clientId: input.clientId } : {}),
        ...(type ? { typeId: type.id } : {}),
        ...(source ? { sourceId: source.id } : {}),
        ...(input.contactId !== undefined || clientChanged ? { contactId: effectiveContactId } : {}),
        ...(input.siteId !== undefined || clientChanged ? { siteId: effectiveSiteId } : {}),
        ...(input.description !== undefined ? { description: input.description?.trim() || null } : {}),
        ...(input.designObjectives !== undefined ? { designObjectives: input.designObjectives?.trim() || null } : {}),
        ...(input.dueDate !== undefined ? { dueDate: dateOrNull(input.dueDate) } : {}),
        ...(input.timelineStart !== undefined ? { timelineStart: dateOrNull(input.timelineStart) } : {}),
        ...(input.timelineEnd !== undefined ? { timelineEnd: dateOrNull(input.timelineEnd) } : {}),
        ...(input.scopeIn !== undefined ? { scopeIn: input.scopeIn?.trim() || null } : {}),
        ...(input.scopeOut !== undefined ? { scopeOut: input.scopeOut?.trim() || null } : {}),
        ...(input.standards !== undefined ? { standards: input.standards?.trim() || null } : {}),
        ...(input.priority !== undefined ? { priority: input.priority } : {}),
        updatedById: actor,
        version: { increment: 1 }
      };
      const result = await tx.lead.updateMany({
        where: { id, version: input.version, archivedAt: null },
        data: updateData
      });

      if (!result.count) {
        const current = await tx.lead.findUnique({ where: { id }, select: { version: true } });
        if (!current) throw new NotFoundException("Lead not found.");
        throw new ConflictException({
          message: "Someone else changed this lead. Review the current record, then save again.",
          currentVersion: current.version
        });
      }

      const updated = await tx.lead.findUniqueOrThrow({ where: { id } });
      await writeAudit(tx, {
        actorId: actor,
        action: "lead.updated",
        entityType: "lead",
        entityId: id,
        diff: { before: { name: before.name, designObjectives: before.designObjectives }, after: { name: updated.name, designObjectives: updated.designObjectives } }
      });
      return this.getLeadWithinTransaction(tx, id);
    });
  }

  async replaceAssignees(id: string, input: ReplaceLeadAssigneesDto, actorId?: string) {
    const uniqueIds = new Set(input.assignees.map((assignee) => assignee.userId));
    if (uniqueIds.size !== input.assignees.length) {
      throw new BadRequestException("Each assignee can appear only once.");
    }

    return this.database.prisma.$transaction(async (tx) => {
      const actor = await resolveActor(tx, actorId);
      const lead = await tx.lead.findFirst({ where: { id, archivedAt: null } });
      if (!lead) throw new NotFoundException("Lead not found.");
      if (lead.version !== input.version) {
        throw new ConflictException({
          message: "Someone else changed this lead's assignments. Reload the lead before saving.",
          currentVersion: lead.version
        });
      }

      const users = await tx.user.findMany({
        where: { id: { in: [...uniqueIds] }, status: "ACTIVE", archivedAt: null },
        select: { id: true }
      });
      if (users.length !== uniqueIds.size) {
        throw new BadRequestException("Every assignee must be an active team member.");
      }

      const [existing, historyAt] = await Promise.all([
        tx.leadAssignee.findMany({ where: { leadId: id } }),
        Promise.resolve(new Date())
      ]);
      const existingByUser = new Map(existing.map((item) => [item.userId, item]));
      const desiredByUser = new Map(input.assignees.map((item) => [item.userId, item]));

      for (const current of existing.filter((item) => !item.archivedAt && !desiredByUser.has(item.userId))) {
        await tx.leadAssignee.update({
          where: { id: current.id },
          data: { archivedAt: historyAt, updatedById: actor, version: { increment: 1 } }
        });
        await tx.leadAssignmentHistory.create({
          data: {
            leadId: id, userId: current.userId, assignedById: actor,
            action: "UNASSIGNED", reason: input.reason ?? null, createdById: actor
          }
        });
      }

      for (const desired of input.assignees) {
        const current = existingByUser.get(desired.userId);
        if (current && !current.archivedAt) {
          if (current.roleOnLead !== desired.roleOnLead) {
            await tx.leadAssignee.update({
              where: { id: current.id },
              data: { roleOnLead: desired.roleOnLead.trim(), updatedById: actor, version: { increment: 1 } }
            });
            await tx.leadAssignmentHistory.create({
              data: {
                leadId: id, userId: desired.userId, assignedById: actor,
                action: "ROLE_CHANGED", reason: input.reason ?? null, createdById: actor
              }
            });
          }
        } else if (current) {
          await tx.leadAssignee.update({
            where: { id: current.id },
            data: {
              archivedAt: null, roleOnLead: desired.roleOnLead.trim(),
              updatedById: actor, version: { increment: 1 }
            }
          });
          await tx.leadAssignmentHistory.create({
            data: {
              leadId: id, userId: desired.userId, assignedById: actor,
              action: "REASSIGNED", reason: input.reason ?? null, createdById: actor
            }
          });
        } else {
          await tx.leadAssignee.create({
            data: {
              leadId: id, userId: desired.userId, roleOnLead: desired.roleOnLead.trim(),
              createdById: actor, updatedById: actor
            }
          });
          await tx.leadAssignmentHistory.create({
            data: {
              leadId: id, userId: desired.userId, assignedById: actor,
              action: "ASSIGNED", reason: input.reason ?? null, createdById: actor
            }
          });
        }
      }

      const leadUpdate = await tx.lead.updateMany({
        where: { id, version: input.version, archivedAt: null },
        data: { updatedById: actor, version: { increment: 1 } }
      });
      if (leadUpdate.count !== 1) {
        throw new ConflictException("Someone else changed this lead's assignments. Reload the lead before saving.");
      }
      await notify(tx,input.assignees.filter(row=>!existingByUser.has(row.userId)||existingByUser.get(row.userId)?.archivedAt).map(row=>row.userId),"assignment","lead",id,{leadId:id,title:lead.name},actor);
      await writeAudit(tx, {
        actorId: actor,
        action: "lead.assignees.replaced",
        entityType: "lead",
        entityId: id,
        diff: {
          assignees: input.assignees.map((assignee) => ({
            userId: assignee.userId,
            roleOnLead: assignee.roleOnLead
          })),
          reason: input.reason ?? null
        } as Prisma.InputJsonValue
      });
      return this.getLeadWithinTransaction(tx, id);
    });
  }

  async changeStage(id: string, input: ChangeLeadStageDto, actorId?: string) {
    return this.database.prisma.$transaction(async (tx) => {
      const actor = await resolveActor(tx, actorId);
      const lead = await tx.lead.findFirst({
        where: { id, archivedAt: null },
        include: {
          stage: true,
          assignees: { where: { archivedAt: null } },
          boqLines: { where: { archivedAt: null }, select: { id: true, priceStatus: true } }
        }
      });
      if (!lead) throw new NotFoundException("Lead not found.");
      if (lead.version !== input.version) {
        throw new ConflictException({
          message: "Someone else changed this lead's stage. Reload the lead before changing it.",
          currentVersion: lead.version
        });
      }

      const target = await tx.stageDefinition.findFirst({
        where: { key: input.stageKey, isActive: true, archivedAt: null }
      });
      if (!target) throw new BadRequestException("Select an active pipeline stage.");
      if (target.id === lead.stageId) return this.getLeadWithinTransaction(tx, id);
      await requireOpenHandover(tx,id);

      const missing: string[] = [];
      if (target.key === "costing") {
        if (!lead.designObjectives?.trim()) missing.push("Add design objectives.");
        if (!lead.assignees.length) missing.push("Assign at least one person.");
        const technicalReview = await readTechnicalReview(tx, id);
        if (technicalReview.required && !technicalReview.signedOff) missing.push("Record the lead engineer technical review sign-off.");
      }
      if (target.key === "quoted") {
        const sentQuotes = await tx.quote.findMany({
          where: { leadId: id, status: "SENT", archivedAt: null },
          include: { lines: { include: { boqLine: { select: { id: true, priceStatus: true } } } } }
        });
        if (!sentQuotes.length) {
          missing.push("Send a quote before moving this lead to Quoted.");
        }
        const unpricedCount = sentQuotes.reduce(
          (count, quote) => count + quote.lines.filter(
            (line) => line.boqLine && line.boqLine.priceStatus !== "PRICED"
          ).length,
          0
        );
        if (unpricedCount) missing.push(`${unpricedCount} included BOQ line(s) still need a buying price.`);
      }
      if (target.key === "po_received") {
        const [acceptedQuote, purchaseOrder] = await Promise.all([
          tx.quote.findFirst({ where: { leadId: id, status: "ACCEPTED", archivedAt: null }, select: { id: true } }),
          tx.purchaseOrder.findFirst({ where: { leadId: id, archivedAt: null }, select: { id: true } })
        ]);
        if (!acceptedQuote && !purchaseOrder) {
          missing.push("Record an accepted quote or a purchase order before moving this lead to PO received.");
        }
      }
      if (target.key === "handed_over") {
        missing.push("Use the handover action to move this lead to Handed over.");
      }
      if (target.key === "stuck") {
        if (!input.stuckReason?.trim()) missing.push("Enter a reason for marking this lead Stuck.");
        if (!input.stuckOwnerId) missing.push("Choose an owner for this Stuck lead.");
        if (input.stuckOwnerId) {
          const owner = await tx.user.findFirst({
            where: { id: input.stuckOwnerId, status: "ACTIVE", archivedAt: null },
            select: { id: true }
          });
          if (!owner) missing.push("Choose an active team member as the Stuck owner.");
        }
      }
      if (target.key === "lost") {
        if (!input.lostReasonId) missing.push("Choose a reason for marking this lead Lost.");
        if (input.lostReasonId) {
          const reason = await tx.lostReason.findFirst({
            where: { id: input.lostReasonId, isActive: true, archivedAt: null },
            select: { id: true }
          });
          if (!reason) missing.push("Choose an active lost reason.");
        }
      }
      if (missing.length) {
        throw new ConflictException({
          message: "This stage change needs more information.",
          missing
        });
      }

      const stageUpdateData: Prisma.LeadUncheckedUpdateManyInput = {
        stageId: target.id,
        ...(target.key === "stuck" ? {
          stuckReason: input.stuckReason?.trim() ?? "",
          stuckOwnerId: input.stuckOwnerId ?? ""
        } : {}),
        ...(target.key === "lost" ? { lostReasonId: input.lostReasonId ?? "" } : {}),
        updatedById: actor,
        version: { increment: 1 }
      };
      const stageUpdate = await tx.lead.updateMany({
        where: { id, version: input.version, archivedAt: null },
        data: stageUpdateData
      });
      if (stageUpdate.count !== 1) {
        throw new ConflictException("Someone else changed this lead's stage. Reload the lead before changing it.");
      }
      const stageReason = input.reason?.trim() || (target.key === "stuck" ? input.stuckReason?.trim() : undefined) || null;
      await tx.stageHistory.create({
        data: {
          leadId: id,
          fromStageId: lead.stageId,
          toStageId: target.id,
          changedById: actor,
          createdById: actor,
          reason: stageReason
        }
      });
      await notify(tx,lead.assignees.map(row=>row.userId),"stage","lead",id,{leadId:id,stage:target.key},actor);
      await writeAudit(tx, {
        actorId: actor,
        action: "lead.stage.changed",
        entityType: "lead",
        entityId: id,
        diff: { from: lead.stage.key, to: target.key, reason: input.reason ?? input.stuckReason ?? null }
      });
      return this.getLeadWithinTransaction(tx, id);
    });
  }

  async bulkAssign(input: BulkAssignLeadsDto, actorId?: string) {
    const results: Array<Record<string, unknown>> = [];

    for (const item of input.items) {
      try {
        const current = await this.getById(item.leadId);
        const assignees = current.assignees.map((assignment) => ({
          userId: assignment.user.id,
          roleOnLead: assignment.roleOnLead
        }));
        const existingIndex = assignees.findIndex((assignment) => assignment.userId === input.assignee.userId);
        if (existingIndex >= 0) {
          assignees[existingIndex] = { ...input.assignee };
        } else {
          assignees.push({ ...input.assignee });
        }

        const updated = await this.replaceAssignees(item.leadId, {
          version: item.version,
          assignees,
          reason: input.reason ?? "Bulk assignment"
        }, actorId);
        results.push({ leadId: item.leadId, leadNo: updated.leadNo, status: "updated" });
      } catch (error) {
        results.push({ leadId: item.leadId, status: "failed", ...this.bulkFailure(error) });
      }
    }

    return {
      updatedCount: results.filter((result) => result.status === "updated").length,
      failedCount: results.filter((result) => result.status === "failed").length,
      results
    };
  }

  async bulkChangeStage(input: BulkChangeLeadStageDto, actorId?: string) {
    const results: Array<Record<string, unknown>> = [];

    for (const item of input.items) {
      try {
        const changeInput: ChangeLeadStageDto = {
          version: item.version,
          stageKey: input.stageKey,
          reason: input.reason ?? "",
          stuckReason: input.stuckReason ?? "",
          ...(input.stuckOwnerId ? { stuckOwnerId: input.stuckOwnerId } : {}),
          ...(input.lostReasonId ? { lostReasonId: input.lostReasonId } : {})
        };
        const updated = await this.changeStage(item.leadId, changeInput, actorId);
        results.push({ leadId: item.leadId, leadNo: updated.leadNo, status: "updated" });
      } catch (error) {
        results.push({ leadId: item.leadId, status: "failed", ...this.bulkFailure(error) });
      }
    }

    return {
      updatedCount: results.filter((result) => result.status === "updated").length,
      failedCount: results.filter((result) => result.status === "failed").length,
      results
    };
  }

  private bulkFailure(error: unknown): Record<string, unknown> {
    if (!(error instanceof HttpException)) throw error;

    const response = error.getResponse();
    if (typeof response === "string") return { message: response };
    const payload = response as Record<string, unknown>;
    const message = Array.isArray(payload.message)
      ? payload.message.join(" ")
      : typeof payload.message === "string"
        ? payload.message
        : error.message;
    const missing = Array.isArray(payload.missing) ? payload.missing.map(String) : undefined;
    return { message, ...(missing?.length ? { missing } : {}) };
  }

  async updateTask(leadId: string, taskId: string, input: UpdateTaskDto, actorId?: string) {
    return this.database.prisma.$transaction(async (tx) => {
      const actor = await resolveActor(tx, actorId);
      const lead = await tx.lead.findFirst({ where: { id: leadId, archivedAt: null }, select: { id: true } });
      if (!lead) throw new NotFoundException("Lead not found.");
      const task = await tx.task.findFirst({ where: { id: taskId, leadId, archivedAt: null } });
      if (!task) throw new NotFoundException("Checklist item not found.");

      const result = await tx.task.updateMany({
        where: { id: taskId, leadId, version: input.version, archivedAt: null },
        data: {
          status: input.status,
          completedAt: input.status === "DONE" ? new Date() : null,
          updatedById: actor,
          version: { increment: 1 }
        }
      });
      if (!result.count) {
        throw new ConflictException("Someone else changed this checklist item. Reload it before saving.");
      }
      const updated = await tx.task.findUniqueOrThrow({ where: { id: taskId } });
      await writeAudit(tx, {
        actorId: actor,
        action: "lead.checklist.updated",
        entityType: "task",
        entityId: taskId,
        diff: { leadId, before: task.status, after: updated.status }
      });
      return updated;
    });
  }

  private async getLeadWithinTransaction(tx: Prisma.TransactionClient, id: string) {
    const lead = await tx.lead.findFirst({
      where: { id, archivedAt: null },
      include: {
        ...leadInclude,
        stageHistory: {
          orderBy: { changedAt: "asc" },
          include: {
            fromStage: { select: { label: true, key: true } },
            toStage: { select: { label: true, key: true } },
            changedBy: { select: { id: true, name: true } }
          }
        },
        assignmentHistory: {
          orderBy: { changedAt: "asc" },
          include: {
            user: { select: { id: true, name: true } },
            assignedBy: { select: { id: true, name: true } }
          }
        },
        tasks: { where: { archivedAt: null }, orderBy: { createdAt: "asc" } }
      }
    });
    if (!lead) throw new NotFoundException("Lead not found.");
    return { ...lead, completeness: completeness(lead) };
  }
}
