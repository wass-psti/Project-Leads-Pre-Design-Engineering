import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException
} from "@nestjs/common";
import { normalizeName, similarityRatio } from "@plpde/domain";
import type { Prisma } from "@plpde/database";
import { DatabaseService } from "../../database/database.module.js";
import {
  ClientDuplicateCheckDto,
  CreateClientDto,
  CreateContactDto,
  CreateSiteDto,
  ListClientsQueryDto,
  MergeClientsDto,
  UpdateClientDto,
  UpdateContactDto,
  UpdateSiteDto
} from "./dto.js";
import { resolveActor, writeAudit } from "./shared.js";

const duplicateThreshold = 0.9;
const amountScale = 10_000n;

function toScaledAmount(value: string) {
  const raw = value.trim();
  const negative = raw.startsWith("-");
  const normalized = negative ? raw.slice(1) : raw;
  const [wholePart = "0", fractionPart = ""] = normalized.split(".");
  const whole = BigInt(wholePart || "0");
  const fraction = BigInt((fractionPart + "0000").slice(0, 4));
  const amount = whole * amountScale + fraction;
  return negative ? -amount : amount;
}

function formatScaledAmount(value: bigint) {
  const negative = value < 0n;
  const absolute = negative ? -value : value;
  const whole = absolute / amountScale;
  const fraction = String(absolute % amountScale).padStart(4, "0");
  return `${negative ? "-" : ""}${whole}.${fraction}`;
}

function valueWinRate(won: bigint, quoted: bigint) {
  if (quoted === 0n) return 0;
  const hundredths = (won * 10_000n + quoted / 2n) / quoted;
  return Number(hundredths) / 100;
}

@Injectable()
export class ClientsService {
  constructor(private readonly database: DatabaseService) {}

