import { createHash, randomUUID } from "node:crypto";
import { BadRequestException, Injectable, Logger, NotFoundException } from "@nestjs/common";
import { DatabaseService } from "../../database/database.module.js";
import type { Prisma } from "@plpde/database";
import { resolveActor, writeAudit } from "../lead-management/shared.js";
import { PhotoScanner } from "./photo-scanner.js";
import { SitePhotoStorage } from "./site-photo-storage.js";

export const photoLimit = 5 * 1024 * 1024;
export type PhotoUpload = { originalname: string; mimetype: string; buffer: Buffer; size: number };
export function validatePhoto(file?: PhotoUpload) {
  if (!file || !Buffer.isBuffer(file.buffer) || file.buffer.length < 12 || file.buffer.length > photoLimit || file.buffer.length !== file.size) throw new BadRequestException("Select a photo up to 5 MB.");
  const bytes = file.buffer;
  const png = bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
  const jpeg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  const webp = bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP";
  const mimeType = png ? "image/png" : jpeg ? "image/jpeg" : webp ? "image/webp" : null;
  if (!mimeType || mimeType !== file.mimetype) throw new BadRequestException("Choose a JPEG, PNG or WebP photo with a matching file type.");
  const originalName = [...file.originalname.replace(/[\\/]/g, "_")].filter((character) => character.charCodeAt(0) >= 32 && character.charCodeAt(0) !== 127).join("").trim().slice(0, 255);
  if (!originalName) throw new BadRequestException("Photo filename is required.");
  return { bytes, mimeType, originalName, checksum: createHash("sha256").update(bytes).digest("hex") };
}

const ownerType = "site_visit";
const includeFile = { file: { select: { id: true, originalName: true, mimeType: true, sizeBytes: true, checksum: true, status: true, scannedAt: true, storageKey: true, uploadedById: true } } } satisfies Prisma.AttachmentInclude;
type PhotoRecord = Prisma.AttachmentGetPayload<{ include: typeof includeFile }>;
function metadata(attachment: PhotoRecord) {
  const file = attachment.file;
  return { id: attachment.id, fileId: file.id, originalName: file.originalName, mimeType: file.mimeType, sizeBytes: Number(file.sizeBytes), checksum: file.checksum, status: file.status, scannedAt: file.scannedAt, uploadedById: file.uploadedById, createdAt: attachment.createdAt };
}

@Injectable()
export class SitePhotosService {
  private readonly logger = new Logger(SitePhotosService.name);
  constructor(private readonly database: DatabaseService, private readonly storage: SitePhotoStorage, private readonly scanner: PhotoScanner) {}

  private async requireVisit(tx: Prisma.TransactionClient, leadId: string, visitId: string) {
    const visit = await tx.siteVisit.findFirst({ where: { id: visitId, leadId, archivedAt: null, lead: { archivedAt: null } }, select: { id: true } });
    if (!visit) throw new NotFoundException("Site visit not found.");
  }

  private photoWhere(visitId: string) {
    return { ownerType, ownerId: visitId, kind: "PHOTO" as const, archivedAt: null, file: { archivedAt: null, status: "READY" as const, scannedAt: { not: null } } };
  }

  async list(leadId: string, visitId: string) {
    await this.requireVisit(this.database.prisma, leadId, visitId);
    const photos = await this.database.prisma.attachment.findMany({ where: this.photoWhere(visitId), include: includeFile, orderBy: { createdAt: "asc" } });
    return photos.map(metadata);
  }

  async upload(leadId: string, visitId: string, upload: PhotoUpload | undefined, actorId?: string) {
    const photo = validatePhoto(upload);
    await this.requireVisit(this.database.prisma, leadId, visitId);
    await resolveActor(this.database.prisma, actorId);
    await this.scanner.scan(photo.bytes);
    const scannedAt = new Date();
    const key = "site-visits/" + leadId + "/" + visitId + "/" + randomUUID();
    await this.storage.put(key, photo.bytes, photo.mimeType);
    try {
      return await this.database.prisma.$transaction(async (tx) => {
        await this.requireVisit(tx, leadId, visitId);
        const actor = await resolveActor(tx, actorId);
        const file = await tx.storedFile.create({ data: { storageKey: key, originalName: photo.originalName, mimeType: photo.mimeType, sizeBytes: BigInt(photo.bytes.length), checksum: photo.checksum, status: "READY", scannedAt, uploadedById: actor, createdById: actor, updatedById: actor } });
        const attachment = await tx.attachment.create({ data: { ownerType, ownerId: visitId, fileId: file.id, kind: "PHOTO", uploadedById: actor, createdById: actor, updatedById: actor }, include: includeFile });
        await writeAudit(tx, { actorId: actor, action: "engineering.visit.photo.uploaded", entityType: ownerType, entityId: visitId, diff: { attachmentId: attachment.id, fileId: file.id, checksum: photo.checksum, sizeBytes: photo.bytes.length } });
        return metadata(attachment);
      });
    } catch (error) {
      try {
        // Do not delete an object if the transaction committed but the response was lost.
        const persisted = await this.database.prisma.storedFile.findUnique({ where: { storageKey: key }, select: { id: true } });
        if (!persisted) await this.storage.remove(key);
      } catch {
        this.logger.error("Photo upload reconciliation required for object " + key);
      }
      throw error;
    }
  }

  async download(leadId: string, visitId: string, attachmentId: string) {
    await this.requireVisit(this.database.prisma, leadId, visitId);
    const photo = await this.database.prisma.attachment.findFirst({ where: { ...this.photoWhere(visitId), id: attachmentId }, include: includeFile });
    if (!photo) throw new NotFoundException("Photo not found.");
    return { url: this.storage.downloadUrl(photo.file.storageKey, photo.file.originalName), expiresInSeconds: 300 };
  }
}
