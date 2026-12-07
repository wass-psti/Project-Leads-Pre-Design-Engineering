import { IsDateString, IsIn, IsInt, IsOptional, IsString, MaxLength, Min } from "class-validator";
export class TenderDto {
 @IsOptional() @IsDateString({strict:true}) deadline?:string|null;
 @IsIn(["PREPARING","SUBMITTED","WON","LOST"]) status!:"PREPARING"|"SUBMITTED"|"WON"|"LOST";
 @IsOptional() @IsString() @MaxLength(40) bidBondStatus?:string|null;
 @IsOptional() @IsString() @MaxLength(10000) notes?:string|null;
 @IsOptional() @IsDateString({strict:true}) submittedAt?:string|null;
}
export class UpdateTenderDto extends TenderDto {
 @IsInt() @Min(1) version!:number;
}
