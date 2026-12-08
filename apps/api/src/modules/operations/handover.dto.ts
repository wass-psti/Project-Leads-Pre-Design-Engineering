import { IsBoolean, IsDateString, IsInt, IsOptional, IsString, IsUUID, Matches, MaxLength, Min } from "class-validator";

export class HandoverVersionDto {
  @IsInt() @Min(1) leadVersion!: number;
}
export class PurchaseOrderDto extends HandoverVersionDto {
  @IsUUID() quoteId!: string;
  @IsString() @MaxLength(100) poNo!: string;
  @IsDateString({strict:true}) @Matches(/^\d{4}-\d{2}-\d{2}$/) poDate!: string;
  @IsString() @MaxLength(19) amount!: string;
  @Matches(/^[A-Z]{3}$/) currencyCode!: string;
  @IsOptional() @IsUUID() attachmentId?: string | null;
  @IsOptional() @IsString() @MaxLength(4000) note?: string | null;
}
export class UpdatePurchaseOrderDto extends PurchaseOrderDto {
  @IsInt() @Min(1) version!: number;
}
export class ProjectManagerDto extends HandoverVersionDto {
  @IsUUID() projectManagerId!: string;
}
export class ChecklistCompletionDto extends HandoverVersionDto {
  @IsBoolean() isComplete!: boolean;
  @IsOptional() @IsString() @MaxLength(2000) notes?: string | null;
}

export class GenerateProcurementDto extends HandoverVersionDto {
  @IsBoolean() confirmCurrentSuppliers!: boolean;
}

export class ReopenHandoverDto extends HandoverVersionDto {
  @IsString() @MaxLength(2000) reason!: string;
}
