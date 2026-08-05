import { Test } from '@nestjs/testing';
import { PrismaService } from '../prisma.service';
import { ApiClinicalOneSyncSource } from './api-clinical-one-sync.source';
import { ClinicalOneSyncJobHandler } from './clinical-one-sync-job.handler';
import { ClinicalOneSyncModule } from './clinical-one-sync.module';
import { ClinicalOneSnapshotProjectionService } from './clinical-one-snapshot-projection.service';

describe('ClinicalOneSyncModule', () => {
  it('composes the API adapter without loading credentials at startup', async () => {
    const module = await Test.createTestingModule({
      imports: [ClinicalOneSyncModule],
    })
      .overrideProvider(PrismaService)
      .useValue({})
      .compile();

    expect(module.get(ApiClinicalOneSyncSource)).toBeDefined();
    expect(module.get(ClinicalOneSyncJobHandler)).toBeDefined();
    expect(module.get(ClinicalOneSnapshotProjectionService)).toBeDefined();

    await module.close();
  });
});
