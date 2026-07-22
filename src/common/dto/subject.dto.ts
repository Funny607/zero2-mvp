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
  MaxLength,
  ValidateNested,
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
  @MaxLength(100)
  value!: string;

  @IsString()
  @MaxLength(2000)
  reason!: string;
}

export class SetSubjectHiddenDto {
  @IsBoolean()
  isHidden!: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  reason?: string;
}
