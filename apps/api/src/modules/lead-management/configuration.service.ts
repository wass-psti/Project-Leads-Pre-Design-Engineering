import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException
} from "@nestjs/common";
import type { Prisma } from "@plpde/database";
import { DatabaseService } from "../../database/database.module.js";
import {
  CreateLeadTypeDto,
  CreateLostReasonDto,
  CreateStageDto,
  UpdateLeadTypeDto,
  UpdateLostReasonDto,
  UpdateStageDto
} from "./dto.js";
import { resolveActor, writeAudit } from "./shared.js";

const supportedRequiredFields = new Set([
  "name", "clientId", "typeKey", "sourceKey", "assignees", "contactId", "siteId",
  "description", "designObjectives", "dueDate", "timelineStart", "timelineEnd",
  "scopeIn", "scopeOut", "standards", "priority"
]);

function validateRequiredFields(fields: string[]) {
  const unsupported = fields.filter((field) => !supportedRequiredFields.has(field));
  if (unsupported.length) {
    throw new BadRequestException(`Unsupported required field(s): ${unsupported.join(", ")}.`);
  }
}

@Injectable()
export class ConfigurationService {
  constructor(private readonly database: DatabaseService) {}

  async leadIntakeConfiguration() {
    const [stages, leadTypes, leadSources, lostReasons, currencies] = await Promise.all([
      this.listStages(),
      this.listLeadTypes(),
      this.listLeadSources(),
      this.listLostReasons(),
      this.database.prisma.currency.findMany({
        where: { isActive: true, archivedAt: null },
        select: { code: true, name: true, minorUnit: true },
        orderBy: { code: "asc" }
      })
    ]);
    return { stages, leadTypes, leadSources, lostReasons, currencies };
  }

  async listStages() {
    return this.database.prisma.stageDefinition.findMany({
      where: { isActive: true, archivedAt: null },
      orderBy: { sortOrder: "asc" }
    });
  }

  async createStage(input: CreateStageDto, actorId?: string) {
    return this.database.prisma.$transaction(async (tx) => {
      const actor = await resolveActor(tx, actorId);
      const stage = await tx.stageDefinition.create({
        data: {
          key: input.key.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_"),
          label: input.label.trim(),
          sortOrder: input.sortOrder,
          color: input.color ?? "blue",
          createdById: actor,
          updatedById: actor
        }
      });
      await writeAudit(tx, {
        actorId: actor, action: "configuration.stage.created",
        entityType: "stage_definition", entityId: stage.id,
        diff: { after: { key: stage.key, label: stage.label } }
      });
      return stage;
    });
  }

  async updateStage(id: string, input: UpdateStageDto, actorId?: string) {
    return this.database.prisma.$transaction(async (tx) => {
      const actor = await resolveActor(tx, actorId);
      const stage = await tx.stageDefinition.findFirst({ where: { id, archivedAt: null } });
      if (!stage) throw new NotFoundException("Pipeline stage not found.");

      if (input.isActive === false) {
        const leadCount = await tx.lead.count({ where: { stageId: id, archivedAt: null } });
        if (leadCount) {
          throw new ConflictException({
            message: "Move leads out of this stage before deactivating it.",
            leadCount
          });
        }
      }

      const updated = await tx.stageDefinition.update({
        where: { id },
        data: {
          ...(input.label !== undefined ? { label: input.label.trim() } : {}),
          ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
          ...(input.color !== undefined ? { color: input.color } : {}),
          ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
          updatedById: actor,
          version: { increment: 1 }
        }
      });
      await writeAudit(tx, {
        actorId: actor, action: "configuration.stage.updated",
        entityType: "stage_definition", entityId: id,
        diff: { before: { label: stage.label, sortOrder: stage.sortOrder, color: stage.color }, after: { label: updated.label, sortOrder: updated.sortOrder, color: updated.color } }
      });
      return updated;
    });
  }

  async listLeadTypes() {
    return this.database.prisma.leadTypeDefinition.findMany({
      where: { isActive: true, archivedAt: null },
      orderBy: { sortOrder: "asc" }
    });
  }

