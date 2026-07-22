import { IsOptional, IsString, Matches, MaxLength } from 'class-validator';

export class EnqueueStatusRecalculationDto {
  @IsOptional()
  @IsString()
  @Matches(/^stage1$/)
  stageKey = 'stage1' as const;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  asOf?: string;
}
