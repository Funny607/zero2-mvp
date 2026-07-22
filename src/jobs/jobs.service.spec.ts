import { BackgroundJobType, JobStatus } from '@prisma/client';
import { JobQueueService } from './jobs.service';

describe('JobQueueService stale lease recovery', () => {
  it('returns an interrupted job to the retry queue', async () => {
    const staleJob = {
      id: 'job-1',
      type: BackgroundJobType.IMPORT_CSV,
      status: JobStatus.RUNNING,
      attemptCount: 1,
      maxAttempts: 3,
    };
    const transaction = {
      backgroundJob: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      jobAttempt: { updateMany: jest.fn() },
      importBatch: { updateMany: jest.fn() },
    };
    const prisma = {
      backgroundJob: { findMany: jest.fn().mockResolvedValue([staleJob]) },
      $transaction: jest.fn((callback: any) => callback(transaction)),
    };
    const service = new JobQueueService(prisma as any);

    await expect(service.recoverStaleJobs()).resolves.toBe(1);
    expect(transaction.backgroundJob.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: JobStatus.RETRY_WAIT }),
      }),
    );
    expect(transaction.importBatch.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: JobStatus.PENDING }),
      }),
    );
  });

  it('enqueues and audits a manual Stage 1 recalculation', async () => {
    const job = {
      id: 'job-status-1',
      type: BackgroundJobType.RECALCULATE_STATUS,
      status: JobStatus.PENDING,
    };
    const transaction = {
      backgroundJob: { create: jest.fn().mockResolvedValue(job) },
      auditLog: { create: jest.fn() },
    };
    const prisma = {
      $transaction: jest.fn((callback: any) => callback(transaction)),
    };
    const service = new JobQueueService(prisma as any);

    await expect(
      service.enqueueStatusRecalculation({
        requestedBy: { id: 'user-1' } as any,
        asOf: new Date('2026-07-21T00:00:00.000Z'),
        stageKey: 'stage1',
      }),
    ).resolves.toBe(job);

    expect(transaction.backgroundJob.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          type: BackgroundJobType.RECALCULATE_STATUS,
          requestedById: 'user-1',
          payloadJson: {
            stageKey: 'stage1',
            asOf: '2026-07-21T00:00:00.000Z',
          },
        }),
      }),
    );
    expect(transaction.auditLog.create).toHaveBeenCalled();
  });

  it('uses a calendar dedupe key for the daily scheduled job', async () => {
    const service = new JobQueueService({} as any);
    const enqueue = jest
      .spyOn(service, 'enqueueStatusRecalculation')
      .mockResolvedValue({ id: 'job-daily' } as any);

    await service.enqueueDailyStatusRecalculation(
      new Date('2026-07-21T05:00:00.000Z'),
    );

    expect(enqueue).toHaveBeenCalledWith(
      expect.objectContaining({
        stageKey: 'stage1',
        dedupeKey: 'daily-status:stage1:2026-07-21',
      }),
    );
  });
});
