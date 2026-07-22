import { Module } from '@nestjs/common';
import { RuntimeModule } from '../runtime/runtime.module';
import { StorageModule } from '../storage/storage.module';
import { AuditController } from './audit.controller';
import { HealthController } from './health.controller';

@Module({
  imports: [RuntimeModule, StorageModule],
  controllers: [AuditController, HealthController],
})
export class OperationsModule {}
