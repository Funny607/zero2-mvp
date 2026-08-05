import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module';
import { ApiClinicalOneSyncSource } from './api-clinical-one-sync.source';
import { ClinicalOneModule } from './clinical-one.module';
import { ClinicalOneMappingProvider } from './clinical-one-mapping.provider';
import { ClinicalOneSnapshotProjectionService } from './clinical-one-snapshot-projection.service';
import { ClinicalOneSyncJobHandler } from './clinical-one-sync-job.handler';
import { ClinicalOneSyncPersistenceService } from './clinical-one-sync.persistence';
import { FixtureClinicalOneSyncSource } from './fixture-clinical-one-sync.source';

@Module({
  imports: [DatabaseModule, ClinicalOneModule],
  providers: [
    ClinicalOneSyncJobHandler,
    ClinicalOneSyncPersistenceService,
    FixtureClinicalOneSyncSource,
    ClinicalOneMappingProvider,
    ApiClinicalOneSyncSource,
    ClinicalOneSnapshotProjectionService,
  ],
  exports: [ClinicalOneSyncJobHandler, ClinicalOneMappingProvider],
})
export class ClinicalOneSyncModule {}
