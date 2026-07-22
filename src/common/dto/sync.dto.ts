import { IsIn, IsOptional } from 'class-validator';

export class SyncRefreshDto {
  @IsOptional()
  @IsIn(['mock'])
  mode?: 'mock';
}
