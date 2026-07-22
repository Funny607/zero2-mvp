import { NotImplementedException } from '@nestjs/common';
import { SyncService } from './sync.service';

describe('SyncService runtime guard', () => {
  const originalNodeEnv = process.env.NODE_ENV;
  const originalMockSetting = process.env.MOCK_C1_SYNC;

  afterEach(() => {
    process.env.NODE_ENV = originalNodeEnv;
    process.env.MOCK_C1_SYNC = originalMockSetting;
  });

  it('never permits the mock writer in production', async () => {
    process.env.NODE_ENV = 'production';
    process.env.MOCK_C1_SYNC = 'true';
    const service = new SyncService({} as any, {} as any);
    await expect(service.refresh({} as any, { mode: 'mock' })).rejects.toBeInstanceOf(
      NotImplementedException,
    );
  });
});
