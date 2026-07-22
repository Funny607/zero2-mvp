import { Module } from '@nestjs/common';
import { ReportsController, SubjectReportsController } from './reports.controller';
import { ReportsService } from './reports.service';

@Module({
  controllers: [SubjectReportsController, ReportsController],
  providers: [ReportsService],
  exports: [ReportsService],
})
export class ReportsModule {}
