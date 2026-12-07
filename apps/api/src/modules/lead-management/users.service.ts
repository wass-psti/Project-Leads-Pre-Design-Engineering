import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException
} from "@nestjs/common";
import type { Prisma } from "@plpde/database";
import { DatabaseService } from "../../database/database.module.js";
import {
  CreateUserDto,
  DeactivateUserDto,
  SaveViewDto,
  UpdateUserDto
} from "./dto.js";
import { resolveActor, writeAudit } from "./shared.js";

@Injectable()
export class UsersService {
  constructor(private readonly database: DatabaseService) {}

  async list(includeDeactivated = false) {
    return this.database.prisma.user.findMany({
      where: {
        archivedAt: null,
        ...(includeDeactivated ? {} : { status: "ACTIVE" })
      },
      orderBy: [{ status: "asc" }, { name: "asc" }],
      select: {
        id: true,
        email: true,
        name: true,
        jobTitle: true,
        disciplineTags: true,
        avatarUrl: true,
        status: true,
        version: true,
        role: { select: { id: true, key: true, name: true } }
      }
    });
  }

  async workload(discipline?: string) {
    const users = await this.database.prisma.user.findMany({
      where: { status: "ACTIVE", archivedAt: null },
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        email: true,
        jobTitle: true,
        disciplineTags: true,
        role: { select: { key: true, name: true } }
      }
    });
    const disciplines = [...new Set(users.flatMap((user) => user.disciplineTags))].sort();
    const selectedUsers = discipline
      ? users.filter((user) => user.disciplineTags.includes(discipline))
      : users;
    const userIds = selectedUsers.map((user) => user.id);

    if (!userIds.length) return { disciplines, items: [] };

    const [assignments, tasks] = await Promise.all([
      this.database.prisma.leadAssignee.findMany({
        where: { userId: { in: userIds }, archivedAt: null },
        select: {
          userId: true,
          lead: {
            select: {
              id: true,
              leadNo: true,
              name: true,
              archivedAt: true,
              stage: { select: { key: true, label: true } }
            }
          }
        }
      }),
      this.database.prisma.task.findMany({
        where: {
          assignedToId: { in: userIds },
          archivedAt: null,
          status: { notIn: ["DONE", "CANCELLED"] }
        },
        orderBy: [{ dueDate: "asc" }, { createdAt: "asc" }],
        select: {
          id: true,
          title: true,
          status: true,
          dueDate: true,
          assignedToId: true,
          lead: {
            select: {
              id: true,
              leadNo: true,
              name: true,
              archivedAt: true
            }
          }
        }
      })
    ]);

    const leadsByUser = new Map<string, Array<Record<string, unknown>>>();
    for (const assignment of assignments) {
      const lead = assignment.lead;
      if (!lead || lead.archivedAt || ["lost", "handed_over"].includes(lead.stage.key)) continue;
      const current = leadsByUser.get(assignment.userId) ?? [];
      current.push({ id: lead.id, leadNo: lead.leadNo, name: lead.name, stage: lead.stage });
      leadsByUser.set(assignment.userId, current);
    }

    const tasksByUser = new Map<string, Array<Record<string, unknown>>>();
    for (const task of tasks) {
      if (!task.assignedToId || task.lead.archivedAt) continue;
      const current = tasksByUser.get(task.assignedToId) ?? [];
      current.push({
        id: task.id,
        title: task.title,
        status: task.status,
        dueDate: task.dueDate,
        lead: { id: task.lead.id, leadNo: task.lead.leadNo, name: task.lead.name }
      });
      tasksByUser.set(task.assignedToId, current);
    }

