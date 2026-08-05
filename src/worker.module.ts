import { Module } from '@nestjs/common';
import { DatabaseModule } from './database/database.module';
import { JobsModule } from './jobs/jobs.module';
import { WorkerService } from './jobs/worker.service';
import { ImportModule } from './modules/import.module';
import { SubjectsModule } from './modules/subjects.module';
import { RuntimeModule } from './runtime/runtime.module';
import { ClinicalOneSyncModule } from './clinical-one/clinical-one-sync.module';
import { SyncModule } from './modules/sync.module';

@Module({
  imports: [
    DatabaseModule,
    JobsModule,
    ImportModule,
    SubjectsModule,
    RuntimeModule,
    ClinicalOneSyncModule,
    SyncModule,
  ],
  providers: [WorkerService],
})
export class WorkerModule {}
