import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import type { Prisma } from "@plpde/database";
import { DatabaseService } from "../../database/database.module.js";
import { writeAudit } from "../lead-management/shared.js";
import { BoqService } from "./boq.service.js";
import { decimalText } from "./boq-helpers.js";
import type { CategoryDto, ProductDto, RecordVersionDto, SupplierDto, SupplierContactDto, UpdateProductDto, UpdateSupplierContactDto, UpdateSupplierDto } from "./catalog.dto.js";

function required(value: string, field: string) {
  const clean = value.trim();
  if (!clean) throw new BadRequestException(field + " is required.");
  return clean;
}

export function productIdentity(brand: string | null, partNo: string) {
  const normalizedBrand = (brand ?? "").trim().toLowerCase();
  const normalizedPart = required(partNo, "Part number").toLowerCase();
  const separator = String.fromCharCode(31);
  if (normalizedBrand.includes(separator) || normalizedPart.includes(separator)) throw new BadRequestException("Invalid product identity.");
  return normalizedBrand + separator + normalizedPart;
}

const productInclude = { unit: { select: { code: true, label: true } }, category: { select: { id: true, label: true } }, defaultSupplier: { select: { id: true, name: true, status: true } } } satisfies Prisma.ProductInclude;
type Product = Prisma.ProductGetPayload<{ include: typeof productInclude }>;
const supplierInclude = { contacts: { where: { archivedAt: null }, orderBy: { name: "asc" as const } } } satisfies Prisma.SupplierInclude;
const json = (value: unknown) => JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
function productProjection(product: Product, commercial: boolean) {
  return {
    id: product.id, partNo: product.partNo, description: product.description, brand: product.brand,
    categoryId: product.categoryId, category: product.category, unit: product.unit, defaultSupplierId: product.defaultSupplierId,
    defaultSupplier: product.defaultSupplier, version: product.version, isActive: product.isActive,
    datasheetFileId: product.datasheetFileId, archivedAt: product.archivedAt,
    ...(commercial ? { listBuyingPrice: product.listBuyingPrice?.toString() ?? null, currencyCode: product.currencyCode } : {})
  };
}

@Injectable()
export class CatalogService {
  constructor(private readonly database: DatabaseService, private readonly boq: BoqService) {}

