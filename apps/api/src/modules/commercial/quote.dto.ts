import { ArrayMaxSize, IsArray, IsBoolean, IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from "class-validator";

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

export class QuoteActionDto {
 @IsInt() @Min(1) version!: number;
 @IsInt() @Min(1) leadVersion!: number;
}
export class QuoteSendDto extends QuoteActionDto {
 @IsUUID() contactId!: string;
}
export class QuoteDecisionDto extends QuoteActionDto {
 @IsIn(["ACCEPTED","REJECTED"]) status!: "ACCEPTED"|"REJECTED";
 @IsOptional() @IsString() @MaxLength(2000) note?: string | null;
}
export class QuotePolicyDto {
 @IsOptional() @IsString() @MaxLength(24) approvalThreshold?: string | null;
 @IsArray() @ArrayMaxSize(12) @IsInt({each:true}) @Min(1,{each:true}) @Max(365,{each:true}) followUpDays!: number[];
 @IsString() @MaxLength(12) marginFloorPct!: string;
}

export class QuoteFollowUpDto {
 @IsInt() @Min(1) version!: number;
 @IsString() @MaxLength(4000) notes!: string;
}
