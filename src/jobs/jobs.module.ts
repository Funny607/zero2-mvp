import { Module } from '@nestjs/common';
import { ClinicalOneSyncModule } from '../clinical-one/clinical-one-sync.module';
import { ObservabilityModule } from '../observability/observability.module';
import { JobsController } from './jobs.controller';
import { JobQueueService } from './jobs.service';

@Module({
  imports: [ClinicalOneSyncModule, ObservabilityModule],
  controllers: [JobsController],
  providers: [JobQueueService],
  exports: [JobQueueService],
})
export class JobsModule {}
