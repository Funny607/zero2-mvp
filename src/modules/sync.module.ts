import { Module } from '@nestjs/common';
import { SubjectsModule } from './subjects.module';
import { SyncController } from './sync.controller';
import { SyncService } from './sync.service';

@Module({
  imports: [SubjectsModule],
  controllers: [SyncController],
  providers: [SyncService],
})
export class SyncModule {}
