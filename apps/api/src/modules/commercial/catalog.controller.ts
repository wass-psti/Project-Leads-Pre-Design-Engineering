import { Body, Controller, Get, Headers, Param, ParseUUIDPipe, Patch, Post } from "@nestjs/common";
import { ApiHeader, ApiTags } from "@nestjs/swagger";
import { CatalogImportDto, SupplierProductDto, CategoryDto, ProductDto, RecordVersionDto, SupplierDto, SupplierContactDto, UpdateProductDto, UpdateSupplierContactDto, UpdateSupplierDto } from "./catalog.dto.js";
import { CatalogService } from "./catalog.service.js";

@ApiTags("Catalog and suppliers")
@ApiHeader({ name: "x-actor-id", required: false, description: "Optional active team member ID used for audit attribution." })
@Controller()
export class CatalogController {
  constructor(private readonly catalog: CatalogService) {}

  @Get("products")
  products(@Headers("x-actor-id") actorId?: string) {
    return this.catalog.list(actorId);
  }

  @Post("products")
  createProduct(@Body() input: ProductDto, @Headers("x-actor-id") actorId?: string) {
    return this.catalog.createProduct(input, actorId);
  }

  @Patch("products/:id")
  updateProduct(@Param("id", ParseUUIDPipe) id: string, @Body() input: UpdateProductDto, @Headers("x-actor-id") actorId?: string) {
    return this.catalog.updateProduct(id, input, actorId);
  }

  @Post("products/:id/archive")
  archiveProduct(@Param("id", ParseUUIDPipe) id: string, @Body() input: RecordVersionDto, @Headers("x-actor-id") actorId?: string) {
    return this.catalog.archiveProduct(id, input, actorId);
  }

  @Post("products/categories")
  category(@Body() input: CategoryDto, @Headers("x-actor-id") actorId?: string) {
    return this.catalog.category(input, actorId);
  }

  @Get("suppliers")
  suppliers(@Headers("x-actor-id") actorId?: string) {
    return this.catalog.suppliers(actorId);
  }

  @Post("suppliers")
  createSupplier(@Body() input: SupplierDto, @Headers("x-actor-id") actorId?: string) {
    return this.catalog.createSupplier(input, actorId);
  }

  @Patch("suppliers/:id")
  updateSupplier(@Param("id", ParseUUIDPipe) id: string, @Body() input: UpdateSupplierDto, @Headers("x-actor-id") actorId?: string) {
    return this.catalog.updateSupplier(id, input, actorId);
  }

  @Post("suppliers/:id/archive")
  archiveSupplier(@Param("id", ParseUUIDPipe) id: string, @Body() input: RecordVersionDto, @Headers("x-actor-id") actorId?: string) {
    return this.catalog.archiveSupplier(id, input, actorId);
  }

  @Post("suppliers/:id/contacts")
  createContact(@Param("id", ParseUUIDPipe) id: string, @Body() input: SupplierContactDto, @Headers("x-actor-id") actorId?: string) {
    return this.catalog.contact(id, input, actorId);
  }

  @Patch("suppliers/:id/contacts/:contactId")
  updateContact(@Param("id", ParseUUIDPipe) id: string, @Param("contactId", ParseUUIDPipe) contactId: string, @Body() input: UpdateSupplierContactDto, @Headers("x-actor-id") actorId?: string) {
    return this.catalog.contact(id, input, actorId, contactId);
  }
  @Post("products/import/preview")
  previewImport(@Body() input: CatalogImportDto, @Headers("x-actor-id") actorId?: string) {
    return this.catalog.previewImport(input, actorId);
  }

  @Post("products/import")
  importProducts(@Body() input: CatalogImportDto, @Headers("x-actor-id") actorId?: string) {
    return this.catalog.importProducts(input, actorId);
  }

  @Get("suppliers/:id/products")
  supplierProducts(@Param("id", ParseUUIDPipe) id: string, @Headers("x-actor-id") actorId?: string) {
    return this.catalog.supplierProducts(id, actorId);
  }

  @Post("suppliers/:id/products")
  saveSupplierProduct(@Param("id", ParseUUIDPipe) id: string, @Body() input: SupplierProductDto, @Headers("x-actor-id") actorId?: string) {
    return this.catalog.saveSupplierProduct(id, input, actorId);
  }
}