  async list(actorId?: string) {
    const tx = this.database.prisma;
    const access = await this.boq.access(tx, actorId);
    const [products, categories, suppliers, units, currencies] = await Promise.all([
      tx.product.findMany({ where: { archivedAt: null, isActive: true }, include: productInclude, orderBy: [{ brand: "asc" }, { partNo: "asc" }] }),
      tx.productCategory.findMany({ where: { archivedAt: null, isActive: true }, orderBy: { label: "asc" } }),
      tx.supplier.findMany({ where: { archivedAt: null, status: "active" }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
      tx.unit.findMany({ where: { archivedAt: null, isActive: true }, select: { code: true, label: true }, orderBy: { code: "asc" } }),
      tx.currency.findMany({ where: { archivedAt: null, isActive: true }, select: { code: true, name: true }, orderBy: { code: "asc" } })
    ]);
    return { products: products.map((product) => productProjection(product, access.commercial)), categories, suppliers, units, currencies, commercial: access.commercial };
  }

  private async productData(tx: Prisma.TransactionClient, input: ProductDto, commercial: boolean, before?: Product) {
    const brand = input.brand?.trim() || null;
    const partNo = required(input.partNo, "Part number");
    const description = required(input.description, "Description");
    const identityKey = productIdentity(brand, partNo);
    const unitId = await this.boq.unit(tx, input.unit);
    const categoryId = input.categoryId ?? null;
    const defaultSupplierId = input.defaultSupplierId ?? null;
    if (categoryId && !await tx.productCategory.findFirst({ where: { id: categoryId, isActive: true, archivedAt: null } })) throw new BadRequestException("Category is unavailable.");
    if (defaultSupplierId && !await tx.supplier.findFirst({ where: { id: defaultSupplierId, status: "active", archivedAt: null } })) throw new BadRequestException("Supplier is unavailable.");
    if (!commercial && (input.listBuyingPrice !== undefined || input.currencyCode !== undefined)) throw new ForbiddenException("Price changes require the commercial costing context.");
    let listBuyingPrice = before?.listBuyingPrice?.toString() ?? null;
    let currencyCode = before?.currencyCode ?? null;
    if (input.listBuyingPrice !== undefined) listBuyingPrice = input.listBuyingPrice?.trim() ? decimalText(input.listBuyingPrice, "Buying price", true) : null;
    if (input.currencyCode !== undefined) currencyCode = input.currencyCode?.trim().toUpperCase() || null;
    if (listBuyingPrice !== null && !currencyCode) throw new BadRequestException("Select a buying currency.");
    if (currencyCode && !await tx.currency.findFirst({ where: { code: currencyCode, archivedAt: null, isActive: true } })) throw new BadRequestException("Currency is unavailable.");
    return { brand, partNo, identityKey, description, unitId, categoryId, defaultSupplierId, listBuyingPrice, currencyCode };
  }

  async createProduct(input: ProductDto, actorId?: string) {
    return this.database.prisma.$transaction(async (tx) => {
      const access = await this.boq.access(tx, actorId);
      const data = await this.productData(tx, input, access.commercial);
      const created = await tx.product.createMany({ data: [{ ...data, createdById: access.actor, updatedById: access.actor }], skipDuplicates: true });
      if (!created.count) throw new ConflictException("This brand and part number already exists, including archived products.");
      const row = await tx.product.findUniqueOrThrow({ where: { identityKey: data.identityKey }, include: productInclude });
      await writeAudit(tx, { actorId: access.actor, action: "catalog.product.created", entityType: "product", entityId: row.id, diff: json(productProjection(row, true)) });
      return productProjection(row, access.commercial);
    });
  }

  async updateProduct(id: string, input: UpdateProductDto, actorId?: string) {
    try {
      return await this.database.prisma.$transaction(async (tx) => {
        const access = await this.boq.access(tx, actorId);
        const before = await tx.product.findFirst({ where: { id, archivedAt: null, isActive: true }, include: productInclude });
        if (!before) throw new NotFoundException("Product not found.");
        const data = await this.productData(tx, input, access.commercial, before);
        const result = await tx.product.updateMany({ where: { id, version: input.version, archivedAt: null }, data: { ...data, updatedById: access.actor, version: { increment: 1 } } });
        if (!result.count) throw new ConflictException("Product changed. Reload before saving.");
        const row = await tx.product.findUniqueOrThrow({ where: { id }, include: productInclude });
        await writeAudit(tx, { actorId: access.actor, action: "catalog.product.updated", entityType: "product", entityId: id, diff: json({ before: productProjection(before, true), after: productProjection(row, true) }) });
        return productProjection(row, access.commercial);
      });
    } catch (error) {
      if (error && typeof error === "object" && "code" in error && error.code === "P2002") throw new ConflictException("This brand and part number already exists.");
      throw error;
    }
  }

  async archiveProduct(id: string, input: RecordVersionDto, actorId?: string) {
    return this.database.prisma.$transaction(async (tx) => {
      const access = await this.boq.access(tx, actorId);
      const changed = await tx.product.updateMany({ where: { id, version: input.version, archivedAt: null }, data: { archivedAt: new Date(), isActive: false, updatedById: access.actor, version: { increment: 1 } } });
      if (!changed.count) throw new ConflictException("Product missing or changed.");
      await writeAudit(tx, { actorId: access.actor, action: "catalog.product.archived", entityType: "product", entityId: id, diff: { archived: true } });
      return { archived: true };
    });
  }

  async category(input: CategoryDto, actorId?: string) {
    return this.database.prisma.$transaction(async (tx) => {
      const access = await this.boq.access(tx, actorId);
      const key = required(input.key, "Category key").toLowerCase();
      const label = required(input.label, "Category label");
      const result = await tx.productCategory.createMany({ data: [{ key, label, createdById: access.actor, updatedById: access.actor }], skipDuplicates: true });
      if (!result.count) throw new ConflictException("Category key already exists.");
      const row = await tx.productCategory.findUniqueOrThrow({ where: { key } });
      await writeAudit(tx, { actorId: access.actor, action: "catalog.category.created", entityType: "product_category", entityId: row.id, diff: json(row) });
      return row;
    });
  }

  async suppliers(actorId?: string) {
    await this.boq.access(this.database.prisma, actorId);
    return this.database.prisma.supplier.findMany({ where: { archivedAt: null }, include: supplierInclude, orderBy: { name: "asc" } });
  }

  private supplierData(input: SupplierDto) {
    const name = required(input.name, "Supplier name");
    return { name, normalizedName: name.toLowerCase().replace(/\s+/g, " "), brands: [...new Set(input.brands.map((brand) => brand.trim()).filter(Boolean))], paymentTerms: input.paymentTerms ?? null, leadTimeDays: input.leadTimeDays ?? null, notes: input.notes ?? null };
  }

  async createSupplier(input: SupplierDto, actorId?: string) {
    return this.database.prisma.$transaction(async (tx) => {
      const access = await this.boq.access(tx, actorId);
      const row = await tx.supplier.create({ data: { ...this.supplierData(input), createdById: access.actor, updatedById: access.actor }, include: supplierInclude });
      await writeAudit(tx, { actorId: access.actor, action: "supplier.created", entityType: "supplier", entityId: row.id, diff: json(row) });
      return row;
    });
  }

  private async claimSupplier(tx: Prisma.TransactionClient, id: string, version: number, actor: string | null) {
    const changed = await tx.supplier.updateMany({ where: { id, version, archivedAt: null }, data: { updatedById: actor, version: { increment: 1 } } });
    if (!changed.count) throw new ConflictException("Supplier missing or changed. Reload before saving.");
  }

  async updateSupplier(id: string, input: UpdateSupplierDto, actorId?: string) {
    return this.database.prisma.$transaction(async (tx) => {
      const access = await this.boq.access(tx, actorId);
      await this.claimSupplier(tx, id, input.version, access.actor);
      const row = await tx.supplier.update({ where: { id }, data: this.supplierData(input), include: supplierInclude });
      await writeAudit(tx, { actorId: access.actor, action: "supplier.updated", entityType: "supplier", entityId: id, diff: json(row) });
      return row;
    });
  }

  async archiveSupplier(id: string, input: RecordVersionDto, actorId?: string) {
    return this.database.prisma.$transaction(async (tx) => {
      const access = await this.boq.access(tx, actorId);
      await this.claimSupplier(tx, id, input.version, access.actor);
      await tx.supplier.update({ where: { id }, data: { status: "archived", archivedAt: new Date() } });
      // Keep referenced supplier IDs and historical RFQs intact.
      await writeAudit(tx, { actorId: access.actor, action: "supplier.archived", entityType: "supplier", entityId: id, diff: { archived: true } });
      return { archived: true };
    });
  }

  async contact(id: string, input: SupplierContactDto | UpdateSupplierContactDto, actorId?: string, contactId?: string) {
    return this.database.prisma.$transaction(async (tx) => {
      const access = await this.boq.access(tx, actorId);
      await this.claimSupplier(tx, id, input.version, access.actor);
      const data = { name: required(input.name, "Contact name"), roleTitle: input.roleTitle ?? null, email: input.email ?? null, phone: input.phone ?? null, isPrimary: input.isPrimary, updatedById: access.actor };
      if (input.isPrimary) await tx.supplierContact.updateMany({ where: { supplierId: id, isPrimary: true, archivedAt: null, ...(contactId ? { id: { not: contactId } } : {}) }, data: { isPrimary: false, version: { increment: 1 }, updatedById: access.actor } });
      let row;
      if (contactId && "contactVersion" in input) {
        const changed = await tx.supplierContact.updateMany({ where: { id: contactId, supplierId: id, version: input.contactVersion, archivedAt: null }, data: { ...data, version: { increment: 1 } } });
        if (!changed.count) throw new ConflictException("Contact missing or changed.");
        row = await tx.supplierContact.findUniqueOrThrow({ where: { id: contactId } });
      } else {
        row = await tx.supplierContact.create({ data: { ...data, supplierId: id, createdById: access.actor } });
      }
      await writeAudit(tx, { actorId: access.actor, action: "supplier.contact.saved", entityType: "supplier_contact", entityId: row.id, diff: json(row) });
      return tx.supplier.findUniqueOrThrow({ where: { id }, include: supplierInclude });
    });
  }
}
