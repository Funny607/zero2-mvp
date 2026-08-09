import { Type } from 'class-transformer';
import {
  IsEmail,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { UserRoleName } from '@prisma/client';
import {
  LOCAL_PASSWORD_MAX_LENGTH,
  LOCAL_PASSWORD_MIN_LENGTH,
  LOCAL_PASSWORD_PATTERN,
  LOCAL_PASSWORD_POLICY_MESSAGE,
} from '../modules/auth/password-policy';

export enum UserStatusFilter {
  ACTIVE = 'ACTIVE',
  INACTIVE = 'INACTIVE',
}

export class UserListQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  query?: string;

  @IsOptional()
  @IsEnum(UserRoleName)
  role?: UserRoleName;

  @IsOptional()
  @IsEnum(UserStatusFilter)
  status?: UserStatusFilter;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100000)
  page = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize = 25;
}

export class CreateUserDto {
  @IsEmail()
  @MaxLength(320)
  email!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name!: string;

  @IsEnum(UserRoleName)
  role!: UserRoleName;

  @IsString()
  @MinLength(LOCAL_PASSWORD_MIN_LENGTH)
  @MaxLength(LOCAL_PASSWORD_MAX_LENGTH)
  @Matches(LOCAL_PASSWORD_PATTERN, { message: LOCAL_PASSWORD_POLICY_MESSAGE })
  initialPassword!: string;
}

export class UpdateUserDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @IsEnum(UserRoleName)
  role?: UserRoleName;
}

export class ResetUserPasswordDto {
  @IsString()
  @MinLength(LOCAL_PASSWORD_MIN_LENGTH)
  @MaxLength(LOCAL_PASSWORD_MAX_LENGTH)
  @Matches(LOCAL_PASSWORD_PATTERN, { message: LOCAL_PASSWORD_POLICY_MESSAGE })
  temporaryPassword!: string;
}
