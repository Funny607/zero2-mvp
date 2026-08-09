import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  Matches,
  Max,
  Min,
  ValidateIf,
} from 'class-validator';
import {
  ClinicalOneSyncExecution,
  ClinicalOneSyncSource,
  JobStatus,
} from '@prisma/client';
import { ISO_TIMESTAMP_WITH_TIMEZONE_PATTERN } from '../utils/value.util';
import { CLINICAL_ONE_SCHEDULE_INTERVAL_MINUTES } from '../config/clinical-one-schedule.constants';

export class TriggerClinicalOneSyncDto {
  @IsOptional()
  @IsEnum(ClinicalOneSyncExecution)
  execution: ClinicalOneSyncExecution = ClinicalOneSyncExecution.INCREMENTAL;

  @ValidateIf(
    (value: TriggerClinicalOneSyncDto) =>
      value.execution === ClinicalOneSyncExecution.REPROCESS,
  )
  @IsISO8601({ strict: true })
  @Matches(ISO_TIMESTAMP_WITH_TIMEZONE_PATTERN, {
    message: 'windowStart must include an explicit timezone',
  })
  windowStart?: string;

  @ValidateIf(
    (value: TriggerClinicalOneSyncDto) =>
      value.execution === ClinicalOneSyncExecution.REPROCESS,
  )
  @IsISO8601({ strict: true })
  @Matches(ISO_TIMESTAMP_WITH_TIMEZONE_PATTERN, {
    message: 'windowEnd must include an explicit timezone',
  })
  windowEnd?: string;
}

export class UpdateClinicalOneScheduleDto {
  @IsBoolean()
  enabled!: boolean;

  @Type(() => Number)
  @IsInt()
  @IsIn([...CLINICAL_ONE_SCHEDULE_INTERVAL_MINUTES])
  intervalMinutes!: number;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(600)
  overlapSeconds!: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(44_640)
  initialLookbackMinutes!: number;
}

export class UpdateClinicalOneMappingDto {
  @Matches(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/)
  mappingVersion!: string;
}

export class ClinicalOneSyncRunQueryDto {
  @IsOptional()
  @IsEnum(JobStatus)
  status?: JobStatus;

  @IsOptional()
  @IsEnum(ClinicalOneSyncExecution)
  execution?: ClinicalOneSyncExecution;

  @IsOptional()
  @IsEnum(ClinicalOneSyncSource)
  source?: ClinicalOneSyncSource;

  @IsOptional()
  @IsIn(['MANUAL', 'SCHEDULED'])
  trigger?: 'MANUAL' | 'SCHEDULED';

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize = 25;
}
