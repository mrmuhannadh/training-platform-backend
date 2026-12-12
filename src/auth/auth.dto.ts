import { IsEmail, IsOptional, IsString, IsUUID, MinLength } from 'class-validator';

export class RegisterDto {
  @IsString() @MinLength(2) fullName: string;
  @IsEmail() email: string;
  @IsString() @MinLength(2) employeeId: string;
  @IsString() @MinLength(8) password: string;
  @IsString() confirmPassword: string;
  @IsOptional() @IsUUID() jobRoleId?: string;
  @IsOptional() @IsUUID() departmentId?: string;
}

export class LoginDto {
  @IsEmail() email: string;
  @IsString() password: string;
}

export class RefreshDto {
  @IsString() refreshToken: string;
}
