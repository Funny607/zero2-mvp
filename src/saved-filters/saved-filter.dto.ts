import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { ConfiguredFilterValueDto } from '../configuration/configuration.dto';
import { SUBJECT_SORT_FIELDS } from '../modules/subject-query';

const KEY_PATTERN = /^[a-z][a-z0-9_-]{0,63}$/;
const SORT_ORDERS = ['asc', 'desc'] as const;

export class SavedFilterListQueryDto {
  @IsString()
  @Matches(KEY_PATTERN)
  profileKey!: string;
}

export class CreateSavedFilterDto {
  @IsString()
  @Matches(KEY_PATTERN)
  profileKey!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(100)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string | null;

  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => ConfiguredFilterValueDto)
  filters: ConfiguredFilterValueDto[] = [];

  @IsOptional()
  @IsString()
  @IsIn(SUBJECT_SORT_FIELDS)
  sortBy?: string;

  @IsOptional()
  @IsString()
  @IsIn(SORT_ORDERS)
  sortOrder?: string;

  @IsOptional()
  @IsBoolean()
  isDefault?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100000)
  displayOrder?: number;
}

export class UpdateSavedFilterDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  expectedRevision!: number;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string | null;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => ConfiguredFilterValueDto)
  filters?: ConfiguredFilterValueDto[];

  @IsOptional()
  @IsString()
  @IsIn(SUBJECT_SORT_FIELDS)
  sortBy?: string;

  @IsOptional()
  @IsString()
  @IsIn(SORT_ORDERS)
  sortOrder?: string;

  @IsOptional()
  @IsBoolean()
  isDefault?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100000)
  displayOrder?: number;
}

export class SavedFilterRevisionDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  expectedRevision!: number;
}

export class ExecuteSavedFilterDto {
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
