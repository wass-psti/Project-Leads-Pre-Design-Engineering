import { currentHostedActor } from "../../identity/request-identity.js";
import { BadRequestException, ForbiddenException } from "@nestjs/common";
import type { Prisma } from "@plpde/database";

export async function resolveActor(
  tx: Prisma.TransactionClient,
  actorId?: string
): Promise<string | null> {
  const hosted=currentHostedActor();
  if(hosted&&actorId!==hosted.id)throw new ForbiddenException("Actor attribution must match the authenticated identity.");
  if (!actorId) return null;

  const actor = await tx.user.findFirst({
    where: { id: actorId, status: "ACTIVE", archivedAt: null },
    select: { id: true }
  });

  if (!actor) {
    throw new BadRequestException("The selected operator is not an active team member.");
  }

  return actor.id;
}

export async function writeAudit(
  tx: Prisma.TransactionClient,
  input: {
    actorId: string | null;
    action: string;
    entityType: string;
    entityId: string;
    diff: Prisma.InputJsonValue;
  }
) {
  await tx.auditLog.create({
    data: {
      actorId: input.actorId,
      createdById: input.actorId,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId,
      diff: input.diff
    }
  });
}

export function dateOrNull(value?: string | null): Date | null {
  return value ? new Date(value) : null;
}
