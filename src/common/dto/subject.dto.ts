import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDefined,
  IsIn,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
  IsInt,
} from 'class-validator';

export class SubjectListQueryDto {
  @IsOptional() page?: unknown;
  @IsOptional() pageSize?: unknown;
  @IsOptional() search?: unknown;
  @IsOptional() nsc?: unknown;
  @IsOptional() nscAssignment?: unknown;
  @IsOptional() showHidden?: unknown;
  @IsOptional() isHidden?: unknown;
  @IsOptional() site?: unknown;
  @IsOptional() siteCode?: unknown;
  @IsOptional() overallStatus?: unknown;
  @IsOptional() status?: unknown;
  @IsOptional() trafficLight?: unknown;
  @IsOptional() assignmentState?: unknown;
  @IsOptional() centralReviewStatus?: unknown;
  @IsOptional() registrationDateFrom?: unknown;
  @IsOptional() registrationDateTo?: unknown;
  @IsOptional() dueDateFrom?: unknown;
  @IsOptional() dueDateTo?: unknown;
  @IsOptional() sort?: unknown;
  @IsOptional() sortBy?: unknown;
  @IsOptional() sortOrder?: unknown;
}

export class ManualFieldDto {
  @IsIn(['nsc'])
  key!: 'nsc';

  @IsDefined()
  value!: unknown;
}

export class UpdateManualFieldsDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(1)
  @ValidateNested({ each: true })
  @Type(() => ManualFieldDto)
  fields!: ManualFieldDto[];

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  reason?: string;
}

export class CreateFieldOverrideDto {
  @IsIn(['central_review_due_date'])
  fieldKey!: 'central_review_due_date';

  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'value must be a calendar date in YYYY-MM-DD format',
  })
  @MaxLength(100)
  value!: string;

  @IsString()
  @MaxLength(2000)
  reason!: string;
}

export class DeactivateFieldOverrideDto {
  @IsString()
  @MaxLength(2000)
  reason!: string;
}

export class FieldOverrideHistoryQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100_000)
  page = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize = 25;

  @IsOptional()
  @IsIn(['all', 'active', 'inactive'])
  status: 'all' | 'active' | 'inactive' = 'all';
}

export class SubjectHistoryQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100_000)
  page = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize = 25;

  @IsOptional()
  @IsString()
  @Matches(/^[A-Z][A-Z0-9_]{0,99}$/)
  action?: string;
}

export class SetSubjectHiddenDto {
  @IsBoolean()
  isHidden!: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  reason?: string;
}
