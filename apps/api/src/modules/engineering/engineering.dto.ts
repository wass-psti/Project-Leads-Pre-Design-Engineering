import { Type } from "class-transformer";
import { ArrayMaxSize, IsArray, IsBoolean, IsDateString, IsDefined, IsIn, IsInt, IsOptional, IsString, IsUUID, IsUrl, Max, MaxLength, Min, ValidateNested } from "class-validator";

export class VersionDto {
  @IsInt() @Min(1) version!: number;
}

export class IoCountsDto {
  @IsInt() @Min(0) @Max(1000000) di!: number;
  @IsInt() @Min(0) @Max(1000000) do!: number;
  @IsInt() @Min(0) @Max(1000000) ai!: number;
  @IsInt() @Min(0) @Max(1000000) ao!: number;
}

export class EngineeringBriefDto extends VersionDto {
  @IsString() @MaxLength(10000) standards!: string;
  @IsString() @MaxLength(10000) siteConditions!: string;
  @IsDefined() @ValidateNested() @Type(() => IoCountsDto) ioCounts!: IoCountsDto;
  @IsArray() @ArrayMaxSize(40) @IsString({ each: true }) @MaxLength(120, { each: true }) protocols!: string[];
  @IsString() @MaxLength(10000) powerRatings!: string;
  @IsString() @MaxLength(10000) environment!: string;
}

export class ApplyTemplateDto extends VersionDto {
  @IsUUID() templateId!: string;
}

export class RegisterDto {
  @IsIn(["ASSUMPTION", "RISK", "OPEN_QUESTION"]) kind!: "ASSUMPTION" | "RISK" | "OPEN_QUESTION";
  @IsString() @MaxLength(240) title!: string;
  @IsString() @MaxLength(10000) description!: string;
  @IsOptional() @IsUUID() ownerId?: string | null;
  @IsIn(["OPEN", "MONITORING", "RESOLVED", "CLOSED"]) status!: "OPEN" | "MONITORING" | "RESOLVED" | "CLOSED";
  @IsOptional() @IsDateString({ strict: true }) dueDate?: string | null;
}

export class UpdateRegisterDto extends RegisterDto {
  @IsInt() @Min(1) version!: number;
}

export class VisitChecklistItemDto {
  @IsString() @MaxLength(240) label!: string;
  @IsBoolean() done!: boolean;
}

export class SiteVisitDto {
  @IsDateString({ strict: true }) scheduledAt!: string;
  @IsIn(["PLANNED", "COMPLETED", "CANCELLED"]) status!: "PLANNED" | "COMPLETED" | "CANCELLED";
  @IsString() @MaxLength(10000) findings!: string;
  @IsArray() @ArrayMaxSize(60) @ValidateNested({ each: true }) @Type(() => VisitChecklistItemDto)
  checklist!: VisitChecklistItemDto[];
  @IsArray() @ArrayMaxSize(20) @IsUrl({ protocols: ["https"], require_protocol: true }, { each: true }) @MaxLength(2000, { each: true })
  photoUrls!: string[];
}

export class UpdateSiteVisitDto extends SiteVisitDto {
  @IsInt() @Min(1) version!: number;
}

export class DeliverableDto {
  @IsString() @MaxLength(80) kind!: string;
  @IsString() @MaxLength(240) title!: string;
  @IsString() @MaxLength(20) revision!: string;
  @IsIn(["DRAFT", "IN_REVIEW", "APPROVED", "REJECTED"]) status!: "DRAFT" | "IN_REVIEW" | "APPROVED" | "REJECTED";
  @IsOptional() @IsDateString({ strict: true }) dueDate?: string | null;
  @IsOptional() @IsUUID() reviewedById?: string | null;
  @IsString() @MaxLength(10000) reviewNotes!: string;
}

export class UpdateDeliverableDto extends DeliverableDto {
  @IsInt() @Min(1) version!: number;
}

export class TechnicalReviewPolicyDto extends VersionDto {
  @IsBoolean() required!: boolean;
}
