import { Module } from '@nestjs/common';
import { JobsModule } from '../jobs/jobs.module';
import { StorageModule } from '../storage/storage.module';
import { ImportController } from './import.controller';
import { ImportJobHandler } from './import-job.handler';
import { ImportProcessorService } from './import-processor.service';
import { ImportService } from './import.service';
import { SubjectsModule } from './subjects.module';
import { UploadCleanupOnErrorInterceptor } from './upload-cleanup.interceptor';
import { ReportsModule } from '../reports/reports.module';

@Module({
  imports: [SubjectsModule, JobsModule, StorageModule, ReportsModule],
  controllers: [ImportController],
  providers: [
    ImportService,
    ImportProcessorService,
    ImportJobHandler,
    UploadCleanupOnErrorInterceptor,
  ],
  exports: [ImportService, ImportJobHandler],
})
export class ImportModule {}
