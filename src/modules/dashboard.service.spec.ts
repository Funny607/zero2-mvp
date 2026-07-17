import { DashboardService, newestCompletedAt } from './dashboard.service';

describe('dashboard last synchronization time', () => {
  it('returns the newest completion across API sync and file import', () => {
    const older = new Date('2026-06-14T00:00:00.000Z');
    const newer = new Date('2026-06-15T00:00:00.000Z');
    expect(newestCompletedAt(older, newer)).toEqual(newer);
    expect(newestCompletedAt(newer, older)).toEqual(newer);
    expect(newestCompletedAt(undefined, null)).toBeNull();
  });

  it('does not let an older successful sync hide a newer import', async () => {
    const prisma = {
      subject: { count: jest.fn().mockResolvedValue(0) },
      syncJob: {
        findFirst: jest.fn().mockResolvedValue({
          finishedAt: new Date('2026-06-14T00:00:00.000Z'),
        }),
      },
      importBatch: {
        findFirst: jest.fn().mockResolvedValue({
          finishedAt: new Date('2026-06-15T00:00:00.000Z'),
        }),
      },
    };
    const result = await new DashboardService(prisma as any).summary();
    expect(result.lastSyncAt).toEqual(new Date('2026-06-15T00:00:00.000Z'));
  });
});
