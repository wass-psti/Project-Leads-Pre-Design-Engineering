import { ArrayMaxSize, IsArray, IsBoolean, IsEmail, IsInt, IsIn, IsOptional, IsObject, IsString, IsUUID, Max, MaxLength, Min } from "class-validator";

export class RecordVersionDto {
  @IsInt() @Min(1) version!: number;
}

export class CategoryDto {
  @IsString() @MaxLength(64) key!: string;
  @IsString() @MaxLength(120) label!: string;
}

export class ProductDto {
  @IsString() @MaxLength(100) partNo!: string;
  @IsString() @MaxLength(10000) description!: string;
  @IsOptional() @IsString() @MaxLength(120) brand?: string | null;
  @IsOptional() @IsUUID() categoryId?: string | null;
  @IsString() @MaxLength(80) unit!: string;
  @IsOptional() @IsUUID() defaultSupplierId?: string | null;
  @IsOptional() @IsString() @MaxLength(40) listBuyingPrice?: string | null;
  @IsOptional() @IsString() @MaxLength(3) currencyCode?: string | null;
}

export class UpdateProductDto extends ProductDto {
  @IsInt() @Min(1) version!: number;
}

export class SupplierDto {
  @IsOptional() @IsIn(["active","inactive"]) status?: "active" | "inactive";
  @IsString() @MaxLength(200) name!: string;
  @IsArray() @ArrayMaxSize(100) @IsString({ each: true }) @MaxLength(120, { each: true }) brands!: string[];
  @IsOptional() @IsString() @MaxLength(2000) paymentTerms?: string | null;
  @IsOptional() @IsInt() @Min(0) @Max(3650) leadTimeDays?: number | null;
  @IsOptional() @IsString() @MaxLength(10000) notes?: string | null;
}

export class UpdateSupplierDto extends SupplierDto {
  @IsInt() @Min(1) version!: number;
}

export class SupplierContactDto {
  @IsString() @MaxLength(160) name!: string;
  @IsOptional() @IsString() @MaxLength(120) roleTitle?: string | null;
  @IsOptional() @IsEmail() @MaxLength(320) email?: string | null;
  @IsOptional() @IsString() @MaxLength(60) phone?: string | null;
  @IsBoolean() isPrimary!: boolean;
  @IsInt() @Min(1) version!: number;
}

export class UpdateSupplierContactDto extends SupplierContactDto {
  @IsInt() @Min(1) contactVersion!: number;
}

export class CatalogToBoqDto extends RecordVersionDto {
  @IsUUID() productId!: string;
  @IsBoolean() includePrice!: boolean;
}

export class CatalogImportDto {
  @IsString() @MaxLength(500000) text!: string;
  @IsObject() mapping!: Record<string, number>;
  @IsBoolean() hasHeader!: boolean;
}

export class SupplierProductDto {
  @IsUUID() productId!: string;
  @IsOptional() @IsString() @MaxLength(100) supplierSku?: string | null;
  @IsOptional() @IsInt() @Min(0) @Max(3650) leadTimeDays?: number | null;
  @IsOptional() @IsString() @MaxLength(40) lastPrice?: string | null;
  @IsOptional() @IsString() @MaxLength(3) currencyCode?: string | null;
  @IsInt() @Min(1) version!: number;
}

export class UpdateCategoryDto extends RecordVersionDto {
  @IsString() @MaxLength(120) label!: string;
}
export class ReassignSupplierDto extends RecordVersionDto {
  @IsUUID() targetSupplierId!: string;
  @IsInt() @Min(1) targetVersion!: number;
  @IsArray() @ArrayMaxSize(200) @IsUUID(undefined,{each:true}) productIds!: string[];
}
