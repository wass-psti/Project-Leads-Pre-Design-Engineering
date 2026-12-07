import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Type } from "class-transformer";
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateNested,
  IsDateString
} from "class-validator";

export class PaginationQueryDto {
  @ApiPropertyOptional({ minimum: 1, default: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page = 1;

  @ApiPropertyOptional({ minimum: 1, maximum: 100, default: 25 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize = 25;
}

export class ListClientsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  q?: string;
}

export class CreateClientDto {
  @ApiProperty({ example: "Northgate Feedmill" })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  name!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  industry?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  address?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  notes?: string;

  @ApiPropertyOptional({ example: "PHP" })
  @IsOptional()
  @IsString()
  @MaxLength(3)
  preferredCurrencyCode?: string;

  @ApiPropertyOptional({ example: "en-PH" })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  preferredLanguage?: string;
}

export class UpdateClientDto {
  @ApiProperty({ minimum: 1 })
  @IsInt()
  @Min(1)
  version!: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  industry?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  address?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  notes?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(3)
  preferredCurrencyCode?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(20)
  preferredLanguage?: string | null;
}

export class ClientDuplicateCheckDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  name!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  excludeClientId?: string;
}

export class MergeClientsDto {
  @ApiProperty()
  @IsUUID()
  targetClientId!: string;

  @ApiProperty({ minimum: 1 })
  @IsInt()
  @Min(1)
  sourceVersion!: number;

  @ApiProperty({ minimum: 1 })
  @IsInt()
  @Min(1)
  targetVersion!: number;
}

export class CreateContactDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(160)
  name!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  roleTitle?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsEmail()
  @MaxLength(320)
  email?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(60)
  phone?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(20)
  preferredLanguage?: string;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  isPrimary?: boolean;
}

export class UpdateContactDto extends CreateContactDto {
  @ApiProperty({ minimum: 1 })
  @IsInt()
  @Min(1)
  version!: number;
}

export class CreateSiteDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(160)
  name!: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  address!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  latitude?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  longitude?: number;
}

export class UpdateSiteDto extends CreateSiteDto {
  @ApiProperty({ minimum: 1 })
  @IsInt()
  @Min(1)
  version!: number;
}

export class LeadAssigneeInputDto {
  @ApiProperty()
  @IsUUID()
  userId!: string;

  @ApiProperty({ example: "lead engineer" })
  @IsString()
  @IsNotEmpty()
  @MaxLength(40)
  roleOnLead!: string;
}

