import { Module } from '@nestjs/common';
import { ClinicalOneSyncModule } from '../clinical-one/clinical-one-sync.module';
import { JobsModule } from '../jobs/jobs.module';
import { SyncController } from './sync.controller';
import { SyncService } from './sync.service';
import { ClinicalOneCredentialController } from '../clinical-one/clinical-one-credential.controller';
import { ClinicalOneCredentialService } from '../clinical-one/clinical-one-credential.service';

@Module({
  imports: [JobsModule, ClinicalOneSyncModule],
  controllers: [SyncController, ClinicalOneCredentialController],
  providers: [SyncService, ClinicalOneCredentialService],
  exports: [SyncService],
})
export class SyncModule {}
