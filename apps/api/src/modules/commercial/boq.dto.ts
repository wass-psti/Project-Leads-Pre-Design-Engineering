import { ArrayMaxSize, IsArray, IsBoolean, IsDateString, IsIn, IsInt, IsObject, IsOptional, IsString, IsUUID, MaxLength, Min } from "class-validator";

export class BoqVersionDto {
  @IsInt() @Min(1) version!: number;
}

export class BoqLineDto {
  @IsString() @MaxLength(10000) description!: string;
  @IsOptional() @IsString() @MaxLength(120) section?: string | null;
  @IsOptional() @IsString() @MaxLength(120) modelPartNo?: string | null;
  @IsString() @MaxLength(40) quantity!: string;
  @IsString() @MaxLength(80) unit!: string;
  @IsOptional() @IsString() @MaxLength(2000) note?: string | null;
  @IsOptional() @IsString() @MaxLength(40) buyingPrice?: string | null;
  @IsOptional() @IsString() @MaxLength(3) buyingCurrencyCode?: string | null;
  @IsOptional() @IsBoolean() refreshPrice?: boolean;
}

export class CreateBoqLineDto extends BoqLineDto {
  @IsInt() @Min(1) version!: number;
}

export class UpdateBoqLineDto extends CreateBoqLineDto {
  @IsInt() @Min(1) lineVersion!: number;
}

export class ArchiveBoqLineDto extends BoqVersionDto {
  @IsInt() @Min(1) lineVersion!: number;
}

export class ReorderBoqDto extends BoqVersionDto {
  @IsArray() @ArrayMaxSize(2000) @IsUUID(undefined, { each: true }) lineIds!: string[];
}

export class CurrencyDto extends BoqVersionDto {
  @IsString() @MaxLength(3) currencyCode!: string;
}

export class BoqImportDto {
  @IsString() @MaxLength(500000) text!: string;
  @IsObject() mapping!: Record<string, number>;
  @IsBoolean() hasHeader!: boolean;
}

export class CommitBoqImportDto extends BoqImportDto {
  @IsInt() @Min(1) version!: number;
}

export class CloneBoqDto extends BoqVersionDto {
  @IsUUID() sourceLeadId!: string;
  @IsBoolean() includePrices!: boolean;
}

export class FxEntryDto {
  @IsString() @MaxLength(3) fromCurrencyCode!: string;
  @IsString() @MaxLength(3) toCurrencyCode!: string;
  @IsString() @MaxLength(40) rate!: string;
  @IsDateString({ strict: true }) effectiveDate!: string;
  @IsString() @MaxLength(120) source!: string;
}

export class BoqSettingDto {
  @IsIn(["markup_pct", "boq_stale_price_days"]) key!: "markup_pct" | "boq_stale_price_days";
  @IsString() @MaxLength(30) value!: string;
  @IsDateString({ strict: true }) effectiveDate!: string;
}
