import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDefined,
  IsEnum,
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
import {
  FilterOperator,
  FilterSourceKind,
  ValueType,
} from '@prisma/client';

const KEY_PATTERN = /^[a-z][a-z0-9_-]{0,63}$/;

export class ConfigurationProfileDocumentDto {
  @IsString()
  @Matches(KEY_PATTERN)
  key!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(200)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string | null;
}

export class FilterDefinitionInputDto {
  @IsString()
  @Matches(KEY_PATTERN)
  key!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(200)
  label!: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string | null;

  @IsEnum(FilterSourceKind)
  sourceKind!: FilterSourceKind;

  @IsString()
  @Matches(KEY_PATTERN)
  fieldKey!: string;

  @IsOptional()
  @IsString()
  @Matches(KEY_PATTERN)
  stageKey?: string | null;

  @IsEnum(FilterOperator)
  operator!: FilterOperator;

  @IsEnum(ValueType)
  valueType!: ValueType;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  allowedValues?: unknown[] | null;

  @IsOptional()
  @IsBoolean()
  isEnabled = true;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100000)
  displayOrder = 0;
}

export class PatchFilterDefinitionDto {
  @IsOptional()
  @IsString()
  @Matches(KEY_PATTERN)
  key?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  label?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string | null;

  @IsOptional()
  @IsEnum(FilterSourceKind)
  sourceKind?: FilterSourceKind;

  @IsOptional()
  @IsString()
  @Matches(KEY_PATTERN)
  fieldKey?: string;

  @IsOptional()
  @IsString()
  @Matches(KEY_PATTERN)
  stageKey?: string | null;

  @IsOptional()
  @IsEnum(FilterOperator)
  operator?: FilterOperator;

  @IsOptional()
  @IsEnum(ValueType)
  valueType?: ValueType;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  allowedValues?: unknown[] | null;

  @IsOptional()
  @IsBoolean()
  isEnabled?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100000)
  displayOrder?: number;
}

export class ImportConfigurationDocumentDto {
  @IsString()
  @Matches(/^1\.0$/)
  schemaVersion!: string;

  @IsDefined()
  @ValidateNested()
  @Type(() => ConfigurationProfileDocumentDto)
  profile!: ConfigurationProfileDocumentDto;

  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => FilterDefinitionInputDto)
  filters!: FilterDefinitionInputDto[];
}

export class CreateConfigurationProfileDto {
  @IsString()
  @Matches(KEY_PATTERN)
  key!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(200)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string | null;
}

export class CreateConfigurationVersionDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  sourceVersion?: number;
}

export class RollbackConfigurationDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  versionNumber!: number;
}

export class ConfigurationVersionQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  version?: number;
}

export class ConfiguredFilterValueDto {
  @IsString()
  @Matches(KEY_PATTERN)
  key!: string;

  @IsDefined()
  value!: unknown;
}

export class ConfiguredSubjectQueryDto {
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => ConfiguredFilterValueDto)
  filters: ConfiguredFilterValueDto[] = [];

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

  @IsOptional()
  @IsString()
  @MaxLength(50)
  sortBy?: string;

  @IsOptional()
  @IsString()
  @Matches(/^(asc|desc)$/i)
  sortOrder?: string;
}
