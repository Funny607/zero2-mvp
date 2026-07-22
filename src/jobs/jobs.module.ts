import { Module } from '@nestjs/common';
import { JobsController } from './jobs.controller';
import { JobQueueService } from './jobs.service';

@Module({
  controllers: [JobsController],
  providers: [JobQueueService],
  exports: [JobQueueService],
})
export class JobsModule {}
