import { ArrayMaxSize, IsArray, IsBoolean, IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, MaxLength, Min } from "class-validator";

export class PostDto {
 @IsString() @MaxLength(20000) body!:string;
 @IsOptional() @IsUUID() parentPostId?:string|null;
 @IsOptional() @IsArray() @ArrayMaxSize(200) @IsUUID(undefined,{each:true}) mentionIds?:string[];
 @IsOptional() @IsBoolean() everyone?:boolean;
 @IsOptional() @IsIn(["en","ceb","mixed"]) languageHint?:string|null;
}
export class EditPostDto extends PostDto {
 @IsInt() @Min(1) version!:number;
}
export class ReactionDto {
 @IsIn(["like","heart","check","eyes"]) emoji!:string;
 @IsBoolean() active!:boolean;
}
export class PinDto {
 @IsInt() @Min(1) version!:number;
 @IsBoolean() pinned!:boolean;
}
export class TaskDto {
 @IsString() @MaxLength(240) title!:string;
 @IsOptional() @IsString() @MaxLength(20000) description?:string|null;
 @IsOptional() @IsUUID() assignedToId?:string|null;
 @IsOptional() @IsDateString({strict:true}) dueDate?:string|null;
 @IsOptional() @IsDateString({strict:true}) startDate?:string|null;
 @IsIn(["OPEN","IN_PROGRESS","BLOCKED","DONE","CANCELLED"]) status!:"OPEN"|"IN_PROGRESS"|"BLOCKED"|"DONE"|"CANCELLED";
 @IsOptional() @IsUUID() parentTaskId?:string|null;
 @IsOptional() @IsUUID() dependsOnTaskId?:string|null;
 @IsOptional() @IsUUID() sourcePostId?:string|null;
}
export class EditTaskDto extends TaskDto {
 @IsInt() @Min(1) version!:number;
}
export class NotificationPreferencesDto {
 @IsBoolean() mention!:boolean;
 @IsBoolean() reply!:boolean;
 @IsBoolean() assignment!:boolean;
 @IsBoolean() stage!:boolean;
 @IsBoolean() due!:boolean;
}
export class ReadNotificationDto {
 @IsBoolean() read!:boolean;
}
