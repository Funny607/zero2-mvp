import { Module } from '@nestjs/common';
import { ExportController } from './export.controller';
import { SubjectsController } from './subjects.controller';
import { SubjectsService } from './subjects.service';
import { StatusRecalculationJobHandler } from '../projections/status-recalculation-job.handler';

@Module({
  controllers: [SubjectsController, ExportController],
  providers: [SubjectsService, StatusRecalculationJobHandler],
  exports: [SubjectsService, StatusRecalculationJobHandler],
})
export class SubjectsModule {}
