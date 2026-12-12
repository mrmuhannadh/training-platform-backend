import { Transform, Type } from 'class-transformer';
import { IsArray, IsBoolean, IsInt, IsOptional, IsString, IsUUID, Min, MinLength } from 'class-validator';

export class CreateProgramDto {
  @IsString() @MinLength(2) title: string;
  @IsOptional() @IsString() description?: string;
}

export class CreateModuleDto {
  @IsUUID() programId: string;
  @IsString() @MinLength(2) title: string;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) sequence?: number;
  @IsOptional() @IsBoolean() mandatory?: boolean;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) estimatedMinutes?: number;
  @IsOptional() @IsBoolean() quizRequired?: boolean;
  @IsOptional() @IsBoolean() allRoles?: boolean;
  @IsOptional() @IsUUID() departmentId?: string;
  @IsOptional() @IsArray() @IsUUID('4', { each: true }) roleIds?: string[];
}

export class UpdateModuleDto {
  @IsOptional() @IsString() @MinLength(2) title?: string;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) sequence?: number;
  @IsOptional() @IsBoolean() mandatory?: boolean;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) estimatedMinutes?: number;
  @IsOptional() @IsBoolean() quizRequired?: boolean;
  @IsOptional() @IsBoolean() allRoles?: boolean;
  @IsOptional() @IsUUID() departmentId?: string;
  @IsOptional() @IsArray() @IsUUID('4', { each: true }) roleIds?: string[];
}

export class AssignDto {
  @IsUUID() userId: string;
  @IsOptional() @IsString() dueDate?: string;
}

export class MaterialDto {
  @IsOptional() @IsString() @MinLength(2) title?: string;
  @IsOptional() @IsString() type?: string;
  @IsOptional() @IsString() content?: string;
  @IsOptional() @IsString() videoUrl?: string;
  @IsOptional() @Type(() => Number) @IsInt() sequence?: number;
  @IsOptional() @Transform(({ value }) => value === true || value === 'true') @IsBoolean() mandatory?: boolean;
  @IsOptional() @Transform(({ value }) => value === true || value === 'true') @IsBoolean() requireRetake?: boolean;
}
