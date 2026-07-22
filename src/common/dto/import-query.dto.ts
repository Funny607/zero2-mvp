import { Transform } from 'class-transformer';
import { IsIn, IsOptional } from 'class-validator';

export class ImportRequestQueryDto {
  @IsOptional()
  @Transform(({ value }) => String(value).trim().toLowerCase())
  @IsIn(['async'])
  mode?: 'async';
}
