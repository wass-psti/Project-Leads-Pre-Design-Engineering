import { Type } from "class-transformer";
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsDateString, IsInt, IsObject, IsOptional, IsString, IsUUID, Max, MaxLength, Min, ValidateNested } from "class-validator";
import { RecordVersionDto } from "./catalog.dto.js";

export class RfqDraftDto {
  @IsUUID() leadId!: string;
  @IsInt() @Min(1) leadVersion!: number;
  @IsUUID() supplierId!: string;
  @IsOptional() @IsDateString({strict:true}) replyDueDate?: string | null;
  @IsOptional() @IsString() @MaxLength(3) currencyRequestedCode?: string | null;
  @IsOptional() @IsString() @MaxLength(10000) notes?: string | null;
  @IsOptional() @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200) @IsUUID(undefined,{each:true}) boqLineIds?: string[];
}
export class UpdateRfqDraftDto extends RfqDraftDto {
  @IsInt() @Min(1) version!: number;
}
export class SendRfqDto extends RecordVersionDto {
  @IsUUID() contactId!: string;
}
export class RfqReplyLineDto {
  @IsUUID() id!: string;
  @IsInt() @Min(1) version!: number;
  @IsOptional() @IsString() @MaxLength(40) quotedPrice?: string | null;
  @IsOptional() @IsString() @MaxLength(3) quotedCurrencyCode?: string | null;
  @IsOptional() @IsInt() @Min(0) @Max(3650) quotedLeadTimeDays?: number | null;
  @IsOptional() @IsString() @MaxLength(2000) supplierNote?: string | null;
}
export class RfqReplyDto extends RecordVersionDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200) @ValidateNested({each:true}) @Type(()=>RfqReplyLineDto) lines!: RfqReplyLineDto[];
}
export class RfqImportDto extends RecordVersionDto {
  @IsString() @MaxLength(500000) text!: string;
  @IsObject() mapping!: Record<string,number>;
  @IsBoolean() hasHeader!: boolean;
}
export class ApplyRfqDto extends RecordVersionDto {
  @IsInt() @Min(1) leadVersion!: number;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200) @IsUUID(undefined,{each:true}) lineIds!: string[];
  @IsBoolean() syncCatalog!: boolean;
}
