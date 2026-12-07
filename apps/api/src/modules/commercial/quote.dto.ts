import { IsBoolean, IsDateString, IsInt, IsOptional, IsString, IsUUID, MaxLength, Min } from "class-validator";

export class QuoteDraftDto {
  @IsInt() @Min(1) leadVersion!: number;
  @IsBoolean() showNotes!: boolean;
  @IsOptional() @IsDateString({strict:true}) validityDate?: string | null;
  @IsOptional() @IsString() @MaxLength(4000) paymentTerms?: string | null;
  @IsOptional() @IsString() @MaxLength(4000) deliveryTerms?: string | null;
  @IsOptional() @IsString() @MaxLength(10000) exclusions?: string | null;
  @IsOptional() @IsString() @MaxLength(200) letterheadName?: string | null;
  @IsOptional() @IsString() @MaxLength(1000) letterheadAddress?: string | null;
}
export class QuoteUpdateDto extends QuoteDraftDto {
  @IsInt() @Min(1) version!: number;
}
export class QuoteTaxDto {
  @IsString() @MaxLength(3) currencyCode!: string;
  @IsOptional() @IsUUID() clientId?: string | null;
  @IsString() @MaxLength(120) name!: string;
  @IsString() @MaxLength(12) ratePct!: string;
  @IsDateString({strict:true}) effectiveFrom!: string;
}
