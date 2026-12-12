import { Type } from 'class-transformer';
import { IsArray, IsBoolean, IsEnum, IsInt, IsObject, IsOptional, IsString, IsUUID, Max, Min } from 'class-validator';

export class GenerateQuizDto {
  @IsUUID() moduleId: string;
  @Type(() => Number) @IsInt() @Min(1) @Max(30) numQuestions: number;
  @IsEnum(['EASY', 'MEDIUM', 'HARD']) difficulty: 'EASY' | 'MEDIUM' | 'HARD';
  @IsArray() @IsEnum(['MCQ', 'TRUE_FALSE'], { each: true }) types: ('MCQ' | 'TRUE_FALSE')[];
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) passMark?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) timeLimitMin?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(20) maxAttempts?: number;
}

export class UpdateQuizDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) passMark?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) timeLimitMin?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(20) maxAttempts?: number;
  @IsOptional() @IsBoolean() randomizeQuestions?: boolean;
  @IsOptional() @IsBoolean() randomizeAnswers?: boolean;
  @IsOptional() @IsBoolean() showAnswers?: boolean;
}

export class QuestionDto {
  @IsOptional() @IsEnum(['MCQ', 'TRUE_FALSE']) type?: 'MCQ' | 'TRUE_FALSE';
  @IsOptional() @IsString() text?: string;
  @IsOptional() @IsArray() @IsString({ each: true }) options?: string[];
  @IsOptional() @IsString() correctAnswer?: string;
  @IsOptional() @IsString() explanation?: string;
  @IsOptional() @IsEnum(['EASY', 'MEDIUM', 'HARD']) difficulty?: 'EASY' | 'MEDIUM' | 'HARD';
}

export class SubmitDto {
  @IsObject() answers: Record<string, string>;
}