    return {
      disciplines,
      items: selectedUsers.map((user) => {
        const openLeads = leadsByUser.get(user.id) ?? [];
        const openTasks = tasksByUser.get(user.id) ?? [];
        return { ...user, openLeadCount: openLeads.length, openTaskCount: openTasks.length, openLeads, openTasks };
      })
    };
  }

  async create(input: CreateUserDto, actorId?: string) {
    return this.database.prisma.$transaction(async (tx) => {
      const actor = await resolveActor(tx, actorId);
      const role = await tx.role.findFirst({
        where: { key: input.roleKey, isActive: true, archivedAt: null }
      });
      if (!role) throw new BadRequestException("Select one of the configured team roles.");

      try {
        const user = await tx.user.create({
          data: {
            email: input.email.trim().toLowerCase(),
            name: input.name.trim(),
            roleId: role.id,
            jobTitle: input.jobTitle?.trim() || null,
            disciplineTags: input.disciplineTags ?? [],
            createdById: actor,
            updatedById: actor
          },
          select: {
            id: true, email: true, name: true, jobTitle: true,
            disciplineTags: true, status: true, version: true,
            role: { select: { key: true, name: true } }
          }
        });
        await writeAudit(tx, {
          actorId: actor,
          action: "user.directory.created",
          entityType: "user",
          entityId: user.id,
          diff: { after: { email: user.email, name: user.name, roleKey: role.key } }
        });
        return user;
      } catch (error) {
        if (this.isUniqueViolation(error)) {
          throw new ConflictException("A team member with this email already exists.");
        }
        throw error;
      }
    });
  }

  async update(id: string, input: UpdateUserDto, actorId?: string) {
    return this.database.prisma.$transaction(async (tx) => {
      const actor = await resolveActor(tx, actorId);
      const before = await tx.user.findFirst({ where: { id, archivedAt: null } });
      if (!before) throw new NotFoundException("Team member not found.");

      const role = input.roleKey
        ? await tx.role.findFirst({ where: { key: input.roleKey, isActive: true, archivedAt: null } })
        : null;
      if (input.roleKey && !role) throw new BadRequestException("Select one of the configured team roles.");

      const result = await tx.user.updateMany({
        where: { id, version: input.version, archivedAt: null },
        data: {
          ...(input.email !== undefined ? { email: input.email.trim().toLowerCase() } : {}),
          ...(input.name !== undefined ? { name: input.name.trim() } : {}),
          ...(input.roleKey !== undefined && role ? { roleId: role.id } : {}),
          ...(input.jobTitle !== undefined ? { jobTitle: input.jobTitle?.trim() || null } : {}),
          ...(input.disciplineTags !== undefined ? { disciplineTags: input.disciplineTags } : {}),
          updatedById: actor,
          version: { increment: 1 }
        }
      });
      if (!result.count) {
        const current = await tx.user.findUnique({ where: { id }, select: { version: true } });
        if (!current) throw new NotFoundException("Team member not found.");
        throw new ConflictException({
          message: "Someone else changed this team member. Reload the record, then save again.",
          currentVersion: current.version
        });
      }

      const updated = await tx.user.findUniqueOrThrow({
        where: { id },
        select: {
          id: true, email: true, name: true, jobTitle: true,
          disciplineTags: true, status: true, version: true,
          role: { select: { key: true, name: true } }
        }
      });
      await writeAudit(tx, {
        actorId: actor,
        action: "user.directory.updated",
        entityType: "user",
        entityId: id,
        diff: {
          before: { email: before.email, name: before.name, roleId: before.roleId },
          after: { email: updated.email, name: updated.name, roleKey: updated.role.key }
        }
      });
      return updated;
    });
  }

  async deactivate(id: string, input: DeactivateUserDto, actorId?: string) {
    return this.database.prisma.$transaction(async (tx) => {
      const actor = await resolveActor(tx, actorId);
      const user = await tx.user.findFirst({ where: { id, status: "ACTIVE", archivedAt: null } });
      if (!user) throw new NotFoundException("Active team member not found.");

      const [openLeads, openTasks] = await Promise.all([
        tx.lead.findMany({
          where: {
            archivedAt: null,
            stage: { key: { notIn: ["lost", "handed_over"] } },
            assignees: { some: { userId: id, archivedAt: null } }
          },
          select: {
            id: true, leadNo: true, name: true,
            assignees: { where: { userId: id, archivedAt: null }, select: { roleOnLead: true } }
          }
        }),
        tx.task.findMany({
          where: { assignedToId: id, archivedAt: null, status: { notIn: ["DONE", "CANCELLED"] } },
          select: { id: true, title: true }
        })
      ]);

      if ((openLeads.length || openTasks.length) && !input.reassignToUserId) {
        throw new ConflictException({
          message: "Reassign open leads and tasks before deactivating this team member.",
          openLeads: openLeads.map((lead) => ({ id: lead.id, leadNo: lead.leadNo, name: lead.name })),
          openTasks: openTasks.map((task) => ({ id: task.id, title: task.title }))
        });
      }

      let replacement: { id: string; name: string } | null = null;
      if (input.reassignToUserId) {
        if (input.reassignToUserId === id) {
          throw new BadRequestException("Choose a different active team member for reassignment.");
        }
        replacement = await tx.user.findFirst({
          where: { id: input.reassignToUserId, status: "ACTIVE", archivedAt: null },
          select: { id: true, name: true }
        });
        if (!replacement) throw new BadRequestException("Choose a different active team member for reassignment.");
      }

      if (replacement) {
        for (const lead of openLeads) {
          const oldRole = lead.assignees[0]?.roleOnLead ?? "contributor";
          const existingReplacement = await tx.leadAssignee.findFirst({
            where: { leadId: lead.id, userId: replacement.id }
          });

          if (existingReplacement) {
            await tx.leadAssignee.update({
              where: { id: existingReplacement.id },
              data: { archivedAt: null, updatedById: actor, version: { increment: 1 } }
            });
          } else {
            await tx.leadAssignee.create({
              data: {
                leadId: lead.id,
                userId: replacement.id,
                roleOnLead: oldRole,
                createdById: actor,
                updatedById: actor
              }
            });
          }

          await tx.leadAssignee.updateMany({
            where: { leadId: lead.id, userId: id, archivedAt: null },
            data: { archivedAt: new Date(), updatedById: actor, version: { increment: 1 } }
          });
          await tx.leadAssignmentHistory.createMany({
            data: [
              {
                leadId: lead.id, userId: replacement.id, assignedById: actor,
                action: "ASSIGNED", reason: `Reassigned from ${user.name} during deactivation`, createdById: actor
              },
              {
                leadId: lead.id, userId: id, assignedById: actor,
                action: "UNASSIGNED", reason: "Team member deactivated", createdById: actor
              }
            ]
          });
          await tx.lead.update({
            where: { id: lead.id },
            data: { updatedById: actor, version: { increment: 1 } }
          });
        }

        if (openTasks.length) {
          await tx.task.updateMany({
            where: { assignedToId: id, archivedAt: null, status: { notIn: ["DONE", "CANCELLED"] } },
            data: { assignedToId: replacement.id, updatedById: actor, version: { increment: 1 } }
          });
        }
      }

      await tx.user.update({
        where: { id },
        data: { status: "DEACTIVATED", updatedById: actor, version: { increment: 1 } }
      });
      await writeAudit(tx, {
        actorId: actor,
        action: "user.directory.deactivated",
        entityType: "user",
        entityId: id,
        diff: {
          reassignToUserId: replacement?.id ?? null,
          openLeadsReassigned: openLeads.length,
          openTasksReassigned: openTasks.length
        }
      });
      return {
        id,
        status: "DEACTIVATED",
        reassignToUserId: replacement?.id ?? null,
        openLeadsReassigned: openLeads.length,
        openTasksReassigned: openTasks.length
      };
    });
  }

  async listSavedViews(userId: string, entityType = "lead") {
    const user = await this.database.prisma.user.findFirst({
      where: { id: userId, archivedAt: null },
      select: { id: true }
    });
    if (!user) throw new NotFoundException("Team member not found.");

    return this.database.prisma.savedView.findMany({
      where: { userId, entityType, archivedAt: null },
      orderBy: [{ isDefault: "desc" }, { name: "asc" }]
    });
  }

  async saveView(userId: string, input: SaveViewDto, actorId?: string) {
    return this.database.prisma.$transaction(async (tx) => {
      const actor = await resolveActor(tx, actorId);
      const user = await tx.user.findFirst({ where: { id: userId, archivedAt: null } });
      if (!user) throw new NotFoundException("Team member not found.");

      if (input.isDefault) {
        await tx.savedView.updateMany({
          where: { userId, entityType: "lead", archivedAt: null },
          data: { isDefault: false, version: { increment: 1 } }
        });
      }

      try {
        const view = await tx.savedView.create({
          data: {
            userId,
            entityType: "lead",
            name: input.name.trim(),
            configuration: input.configuration as Prisma.InputJsonValue,
            isDefault: input.isDefault ?? false,
            createdById: actor,
            updatedById: actor
          }
        });
        await writeAudit(tx, {
          actorId: actor,
          action: "lead.saved_view.created",
          entityType: "saved_view",
          entityId: view.id,
          diff: { userId, name: view.name, configuration: input.configuration as Prisma.InputJsonValue }
        });
        return view;
      } catch (error) {
        if (this.isUniqueViolation(error)) {
          throw new ConflictException("A saved view with this name already exists for this team member.");
        }
        throw error;
      }
    });
  }

  private isUniqueViolation(error: unknown): boolean {
    return Boolean(
      error &&
      typeof error === "object" &&
      "code" in error &&
      error.code === "P2002"
    );
  }
}