  async createLeadType(input: CreateLeadTypeDto, actorId?: string) {
    validateRequiredFields(input.requiredFields);
    return this.database.prisma.$transaction(async (tx) => {
      const actor = await resolveActor(tx, actorId);
      const leadType = await tx.leadTypeDefinition.create({
        data: {
          key: input.key.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_"),
          label: input.label.trim(),
          sortOrder: input.sortOrder,
          requiredFields: input.requiredFields,
          defaultChecklist: input.defaultChecklist as Prisma.InputJsonValue,
          createdById: actor,
          updatedById: actor
        }
      });
      await writeAudit(tx, {
        actorId: actor, action: "configuration.lead_type.created",
        entityType: "lead_type_definition", entityId: leadType.id,
        diff: { after: { key: leadType.key, label: leadType.label } }
      });
      return leadType;
    });
  }

  async updateLeadType(id: string, input: UpdateLeadTypeDto, actorId?: string) {
    if (input.requiredFields) validateRequiredFields(input.requiredFields);
    return this.database.prisma.$transaction(async (tx) => {
      const actor = await resolveActor(tx, actorId);
      const before = await tx.leadTypeDefinition.findFirst({ where: { id, archivedAt: null } });
      if (!before) throw new NotFoundException("Lead type not found.");

      const updated = await tx.leadTypeDefinition.update({
        where: { id },
        data: {
          ...(input.label !== undefined ? { label: input.label.trim() } : {}),
          ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
          ...(input.requiredFields !== undefined ? { requiredFields: input.requiredFields } : {}),
          ...(input.defaultChecklist !== undefined
            ? { defaultChecklist: input.defaultChecklist as Prisma.InputJsonValue }
            : {}),
          ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
          updatedById: actor,
          version: { increment: 1 }
        }
      });
      await writeAudit(tx, {
        actorId: actor, action: "configuration.lead_type.updated",
        entityType: "lead_type_definition", entityId: id,
        diff: {
          before: { label: before.label, requiredFields: before.requiredFields, defaultChecklist: before.defaultChecklist },
          after: { label: updated.label, requiredFields: updated.requiredFields, defaultChecklist: updated.defaultChecklist }
        }
      });
      return updated;
    });
  }

  async listLeadSources() {
    return this.database.prisma.leadSourceDefinition.findMany({
      where: { isActive: true, archivedAt: null },
      orderBy: { sortOrder: "asc" }
    });
  }

  async listLostReasons() {
    return this.database.prisma.lostReason.findMany({
      where: { isActive: true, archivedAt: null },
      orderBy: { label: "asc" }
    });
  }

  async createLostReason(input: CreateLostReasonDto, actorId?: string) {
    return this.database.prisma.$transaction(async (tx) => {
      const actor = await resolveActor(tx, actorId);
      const reason = await tx.lostReason.create({
        data: {
          key: input.key.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-"),
          label: input.label.trim(),
          createdById: actor,
          updatedById: actor
        }
      });
      await writeAudit(tx, {
        actorId: actor, action: "configuration.lost_reason.created",
        entityType: "lost_reason", entityId: reason.id,
        diff: { after: { key: reason.key, label: reason.label } }
      });
      return reason;
    });
  }

  async updateLostReason(id: string, input: UpdateLostReasonDto, actorId?: string) {
    return this.database.prisma.$transaction(async (tx) => {
      const actor = await resolveActor(tx, actorId);
      const before = await tx.lostReason.findFirst({ where: { id, archivedAt: null } });
      if (!before) throw new NotFoundException("Lost reason not found.");

      const updated = await tx.lostReason.update({
        where: { id },
        data: {
          ...(input.label !== undefined ? { label: input.label.trim() } : {}),
          ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
          updatedById: actor,
          version: { increment: 1 }
        }
      });
      await writeAudit(tx, {
        actorId: actor, action: "configuration.lost_reason.updated",
        entityType: "lost_reason", entityId: id,
        diff: { before: { label: before.label }, after: { label: updated.label, isActive: updated.isActive } }
      });
      return updated;
    });
  }
}