export class CreateLeadDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(240)
  name!: string;

  @ApiProperty()
  @IsUUID()
  clientId!: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  typeKey!: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  sourceKey!: string;

  @ApiProperty({ type: [LeadAssigneeInputDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => LeadAssigneeInputDto)
  assignees!: LeadAssigneeInputDto[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  contactId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  siteId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  description?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  designObjectives?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  dueDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  timelineStart?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  timelineEnd?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  scopeIn?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  scopeOut?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  standards?: string;

  @ApiPropertyOptional({ default: "normal" })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  priority?: string;
}

export class UpdateLeadDto {
  @ApiProperty({ minimum: 1 })
  @IsInt()
  @Min(1)
  version!: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(240)
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  clientId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  typeKey?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  sourceKey?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  contactId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  siteId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  description?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  designObjectives?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  dueDate?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  timelineStart?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  timelineEnd?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  scopeIn?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  scopeOut?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  standards?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(20)
  priority?: string;
}

export class LeadDuplicateCheckDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(240)
  name!: string;

  @ApiProperty()
  @IsUUID()
  clientId!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  excludeLeadId?: string;
}

export class LeadListQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  q?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  stageKey?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  typeKey?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  clientId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  assigneeId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  sourceKey?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  fromDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  toDate?: string;

  @ApiPropertyOptional({ enum: ["true", "false"] })
  @IsOptional()
  @IsIn(["true", "false"])
  stuck?: string;

  @ApiPropertyOptional({ minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  inactiveDays?: number;

  @ApiPropertyOptional({ enum: ["table", "kanban", "calendar", "timeline"] })
  @IsOptional()
  @IsIn(["table", "kanban", "calendar", "timeline"])
  view?: string;
}

export class ReplaceLeadAssigneesDto {
  @ApiProperty({ minimum: 1 })
  @IsInt()
  @Min(1)
  version!: number;

  @ApiProperty({ type: [LeadAssigneeInputDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => LeadAssigneeInputDto)
  assignees!: LeadAssigneeInputDto[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  reason?: string;
}

export class BulkLeadVersionDto {
  @ApiProperty()
  @IsUUID()
  leadId!: string;

  @ApiProperty({ minimum: 1 })
  @IsInt()
  @Min(1)
  version!: number;
}

export class BulkAssignLeadsDto {
  @ApiProperty({ type: [BulkLeadVersionDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => BulkLeadVersionDto)
  items!: BulkLeadVersionDto[];

  @ApiProperty({ type: LeadAssigneeInputDto })
  @ValidateNested()
  @Type(() => LeadAssigneeInputDto)
  assignee!: LeadAssigneeInputDto;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  reason?: string;
}

export class BulkChangeLeadStageDto {
  @ApiProperty({ type: [BulkLeadVersionDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => BulkLeadVersionDto)
  items!: BulkLeadVersionDto[];

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  stageKey!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  reason?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  stuckReason?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  stuckOwnerId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  lostReasonId?: string;
}

export class ChangeLeadStageDto {
  @ApiProperty({ minimum: 1 })
  @IsInt()
  @Min(1)
  version!: number;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  stageKey!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  reason?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  stuckReason?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  stuckOwnerId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  lostReasonId?: string;
}

export class CreateUserDto {
  @ApiProperty()
  @IsEmail()
  @MaxLength(320)
  email!: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(160)
  name!: string;

  @ApiProperty({ enum: ["admin", "sales_estimator", "engineer", "viewer"] })
  @IsString()
  roleKey!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  jobTitle?: string;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  disciplineTags?: string[];
}

export class UpdateUserDto {
  @ApiProperty({ minimum: 1 })
  @IsInt()
  @Min(1)
  version!: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsEmail()
  @MaxLength(320)
  email?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(160)
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  roleKey?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  jobTitle?: string | null;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  disciplineTags?: string[];
}

export class DeactivateUserDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  reassignToUserId?: string;
}

export class SaveViewDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name!: string;

  @ApiProperty({ type: Object })
  @IsObject()
  configuration!: Record<string, unknown>;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  isDefault?: boolean;
}

export class CreateLeadTypeDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  key!: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  label!: string;

  @ApiProperty()
  @IsInt()
  @Min(1)
  sortOrder!: number;

  @ApiProperty({ type: [String] })
  @IsArray()
  @IsString({ each: true })
  requiredFields!: string[];

  @ApiProperty({ type: [Object] })
  @IsArray()
  defaultChecklist!: Array<Record<string, unknown>>;
}

export class UpdateLeadTypeDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  label?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(1)
  sortOrder?: number;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  requiredFields?: string[];

  @ApiPropertyOptional({ type: [Object] })
  @IsOptional()
  @IsArray()
  defaultChecklist?: Array<Record<string, unknown>>;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class CreateStageDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  key!: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  label!: string;

  @ApiProperty()
  @IsInt()
  @Min(1)
  sortOrder!: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  color?: string;
}

export class UpdateStageDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  label?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(1)
  sortOrder?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  color?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class CreateLostReasonDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  key!: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  label!: string;
}

export class UpdateLostReasonDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  label?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateTaskDto {
  @ApiProperty({ minimum: 1 })
  @IsInt()
  @Min(1)
  version!: number;

  @ApiProperty({ enum: ["OPEN", "IN_PROGRESS", "BLOCKED", "DONE", "CANCELLED"] })
  @IsIn(["OPEN", "IN_PROGRESS", "BLOCKED", "DONE", "CANCELLED"])
  status!: "OPEN" | "IN_PROGRESS" | "BLOCKED" | "DONE" | "CANCELLED";
}
