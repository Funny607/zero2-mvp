import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsDefined,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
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

export class ExportSubjectSelectionDto {
  @IsArray()
  @ArrayMaxSize(2000)
  @IsUUID('all', { each: true })
  subjectIds!: string[];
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
