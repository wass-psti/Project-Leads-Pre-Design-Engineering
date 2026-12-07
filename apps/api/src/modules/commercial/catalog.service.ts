import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import type { Prisma } from "@plpde/database";
import { DatabaseService } from "../../database/database.module.js";
import { writeAudit } from "../lead-management/shared.js";
import { BoqService } from "./boq.service.js";
import { decimalText, parseClipboard } from "./boq-helpers.js";
import type { CatalogImportDto, SupplierProductDto, UpdateCategoryDto, ReassignSupplierDto, CategoryDto, ProductDto, RecordVersionDto, SupplierDto, SupplierContactDto, UpdateProductDto, UpdateSupplierContactDto, UpdateSupplierDto } from "./catalog.dto.js";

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

const productInclude = { unit: { select: { code: true, label: true } }, category: { select: { id: true, label: true } }, defaultSupplier: { select: { id: true, name: true, status: true } }, datasheetFile: { select: { originalName: true, status: true, scannedAt: true, archivedAt: true } } } satisfies Prisma.ProductInclude;
type Product = Prisma.ProductGetPayload<{ include: typeof productInclude }>;
const supplierInclude = { contacts: { where: { archivedAt: null }, orderBy: { name: "asc" as const } } } satisfies Prisma.SupplierInclude;
const json = (value: unknown) => JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
function productProjection(product: Product, commercial: boolean) {
  return {
    id: product.id, partNo: product.partNo, description: product.description, brand: product.brand,
    categoryId: product.categoryId, category: product.category, unit: product.unit, defaultSupplierId: product.defaultSupplierId,
    defaultSupplier: product.defaultSupplier, version: product.version, isActive: product.isActive,
    datasheetFileId: product.datasheetFileId, datasheetName: product.datasheetFile?.status==="READY"&&product.datasheetFile.scannedAt&&!product.datasheetFile.archivedAt?product.datasheetFile.originalName:null, archivedAt: product.archivedAt,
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
    if (categoryId && categoryId!==before?.categoryId && !await tx.productCategory.findFirst({ where: { id: categoryId, isActive: true, archivedAt: null } })) throw new BadRequestException("Category is unavailable.");
    if (defaultSupplierId && defaultSupplierId!==before?.defaultSupplierId && !await tx.supplier.findFirst({ where: { id: defaultSupplierId, status: "active", archivedAt: null } })) throw new BadRequestException("Supplier is unavailable.");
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
    return { name, ...(input.status?{status:input.status}:{}), normalizedName: name.toLowerCase().replace(/\s+/g, " "), brands: [...new Set(input.brands.map((brand) => brand.trim()).filter(Boolean))], paymentTerms: input.paymentTerms ?? null, leadTimeDays: input.leadTimeDays ?? null, notes: input.notes ?? null };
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

  private async importData(tx: Prisma.TransactionClient, input: CatalogImportDto, commercial: boolean) {
    const fields = ["partNo", "brand", "description", "unit", "listBuyingPrice", "currencyCode"];
    const indexes = Object.values(input.mapping);
    if (Object.keys(input.mapping).some((key) => !fields.includes(key)) || indexes.some((index) => !Number.isInteger(index) || index < 0 || index >= 80) || new Set(indexes).size !== indexes.length || ["partNo","description","unit"].some((key) => !Object.hasOwn(input.mapping,key))) throw new BadRequestException("Map part number, description and unit to distinct columns.");
    const rows = parseClipboard(input.text).slice(input.hasHeader ? 1 : 0);
    if (!rows.length || rows.length > 200) throw new BadRequestException("Paste 1 to 200 data rows.");
    const results = [];
    const seen = new Set<string>();
    for (const [index,row] of rows.entries()) {
      const values: Record<string,string> = {};
      for (const [key,column] of Object.entries(input.mapping)) {
        const value = row[column];
        if (value === undefined) throw new BadRequestException("Row " + (index+1) + " is missing a mapped column.");
        values[key] = value;
      }
      if ((values.partNo?.length ?? 0)>100 || (values.brand?.length ?? 0)>120 || (values.description?.length ?? 0)>10000) throw new BadRequestException("Catalog row exceeds field limits.");
      const data = await this.productData(tx, { partNo: values.partNo ?? "", description: values.description ?? "", unit: values.unit ?? "", brand: values.brand ?? null,
        ...(values.listBuyingPrice !== undefined ? { listBuyingPrice: values.listBuyingPrice } : {}),
        ...(values.currencyCode !== undefined ? { currencyCode: values.currencyCode } : {}) }, commercial);
      if (seen.has(data.identityKey) || await tx.product.findUnique({where:{identityKey:data.identityKey}})) throw new ConflictException("Duplicate catalog identity on data row " + (index+1) + ".");
      seen.add(data.identityKey);
      results.push(data);
    }
    return results;
  }

  async previewImport(input: CatalogImportDto, actorId?: string) {
    return this.database.prisma.$transaction(async (tx) => {
      const access = await this.boq.access(tx, actorId);
      const rows = await this.importData(tx,input,access.commercial);
      const units = await tx.unit.findMany({where:{id:{in:rows.map((row)=>row.unitId)}},select:{id:true,code:true}});
      const codes = new Map(units.map((unit)=>[unit.id,unit.code]));
      return { count: rows.length, rows: rows.map((row)=>({partNo:row.partNo,brand:row.brand,description:row.description,unit:codes.get(row.unitId),...(access.commercial?{listBuyingPrice:row.listBuyingPrice,currencyCode:row.currencyCode}:{})})) };
    });
  }

  async importProducts(input: CatalogImportDto, actorId?: string) {
    return this.database.prisma.$transaction(async (tx) => {
      const access = await this.boq.access(tx, actorId);
      const rows = await this.importData(tx,input,access.commercial);
      const result = await tx.product.createMany({data:rows.map((row)=>({...row,createdById:access.actor,updatedById:access.actor})),skipDuplicates:true});
      if (result.count !== rows.length) throw new ConflictException("A catalog identity changed during import; no rows were imported.");
      const saved = await tx.product.findMany({where:{identityKey:{in:rows.map((row)=>row.identityKey)}},include:productInclude});
      for (const row of saved) await writeAudit(tx,{actorId:access.actor,action:"catalog.product.imported",entityType:"product",entityId:row.id,diff:json(productProjection(row,true))});
      return { count: result.count };
    },{timeout:30000});
  }

  async supplierProducts(id: string, actorId?: string) {
    const tx = this.database.prisma;
    const access = await this.boq.access(tx,actorId);
    if (!await tx.supplier.findFirst({where:{id,archivedAt:null}})) throw new NotFoundException("Supplier not found.");
    const rows = await tx.supplierProduct.findMany({where:{supplierId:id,archivedAt:null},include:{product:{select:{id:true,partNo:true,brand:true,description:true}}}});
    return rows.map((row)=>({id:row.id,productId:row.productId,product:row.product,supplierSku:row.supplierSku,leadTimeDays:row.leadTimeDays,version:row.version,...(access.commercial?{lastPrice:row.lastPrice?.toString()??null,currencyCode:row.currencyCode,priceDate:row.priceDate}:{})}));
  }

  async saveSupplierProduct(id: string,input:SupplierProductDto,actorId?:string) {
    return this.database.prisma.$transaction(async(tx)=>{
      const access=await this.boq.access(tx,actorId);
      await this.claimSupplier(tx,id,input.version,access.actor);
      if (!await tx.product.findFirst({where:{id:input.productId,archivedAt:null,isActive:true}})) throw new BadRequestException("Product unavailable.");
      const key={supplierId:id,productId:input.productId};
      const before=await tx.supplierProduct.findUnique({where:{supplierId_productId:key}});
      if (!access.commercial && (input.lastPrice!==undefined||input.currencyCode!==undefined)) throw new ForbiddenException("Price changes require the commercial costing context.");
      const lastPrice=input.lastPrice===undefined?before?.lastPrice?.toString()??null:input.lastPrice?.trim()?decimalText(input.lastPrice,"Supplier price",true):null;
      const currencyCode=input.currencyCode===undefined?before?.currencyCode??null:input.currencyCode?.trim().toUpperCase()||null;
      if (lastPrice!==null&&!currencyCode) throw new BadRequestException("Select a currency.");
      if (currencyCode&&!await tx.currency.findFirst({where:{code:currencyCode,isActive:true,archivedAt:null}})) throw new BadRequestException("Unknown currency.");
      const priceChanged=lastPrice!==(before?.lastPrice?.toString()??null)||currencyCode!==(before?.currencyCode??null);
      const data={supplierSku:input.supplierSku??null,leadTimeDays:input.leadTimeDays??null,lastPrice,currencyCode,priceDate:lastPrice===null?null:priceChanged?new Date():before?.priceDate??null,archivedAt:null,updatedById:access.actor};
      const row=await tx.supplierProduct.upsert({where:{supplierId_productId:key},create:{...key,...data,createdById:access.actor},update:{...data,version:{increment:1}}});
      await writeAudit(tx,{actorId:access.actor,action:"supplier.product.saved",entityType:"supplier_product",entityId:row.id,diff:json({before,after:row})});
      return {id:row.id,productId:row.productId,version:row.version};
    });
  }

  async updateCategory(id:string,input:UpdateCategoryDto,actorId?:string){
    return this.database.prisma.$transaction(async tx=>{
      const access=await this.boq.access(tx,actorId);
      const result=await tx.productCategory.updateMany({where:{id,version:input.version,archivedAt:null},data:{label:required(input.label,"Category name"),version:{increment:1},updatedById:access.actor}});
      if(!result.count)throw new ConflictException("Category missing or changed.");
      const row=await tx.productCategory.findUniqueOrThrow({where:{id}});
      await writeAudit(tx,{actorId:access.actor,action:"catalog.category.updated",entityType:"product_category",entityId:id,diff:json(row)});
      return row;
    });
  }
  async archiveCategory(id:string,input:RecordVersionDto,actorId?:string){
    return this.database.prisma.$transaction(async tx=>{
      const access=await this.boq.access(tx,actorId);
      const result=await tx.productCategory.updateMany({where:{id,version:input.version,archivedAt:null},data:{archivedAt:new Date(),isActive:false,version:{increment:1},updatedById:access.actor}});
      if(!result.count)throw new ConflictException("Category missing or changed.");
      await writeAudit(tx,{actorId:access.actor,action:"catalog.category.archived",entityType:"product_category",entityId:id,diff:{archived:true}});
      return {archived:true};
    });
  }
  async reassignProducts(id:string,input:ReassignSupplierDto,actorId?:string){
    if(id===input.targetSupplierId||!input.productIds.length||new Set(input.productIds).size!==input.productIds.length)throw new BadRequestException("Choose a different supplier and distinct catalog products.");
    return this.database.prisma.$transaction(async tx=>{
      const access=await this.boq.access(tx,actorId);
      // Consistent lock order; no reassignment of historical RFQs or BOQ records.
      const locks=[{id,version:input.version},{id:input.targetSupplierId,version:input.targetVersion}].sort((a,b)=>a.id.localeCompare(b.id));
      for(const supplier of locks)await this.claimSupplier(tx,supplier.id,supplier.version,access.actor);
      if(!await tx.supplier.findFirst({where:{id:input.targetSupplierId,archivedAt:null,status:"active"}}))throw new BadRequestException("Target supplier must be active.");
      const products=await tx.product.findMany({where:{id:{in:input.productIds},defaultSupplierId:id,archivedAt:null,isActive:true}});
      if(products.length!==input.productIds.length)throw new ConflictException("A selected product no longer belongs to this supplier.");
      for(const product of products){
        const result=await tx.product.updateMany({where:{id:product.id,version:product.version,defaultSupplierId:id,archivedAt:null},data:{defaultSupplierId:input.targetSupplierId,version:{increment:1},updatedById:access.actor}});
        if(!result.count)throw new ConflictException("Product changed during reassignment.");
        await writeAudit(tx,{actorId:access.actor,action:"catalog.product.supplier.reassigned",entityType:"product",entityId:product.id,diff:{beforeSupplierId:id,afterSupplierId:input.targetSupplierId}});
      }
      return {updated:products.length};
    });
  }
  async priceHistory(id:string,productId:string,actorId?:string){
    const tx=this.database.prisma,access=await this.boq.access(tx,actorId);
    if(!access.commercial)throw new ForbiddenException("Supplier price history requires the commercial costing context.");
    const mapping=await tx.supplierProduct.findUnique({where:{supplierId_productId:{supplierId:id,productId}}});
    if(!mapping)throw new NotFoundException("Supplier product not found.");
    const logs=await tx.auditLog.findMany({where:{entityType:"supplier_product",entityId:mapping.id,action:{in:["supplier.product.saved","supplier.product.rfq.applied"]},archivedAt:null},orderBy:[{createdAt:"desc"},{id:"desc"}],select:{id:true,createdAt:true,action:true,diff:true}});
    return logs.map(log=>{
      const diff=log.diff as {after?:{lastPrice?:string|null;currencyCode?:string|null;priceDate?:string|null}}|null;
      return {id:log.id,createdAt:log.createdAt,action:log.action,lastPrice:diff?.after?.lastPrice??null,currencyCode:diff?.after?.currencyCode??null,priceDate:diff?.after?.priceDate??null};
    });
  }
}