  async list(query: ListClientsQueryDto) {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 25;
    const search = query.q?.trim();
    const where = {
      archivedAt: null,
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: "insensitive" as const } },
              { normalizedName: { contains: normalizeName(search), mode: "insensitive" as const } },
              { industry: { contains: search, mode: "insensitive" as const } },
              { address: { contains: search, mode: "insensitive" as const } },
              { notes: { contains: search, mode: "insensitive" as const } }
            ]
          }
        : {})
    };

    const [items, total] = await Promise.all([
      this.database.prisma.client.findMany({
        where,
        orderBy: [{ name: "asc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          preferredCurrency: { select: { code: true, name: true } },
          _count: {
            select: {
              contacts: { where: { archivedAt: null } },
              sites: { where: { archivedAt: null } },
              leads: { where: { archivedAt: null } }
            }
          }
        }
      }),
      this.database.prisma.client.count({ where })
    ]);

    return { items, page, pageSize, total };
  }

  async checkDuplicates(input: ClientDuplicateCheckDto) {
    const normalizedName = normalizeName(input.name);
    if (!normalizedName) {
      throw new BadRequestException({ message: "Enter a client name to check for duplicates.", field: "name" });
    }

    const candidates = await this.database.prisma.client.findMany({
      where: {
        archivedAt: null,
        ...(input.excludeClientId ? { id: { not: input.excludeClientId } } : {})
      },
      select: { id: true, name: true, normalizedName: true, industry: true },
      orderBy: { updatedAt: "desc" }
    });

    const duplicates = candidates
      .map((client) => ({
        id: client.id,
        name: client.name,
        industry: client.industry,
        similarity: similarityRatio(normalizedName, client.normalizedName)
      }))
      .filter((client) => client.similarity >= duplicateThreshold)
      .sort((left, right) => right.similarity - left.similarity)
      .slice(0, 5);

    return {
      threshold: duplicateThreshold,
      duplicates: duplicates.map((client) => ({
        ...client,
        similarityPercent: Math.round(client.similarity * 100)
      }))
    };
  }

  async create(input: CreateClientDto, actorId?: string) {
    const normalizedName = normalizeName(input.name);
    if (!normalizedName) {
      throw new BadRequestException({ message: "Enter a valid client name.", field: "name" });
    }

    return this.database.prisma.$transaction(async (tx) => {
      const actor = await resolveActor(tx, actorId);
      if (input.preferredCurrencyCode) {
        const currency = await tx.currency.findFirst({
          where: { code: input.preferredCurrencyCode.toUpperCase(), isActive: true, archivedAt: null }
        });
        if (!currency) {
          throw new BadRequestException("Select an active supported currency.");
        }
      }

      const client = await tx.client.create({
        data: {
          name: input.name.trim(),
          normalizedName,
          industry: input.industry?.trim() || null,
          address: input.address?.trim() || null,
          notes: input.notes?.trim() || null,
          preferredCurrencyCode: input.preferredCurrencyCode?.toUpperCase() || null,
          preferredLanguage: input.preferredLanguage?.trim() || null,
          createdById: actor,
          updatedById: actor
        }
      });

      await writeAudit(tx, {
        actorId: actor,
        action: "client.created",
        entityType: "client",
        entityId: client.id,
        diff: { after: { name: client.name, normalizedName } }
      });

      return client;
    });
  }

  async getById(id: string) {
    const client = await this.database.prisma.client.findFirst({
      where: { id, archivedAt: null },
      include: {
        preferredCurrency: { select: { code: true, name: true, minorUnit: true } },
        contacts: {
          where: { archivedAt: null },
          orderBy: [{ isPrimary: "desc" }, { name: "asc" }]
        },
        sites: { where: { archivedAt: null }, orderBy: { name: "asc" } },
        leads: {
          where: { archivedAt: null },
          orderBy: { updatedAt: "desc" },
          include: {
            stage: { select: { key: true, label: true, color: true } },
            type: { select: { key: true, label: true } },
            source: { select: { key: true, label: true } },
            assignees: {
              where: { archivedAt: null },
              include: { user: { select: { id: true, name: true, avatarUrl: true } } }
            },
            quotes: {
              where: { archivedAt: null },
              select: {
                id: true, quoteNo: true, revision: true, status: true,
                currencyCode: true, grandTotal: true, updatedAt: true
              }
            },
            purchaseOrders: {
              where: { archivedAt: null },
              select: { id: true, poNo: true, poDate: true, amount: true, currencyCode: true, updatedAt: true }
            },
            posts: {
              where: { archivedAt: null },
              orderBy: { createdAt: "desc" },
              take: 1,
              select: { createdAt: true }
            }
          }
        }
      }
    });

    if (!client) throw new NotFoundException("Client not found.");

    const quotes = client.leads.flatMap((lead) => lead.quotes);
    const latestQuotesByNumber = new Map<string, (typeof quotes)[number]>();
    for (const quote of quotes) {
      // Preparing a replacement does not supersede the last issued revision.
      if (quote.status === "DRAFT" || quote.status === "PENDING_APPROVAL") continue;
      const current = latestQuotesByNumber.get(quote.quoteNo);
      if (!current || quote.revision > current.revision) {
        latestQuotesByNumber.set(quote.quoteNo, quote);
      }
    }
    const relevantQuotes = [...latestQuotesByNumber.values()].filter((quote) =>
      ["SENT", "ACCEPTED"].includes(quote.status)
    );
    const acceptedQuotes = relevantQuotes.filter((quote) => quote.status === "ACCEPTED");
    const totalsByCurrency = new Map<string, {
      quoteCount: number;
      acceptedQuoteCount: number;
      quoted: bigint;
      won: bigint;
    }>();
    for (const quote of relevantQuotes) {
      const totals = totalsByCurrency.get(quote.currencyCode) ?? {
        quoteCount: 0,
        acceptedQuoteCount: 0,
        quoted: 0n,
        won: 0n
      };
      const amount = toScaledAmount(quote.grandTotal.toFixed(4));
      totals.quoteCount += 1;
      totals.quoted += amount;
      if (quote.status === "ACCEPTED") {
        totals.acceptedQuoteCount += 1;
        totals.won += amount;
      }
      totalsByCurrency.set(quote.currencyCode, totals);
    }
    const quoteValuesByCurrency = [...totalsByCurrency.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([currencyCode, totals]) => ({
        currencyCode,
        quoteCount: totals.quoteCount,
        acceptedQuoteCount: totals.acceptedQuoteCount,
        quotedValue: formatScaledAmount(totals.quoted),
        wonValue: formatScaledAmount(totals.won),
        quoteWinRateValue: valueWinRate(totals.won, totals.quoted)
      }));
    const singleCurrencyTotals = quoteValuesByCurrency.length === 1 ? quoteValuesByCurrency[0] : null;

    const interactionDates = client.leads.flatMap((lead) => [
      lead.updatedAt,
      ...lead.posts.map((post) => post.createdAt),
      ...lead.quotes.map((quote) => quote.updatedAt),
      ...lead.purchaseOrders.map((purchaseOrder) => purchaseOrder.updatedAt)
    ]);
    const lastInteractionAt = interactionDates.length
      ? new Date(Math.max(...interactionDates.map((date) => date.getTime())))
      : null;

    return {
      ...client,
      metrics: {
        leadCount: client.leads.length,
        quoteCount: relevantQuotes.length,
        acceptedQuoteCount: acceptedQuotes.length,
        quoteWinRateCount: relevantQuotes.length
          ? Math.round((acceptedQuotes.length / relevantQuotes.length) * 10000) / 100
          : 0,
        quoteWinRateValue: quoteValuesByCurrency.length > 1
          ? null
          : singleCurrencyTotals?.quoteWinRateValue ?? 0,
        quotedValue: quoteValuesByCurrency.length > 1
          ? null
          : singleCurrencyTotals?.quotedValue ?? "0.0000",
        wonValue: quoteValuesByCurrency.length > 1
          ? null
          : singleCurrencyTotals?.wonValue ?? "0.0000",
        quoteValuesByCurrency,
        lastInteractionAt
      }
    };
  }

  async update(id: string, input: UpdateClientDto, actorId?: string) {
    return this.database.prisma.$transaction(async (tx) => {
      const actor = await resolveActor(tx, actorId);
      const before = await tx.client.findFirst({ where: { id, archivedAt: null } });
      if (!before) throw new NotFoundException("Client not found.");

      const data = {
        ...(input.name !== undefined
          ? { name: input.name.trim(), normalizedName: normalizeName(input.name) }
          : {}),
        ...(input.industry !== undefined ? { industry: input.industry?.trim() || null } : {}),
        ...(input.address !== undefined ? { address: input.address?.trim() || null } : {}),
        ...(input.notes !== undefined ? { notes: input.notes?.trim() || null } : {}),
        ...(input.preferredCurrencyCode !== undefined
          ? { preferredCurrencyCode: input.preferredCurrencyCode?.toUpperCase() || null }
          : {}),
        ...(input.preferredLanguage !== undefined
          ? { preferredLanguage: input.preferredLanguage?.trim() || null }
          : {}),
        updatedById: actor,
        version: { increment: 1 }
      };

      if (input.preferredCurrencyCode) {
        const currency = await tx.currency.findFirst({
          where: { code: input.preferredCurrencyCode.toUpperCase(), isActive: true, archivedAt: null }
        });
        if (!currency) throw new BadRequestException("Select an active supported currency.");
      }

      const result = await tx.client.updateMany({
        where: { id, version: input.version, archivedAt: null },
        data
      });

      if (result.count !== 1) {
        const current = await tx.client.findUnique({ where: { id }, select: { version: true } });
        if (!current) throw new NotFoundException("Client not found.");
        throw new ConflictException({
          message: "Someone else changed this client. Review the current record, then save again.",
          currentVersion: current.version
        });
      }

      const updated = await tx.client.findUniqueOrThrow({ where: { id } });
      await writeAudit(tx, {
        actorId: actor,
        action: "client.updated",
        entityType: "client",
        entityId: id,
        diff: { before: { name: before.name, industry: before.industry, address: before.address }, after: { name: updated.name, industry: updated.industry, address: updated.address } }
      });
      return updated;
    });
  }

  async archive(id: string, actorId?: string) {
    return this.database.prisma.$transaction(async (tx) => {
      const actor = await resolveActor(tx, actorId);
      const client = await tx.client.findFirst({ where: { id, archivedAt: null } });
      if (!client) throw new NotFoundException("Client not found.");

      const activeLeadCount = await tx.lead.count({ where: { clientId: id, archivedAt: null } });
      if (activeLeadCount > 0) {
        throw new ConflictException({
          message: "This client still has active leads. Move or close those leads before archiving the client.",
          activeLeadCount
        });
      }

      await tx.client.update({
        where: { id },
        data: { archivedAt: new Date(), updatedById: actor, version: { increment: 1 } }
      });
      await writeAudit(tx, {
        actorId: actor,
        action: "client.archived",
        entityType: "client",
        entityId: id,
        diff: { before: { name: client.name }, archivedAt: new Date().toISOString() }
      });
      return { id, archived: true };
    });
  }

  async createContact(clientId: string, input: CreateContactDto, actorId?: string) {
    return this.database.prisma.$transaction(async (tx) => {
      const actor = await resolveActor(tx, actorId);
      await this.requireClient(tx, clientId);
      if (input.isPrimary) {
        await tx.contact.updateMany({
          where: { clientId, archivedAt: null },
          data: { isPrimary: false, version: { increment: 1 } }
        });
      }
      const contact = await tx.contact.create({
        data: { ...input, clientId, createdById: actor, updatedById: actor }
      });
      await writeAudit(tx, {
        actorId: actor, action: "client.contact.created", entityType: "contact",
        entityId: contact.id, diff: { clientId, after: { name: contact.name, email: contact.email } }
      });
      return contact;
    });
  }

  async updateContact(clientId: string, contactId: string, input: UpdateContactDto, actorId?: string) {
    return this.database.prisma.$transaction(async (tx) => {
      const actor = await resolveActor(tx, actorId);
      const contact = await tx.contact.findFirst({ where: { id: contactId, clientId, archivedAt: null } });
      if (!contact) throw new NotFoundException("Contact not found.");
      const result = await tx.contact.updateMany({
        where: { id: contactId, clientId, version: input.version, archivedAt: null },
        data: {
          name: input.name.trim(),
          roleTitle: input.roleTitle?.trim() || null,
          email: input.email?.trim() || null,
          phone: input.phone?.trim() || null,
          preferredLanguage: input.preferredLanguage?.trim() || null,
          isPrimary: input.isPrimary ?? false,
          updatedById: actor,
          version: { increment: 1 }
        }
      });
      if (!result.count) throw new ConflictException("Someone else changed this contact. Reload it before saving.");
      if (input.isPrimary) {
        await tx.contact.updateMany({
          where: { clientId, id: { not: contactId }, archivedAt: null },
          data: { isPrimary: false, version: { increment: 1 } }
        });
      }
      const updated = await tx.contact.findUniqueOrThrow({ where: { id: contactId } });
      await writeAudit(tx, {
        actorId: actor, action: "client.contact.updated", entityType: "contact",
        entityId: contactId, diff: { before: { name: contact.name }, after: { name: updated.name } }
      });
      return updated;
    });
  }

  async archiveContact(clientId: string, contactId: string, actorId?: string) {
    return this.archiveChild("contact", clientId, contactId, actorId);
  }

  async createSite(clientId: string, input: CreateSiteDto, actorId?: string) {
    return this.database.prisma.$transaction(async (tx) => {
      const actor = await resolveActor(tx, actorId);
      await this.requireClient(tx, clientId);
      const site = await tx.site.create({
        data: {
          clientId, name: input.name.trim(), address: input.address.trim(),
          latitude: input.latitude ?? null, longitude: input.longitude ?? null,
          createdById: actor, updatedById: actor
        }
      });
      await writeAudit(tx, {
        actorId: actor, action: "client.site.created", entityType: "site",
        entityId: site.id, diff: { clientId, after: { name: site.name, address: site.address } }
      });
      return site;
    });
  }

  async updateSite(clientId: string, siteId: string, input: UpdateSiteDto, actorId?: string) {
    return this.database.prisma.$transaction(async (tx) => {
      const actor = await resolveActor(tx, actorId);
      const site = await tx.site.findFirst({ where: { id: siteId, clientId, archivedAt: null } });
      if (!site) throw new NotFoundException("Site not found.");
      const result = await tx.site.updateMany({
        where: { id: siteId, clientId, version: input.version, archivedAt: null },
        data: {
          name: input.name.trim(),
          address: input.address.trim(),
          ...(input.latitude !== undefined ? { latitude: input.latitude } : {}),
          ...(input.longitude !== undefined ? { longitude: input.longitude } : {}),
          updatedById: actor,
          version: { increment: 1 }
        }
      });
      if (!result.count) throw new ConflictException("Someone else changed this site. Reload it before saving.");
      const updated = await tx.site.findUniqueOrThrow({ where: { id: siteId } });
      await writeAudit(tx, {
        actorId: actor, action: "client.site.updated", entityType: "site",
        entityId: siteId, diff: { before: { name: site.name }, after: { name: updated.name } }
      });
      return updated;
    });
  }

  async archiveSite(clientId: string, siteId: string, actorId?: string) {
    return this.archiveChild("site", clientId, siteId, actorId);
  }

  async merge(sourceId: string, input: MergeClientsDto, actorId?: string) {
    const targetId = input.targetClientId;
    if (sourceId === targetId) throw new BadRequestException("Choose a different client to merge into.");

    return this.database.prisma.$transaction(async (tx) => {
      const actor = await resolveActor(tx, actorId);
      const [source, target] = await Promise.all([
        tx.client.findFirst({ where: { id: sourceId, archivedAt: null } }),
        tx.client.findFirst({ where: { id: targetId, archivedAt: null } })
      ]);
      if (!source || !target) throw new NotFoundException("The source or target client was not found.");
      if (source.version !== input.sourceVersion || target.version !== input.targetVersion) {
        throw new ConflictException({
          message: "One of these client records changed. Reload both clients before merging.",
          sourceVersion: source.version,
          targetVersion: target.version
        });
      }

      const [leadsMoved, contactsMoved, sitesMoved] = await Promise.all([
        tx.lead.updateMany({ where: { clientId: sourceId }, data: { clientId: targetId, version: { increment: 1 } } }),
        tx.contact.updateMany({ where: { clientId: sourceId }, data: { clientId: targetId, version: { increment: 1 } } }),
        tx.site.updateMany({ where: { clientId: sourceId }, data: { clientId: targetId, version: { increment: 1 } } })
      ]);

      const mergedNotes = [target.notes, source.notes]
        .filter((value): value is string => Boolean(value?.trim()))
        .filter((value, index, values) => values.indexOf(value) === index)
        .join("\n\n");
      const targetUpdate = await tx.client.updateMany({
        where: { id: targetId, version: input.targetVersion, archivedAt: null },
        data: {
          industry: target.industry || source.industry,
          address: target.address || source.address,
          notes: mergedNotes || null,
          preferredCurrencyCode: target.preferredCurrencyCode || source.preferredCurrencyCode,
          preferredLanguage: target.preferredLanguage || source.preferredLanguage,
          updatedById: actor,
          version: { increment: 1 }
        }
      });
      if (targetUpdate.count !== 1) {
        throw new ConflictException("The target client changed during the merge. Reload both records and try again.");
      }

      const sourceUpdate = await tx.client.updateMany({
        where: { id: sourceId, version: input.sourceVersion, archivedAt: null },
        data: { archivedAt: new Date(), updatedById: actor, version: { increment: 1 } }
      });
      if (sourceUpdate.count !== 1) {
        throw new ConflictException("The source client changed during the merge. Reload both records and try again.");
      }

      const moved = {
        leads: leadsMoved.count,
        contacts: contactsMoved.count,
        sites: sitesMoved.count
      };
      await writeAudit(tx, {
        actorId: actor,
        action: "client.merged",
        entityType: "client",
        entityId: targetId,
        diff: { sourceClientId: sourceId, sourceName: source.name, targetName: target.name, moved }
      });
      await writeAudit(tx, {
        actorId: actor,
        action: "client.merged_into",
        entityType: "client",
        entityId: sourceId,
        diff: { targetClientId: targetId, targetName: target.name, moved }
      });

      return { targetClientId: targetId, archivedSourceClientId: sourceId, moved };
    });
  }

  private async requireClient(tx: Prisma.TransactionClient, clientId: string) {
    const client = await tx.client.findFirst({ where: { id: clientId, archivedAt: null }, select: { id: true } });
    if (!client) throw new NotFoundException("Client not found.");
    return client;
  }

  private async archiveChild(
    kind: "contact" | "site",
    clientId: string,
    childId: string,
    actorId?: string
  ) {
    return this.database.prisma.$transaction(async (tx) => {
      const actor = await resolveActor(tx, actorId);
      if (kind === "contact") {
        const child = await tx.contact.findFirst({ where: { id: childId, clientId, archivedAt: null } });
        if (!child) throw new NotFoundException("Contact not found.");
        await tx.contact.update({ where: { id: childId }, data: { archivedAt: new Date(), updatedById: actor, version: { increment: 1 } } });
      } else {
        const child = await tx.site.findFirst({ where: { id: childId, clientId, archivedAt: null } });
        if (!child) throw new NotFoundException("Site not found.");
        await tx.site.update({ where: { id: childId }, data: { archivedAt: new Date(), updatedById: actor, version: { increment: 1 } } });
      }
      await writeAudit(tx, {
        actorId: actor,
        action: `client.${kind}.archived`,
        entityType: kind,
        entityId: childId,
        diff: { clientId, archivedAt: new Date().toISOString() }
      });
      return { id: childId, archived: true };
    });
  }
}
