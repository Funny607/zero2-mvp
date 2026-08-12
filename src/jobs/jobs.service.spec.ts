import {
  BackgroundJobType,
  ClinicalOneSyncExecution,
  ClinicalOneSyncSource,
  JobStatus,
  UserRoleName,
} from '@prisma/client';
import { ClinicalOneSyncError } from '../clinical-one/clinical-one.errors';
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
      clinicalOneSyncRun: { updateMany: jest.fn() },
      clinicalOneSyncCursor: { updateMany: jest.fn() },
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
    expect(transaction.clinicalOneSyncRun.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ lastErrorCode: 'WORKER_LEASE_EXPIRED' }),
      }),
    );
    expect(transaction.clinicalOneSyncCursor.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { leaseJobId: null, leaseExpiresAt: null },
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

  it('enqueues one durable fixture sync job and its run record', async () => {
    const job = {
      id: 'job-c1-1',
      type: BackgroundJobType.C1_INCREMENTAL_SYNC,
      status: JobStatus.PENDING,
    };
    const transaction = {
      $queryRaw: jest.fn().mockResolvedValue([]),
      backgroundJob: {
        findFirst: jest.fn().mockResolvedValue(null),
        upsert: jest.fn().mockResolvedValue(job),
      },
      clinicalOneSyncRun: { upsert: jest.fn() },
      auditLog: { create: jest.fn() },
    };
    const prisma = {
      $transaction: jest.fn((callback: any) => callback(transaction)),
    };
    const service = new JobQueueService(prisma as any);

    await expect(
      service.enqueueClinicalOneSync({
        requestedBy: { id: 'user-1' } as any,
        studyId: 'ABCDEF1234567890ABCDEF1234567890',
        mode: 'test',
        windowStart: new Date('2026-08-03T00:00:00.000Z'),
        windowEnd: new Date('2026-08-03T00:10:00.000Z'),
      }),
    ).resolves.toBe(job);

    expect(transaction.backgroundJob.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          dedupeKey:
            'c1:INCREMENTAL:FIXTURE:ABCDEF1234567890ABCDEF1234567890:test:2026-08-03T00:00:00.000Z:2026-08-03T00:10:00.000Z:fixture-v1',
        },
        create: expect.objectContaining({
          type: BackgroundJobType.C1_INCREMENTAL_SYNC,
          payloadJson: expect.objectContaining({
            source: ClinicalOneSyncSource.FIXTURE,
            execution: ClinicalOneSyncExecution.INCREMENTAL,
            mode: 'test',
          }),
        }),
      }),
    );
    expect(transaction.clinicalOneSyncRun.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({
          jobId: 'job-c1-1',
          execution: ClinicalOneSyncExecution.INCREMENTAL,
        }),
      }),
    );
    expect(transaction.auditLog.create).toHaveBeenCalled();
  });

  it('does not allow an API-backed sync job while the gate is disabled', () => {
    const service = new JobQueueService({} as any);

    expect(() =>
      service.enqueueClinicalOneSync({
        studyId: 'ABCDEF1234567890ABCDEF1234567890',
        mode: 'test',
        source: ClinicalOneSyncSource.API,
        windowStart: new Date('2026-08-03T00:00:00.000Z'),
        windowEnd: new Date('2026-08-03T00:10:00.000Z'),
      }),
    ).toThrow('API sync source is not enabled');
  });

  it('allows an API job identity only after the explicit runtime gate is enabled', async () => {
    const original = process.env.C1_API_SYNC_ENABLED;
    process.env.C1_API_SYNC_ENABLED = 'true';
    const job = {
      id: 'job-c1-api',
      type: BackgroundJobType.C1_INCREMENTAL_SYNC,
      status: JobStatus.PENDING,
    };
    const transaction = {
      $queryRaw: jest.fn().mockResolvedValue([]),
      backgroundJob: {
        findFirst: jest.fn().mockResolvedValue(null),
        upsert: jest.fn().mockResolvedValue(job),
      },
      clinicalOneSyncRun: { upsert: jest.fn() },
      auditLog: { create: jest.fn() },
    };
    const service = new JobQueueService({
      $transaction: jest.fn((callback: any) => callback(transaction)),
    } as any);

    try {
      await expect(
        service.enqueueClinicalOneSync({
          studyId: 'ABCDEF1234567890ABCDEF1234567890',
          mode: 'test',
          source: ClinicalOneSyncSource.API,
          mappingVersion: 'published-v1',
          windowStart: new Date('2026-08-03T00:00:00.000Z'),
          windowEnd: new Date('2026-08-03T00:10:00.000Z'),
        }),
      ).resolves.toBe(job);
    } finally {
      if (original === undefined) delete process.env.C1_API_SYNC_ENABLED;
      else process.env.C1_API_SYNC_ENABLED = original;
    }
  });

  it('creates a distinct reprocess job identity for the same source window', async () => {
    const job = {
      id: 'job-c1-reprocess',
      type: BackgroundJobType.C1_INCREMENTAL_SYNC,
      status: JobStatus.PENDING,
    };
    const transaction = {
      $queryRaw: jest.fn().mockResolvedValue([]),
      backgroundJob: {
        findFirst: jest.fn().mockResolvedValue(null),
        upsert: jest.fn().mockResolvedValue(job),
      },
      clinicalOneSyncRun: { upsert: jest.fn() },
      auditLog: { create: jest.fn() },
    };
    const service = new JobQueueService({
      $transaction: jest.fn((callback: any) => callback(transaction)),
    } as any);

    await service.enqueueClinicalOneSync({
      studyId: 'ABCDEF1234567890ABCDEF1234567890',
      mode: 'test',
      execution: ClinicalOneSyncExecution.REPROCESS,
      mappingVersion: 'fixture-v2',
      windowStart: new Date('2026-08-03T00:00:00.000Z'),
      windowEnd: new Date('2026-08-03T00:10:00.000Z'),
    });

    expect(transaction.backgroundJob.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          dedupeKey:
            'c1:REPROCESS:FIXTURE:ABCDEF1234567890ABCDEF1234567890:test:2026-08-03T00:00:00.000Z:2026-08-03T00:10:00.000Z:fixture-v2',
        },
      }),
    );
  });

  it('takes a database advisory lock before rejecting a different active sync window', async () => {
    const activeJob = {
      id: 'active-job',
      type: BackgroundJobType.C1_INCREMENTAL_SYNC,
      status: JobStatus.RUNNING,
    };
    const transaction = {
      $queryRaw: jest.fn().mockResolvedValue([]),
      backgroundJob: {
        findFirst: jest.fn().mockResolvedValue(activeJob),
        upsert: jest.fn(),
      },
    };
    const service = new JobQueueService({
      $transaction: jest.fn((callback: any) => callback(transaction)),
    } as any);

    await expect(service.enqueueClinicalOneSync({
      studyId: 'ABCDEF1234567890ABCDEF1234567890',
      mode: 'test',
      windowStart: new Date('2026-08-03T01:00:00.000Z'),
      windowEnd: new Date('2026-08-03T01:10:00.000Z'),
      rejectWhenActive: true,
    })).rejects.toThrow('already queued or running');

    expect(transaction.$queryRaw).toHaveBeenCalledTimes(1);
    expect(transaction.$queryRaw.mock.calls[0][0].join(' ')).toContain(
      'pg_advisory_xact_lock(hashtextextended(',
    );
    expect(transaction.$queryRaw.mock.calls[0][0].join(' ')).toContain(
      ')::text',
    );
    expect(transaction.backgroundJob.findFirst).toHaveBeenCalledTimes(1);
    expect(transaction.backgroundJob.upsert).not.toHaveBeenCalled();
  });

  it('renews a running job lease independently of row progress', async () => {
    const prisma = {
      backgroundJob: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      jobAttempt: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    };
    const service = new JobQueueService(prisma as any);

    await expect(service.heartbeatLease('job-1', 'worker-1')).resolves.toBe(true);
    expect(prisma.backgroundJob.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'job-1', status: JobStatus.RUNNING, lockedBy: 'worker-1' },
        data: { heartbeatAt: expect.any(Date) },
      }),
    );
    expect(prisma.jobAttempt.updateMany).toHaveBeenCalled();
  });

  it('does not recover a stale job while its lease owner still has a fresh worker heartbeat', async () => {
    const staleJob = {
      id: 'job-live-worker',
      type: BackgroundJobType.IMPORT_CSV,
      status: JobStatus.RUNNING,
      attemptCount: 1,
      maxAttempts: 3,
      lockedBy: 'worker-live',
    };
    const transaction = {
      workerHeartbeat: {
        findFirst: jest.fn().mockResolvedValue({ instanceId: 'instance-live' }),
      },
      backgroundJob: { updateMany: jest.fn() },
    };
    const service = new JobQueueService({
      backgroundJob: { findMany: jest.fn().mockResolvedValue([staleJob]) },
      $transaction: jest.fn((callback: any) => callback(transaction)),
    } as any);

    await expect(service.recoverStaleJobs()).resolves.toBe(0);
    expect(transaction.workerHeartbeat.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          workerId: 'worker-live',
          currentJobId: 'job-live-worker',
        }),
      }),
    );
    expect(transaction.backgroundJob.updateMany).not.toHaveBeenCalled();
  });

  it('preserves a sanitized sync failure code when the worker schedules retry', async () => {
    const transaction = {
      backgroundJob: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'job-c1-1',
          status: JobStatus.RUNNING,
          lockedBy: 'worker-1',
          attemptCount: 1,
          maxAttempts: 3,
        }),
        update: jest.fn().mockResolvedValue({
          id: 'job-c1-1',
          status: JobStatus.RETRY_WAIT,
        }),
      },
      jobAttempt: { updateMany: jest.fn() },
      importBatch: { updateMany: jest.fn() },
      clinicalOneSyncRun: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'run-1',
          lastErrorCode: 'SUBJECT_SNAPSHOT_FAILED',
        }),
        update: jest.fn(),
      },
      clinicalOneSyncCursor: { updateMany: jest.fn() },
    };
    const prisma = {
      $transaction: jest.fn((callback: any) => callback(transaction)),
    };
    const service = new JobQueueService(prisma as any);

    await service.fail(
      'job-c1-1',
      'worker-1',
      new Error('Clinical One sync failed (SUBJECT_SNAPSHOT_FAILED)'),
    );

    expect(transaction.clinicalOneSyncRun.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          lastErrorCode: 'SUBJECT_SNAPSHOT_FAILED',
        }),
      }),
    );
    expect(transaction.clinicalOneSyncCursor.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { leaseJobId: null, leaseExpiresAt: null },
      }),
    );
  });

  it('does not retry an explicitly non-retryable Clinical One gate failure', async () => {
    const transaction = {
      backgroundJob: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'job-c1-gated',
          status: JobStatus.RUNNING,
          lockedBy: 'worker-1',
          attemptCount: 1,
          maxAttempts: 3,
        }),
        update: jest.fn().mockResolvedValue({
          id: 'job-c1-gated',
          status: JobStatus.FAILED,
        }),
      },
      jobAttempt: { updateMany: jest.fn() },
      importBatch: { updateMany: jest.fn() },
      clinicalOneSyncRun: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'run-gated',
          lastErrorCode: 'UAT_ACCEPTANCE_NOT_CONFIGURED',
        }),
        update: jest.fn(),
      },
      clinicalOneSyncCursor: { updateMany: jest.fn() },
    };
    const service = new JobQueueService({
      $transaction: jest.fn((callback: any) => callback(transaction)),
    } as any);

    await service.fail(
      'job-c1-gated',
      'worker-1',
      new ClinicalOneSyncError('UAT_ACCEPTANCE_NOT_CONFIGURED', false),
    );

    expect(transaction.backgroundJob.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: JobStatus.FAILED,
          finishedAt: expect.any(Date),
        }),
      }),
    );
  });

  it.each([
    BackgroundJobType.C1_INCREMENTAL_SYNC,
    BackgroundJobType.RECALCULATE_STATUS,
  ])('denies a data manager from retrying a %s job', async (type) => {
    const transaction = {
      backgroundJob: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'job-protected-1',
          type,
          status: JobStatus.FAILED,
        }),
        update: jest.fn(),
      },
    };
    const service = new JobQueueService({
      $transaction: jest.fn((callback: any) => callback(transaction)),
    } as any);

    await expect(
      service.retry('job-protected-1', {
        id: 'user-1',
        role: UserRoleName.DATA_MANAGER,
      } as any),
    ).rejects.toThrow('Insufficient permission');
    expect(transaction.backgroundJob.update).not.toHaveBeenCalled();
  });

  it('allows an NCC monitor with sync trigger permission to retry a sync job', async () => {
    const current = {
      id: 'job-c1-retry',
      type: BackgroundJobType.C1_INCREMENTAL_SYNC,
      status: JobStatus.FAILED,
      maxAttempts: 3,
      attemptCount: 3,
      payloadJson: {
        studyId: 'ABCDEF1234567890ABCDEF1234567890',
        mode: 'test',
        source: ClinicalOneSyncSource.FIXTURE,
        execution: ClinicalOneSyncExecution.INCREMENTAL,
        trigger: 'MANUAL',
        mappingVersion: 'fixture-v1',
        windowStart: '2026-08-03T00:00:00.000Z',
        windowEnd: '2026-08-03T00:10:00.000Z',
      },
    };
    const transaction = {
      $queryRaw: jest.fn().mockResolvedValue([]),
      backgroundJob: {
        findUnique: jest.fn().mockResolvedValue(current),
        findFirst: jest.fn().mockResolvedValue(null),
        update: jest.fn().mockResolvedValue({
          ...current,
          status: JobStatus.PENDING,
        }),
      },
      importBatch: { updateMany: jest.fn() },
      clinicalOneSyncRun: { updateMany: jest.fn() },
      clinicalOneSyncCursor: { updateMany: jest.fn() },
      auditLog: { create: jest.fn() },
    };
    const service = new JobQueueService({
      $transaction: jest.fn((callback: any) => callback(transaction)),
    } as any);

    await expect(
      service.retry('job-c1-retry', {
        id: 'user-1',
        role: UserRoleName.NCC_MONITOR,
      } as any),
    ).resolves.toMatchObject({ status: JobStatus.PENDING });
    expect(transaction.clinicalOneSyncRun.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: JobStatus.PENDING }),
      }),
    );
  });

  it('blocks a generic API job retry when UAT acceptance is rejected', async () => {
    const current = {
      id: 'job-c1-api-retry',
      type: BackgroundJobType.C1_INCREMENTAL_SYNC,
      status: JobStatus.FAILED,
      maxAttempts: 3,
      attemptCount: 1,
      payloadJson: {
        studyId: 'ABCDEF1234567890ABCDEF1234567890',
        mode: 'test',
        source: ClinicalOneSyncSource.API,
        execution: ClinicalOneSyncExecution.INCREMENTAL,
        trigger: 'MANUAL',
        mappingVersion: 'zero2-test-stage1-1.0.0.37-v4',
        windowStart: '2026-08-03T00:00:00.000Z',
        windowEnd: '2026-08-03T00:10:00.000Z',
      },
    };
    const transaction = {
      $queryRaw: jest.fn().mockResolvedValue([]),
      backgroundJob: {
        findUnique: jest.fn().mockResolvedValue(current),
        findFirst: jest.fn().mockResolvedValue(null),
        update: jest.fn(),
      },
    };
    const acceptance = {
      assertAuthorized: jest
        .fn()
        .mockRejectedValue(
          new ClinicalOneSyncError('UAT_ACCEPTANCE_NOT_CONFIGURED', false),
        ),
    };
    const service = new JobQueueService(
      {
        $transaction: jest.fn((callback: any) => callback(transaction)),
      } as any,
      acceptance as any,
    );

    await expect(
      service.retry('job-c1-api-retry', {
        id: 'user-1',
        role: UserRoleName.NCC_MONITOR,
      } as any),
    ).rejects.toThrow('UAT_ACCEPTANCE_NOT_CONFIGURED');
    expect(transaction.backgroundJob.update).not.toHaveBeenCalled();
  });

  it('rejects a Clinical One retry while another profile job is active', async () => {
    const current = {
      id: 'job-c1-retry-conflict',
      type: BackgroundJobType.C1_INCREMENTAL_SYNC,
      status: JobStatus.FAILED,
      maxAttempts: 3,
      attemptCount: 3,
      payloadJson: {
        studyId: 'ABCDEF1234567890ABCDEF1234567890',
        mode: 'test',
        source: ClinicalOneSyncSource.FIXTURE,
        execution: ClinicalOneSyncExecution.INCREMENTAL,
        trigger: 'MANUAL',
        mappingVersion: 'fixture-v1',
        windowStart: '2026-08-03T00:00:00.000Z',
        windowEnd: '2026-08-03T00:10:00.000Z',
      },
    };
    const transaction = {
      $queryRaw: jest.fn().mockResolvedValue([]),
      backgroundJob: {
        findUnique: jest.fn().mockResolvedValue(current),
        findFirst: jest.fn().mockResolvedValue({ id: 'job-active' }),
        update: jest.fn(),
      },
    };
    const service = new JobQueueService({
      $transaction: jest.fn((callback: any) => callback(transaction)),
    } as any);

    await expect(
      service.retry(current.id, {
        id: 'user-1',
        role: UserRoleName.NCC_MONITOR,
      } as any),
    ).rejects.toThrow('already queued or running');
    expect(transaction.$queryRaw).toHaveBeenCalledTimes(1);
    expect(transaction.$queryRaw.mock.calls[0][0].join(' ')).toContain(
      'pg_advisory_xact_lock(hashtextextended(',
    );
    expect(transaction.$queryRaw.mock.calls[0][0].join(' ')).toContain(
      ')::text',
    );
    expect(transaction.backgroundJob.update).not.toHaveBeenCalled();
  });

  it('allows a data manager to retry an import job', async () => {
    const current = {
      id: 'job-import-1',
      type: BackgroundJobType.IMPORT_CSV,
      status: JobStatus.FAILED,
      maxAttempts: 3,
      attemptCount: 3,
    };
    const transaction = {
      backgroundJob: {
        findUnique: jest.fn().mockResolvedValue(current),
        update: jest.fn().mockResolvedValue({ ...current, status: JobStatus.PENDING }),
      },
      importBatch: { updateMany: jest.fn() },
      clinicalOneSyncRun: { updateMany: jest.fn() },
      clinicalOneSyncCursor: { updateMany: jest.fn() },
      auditLog: { create: jest.fn() },
    };
    const service = new JobQueueService({
      $transaction: jest.fn((callback: any) => callback(transaction)),
    } as any);

    await expect(
      service.retry('job-import-1', {
        id: 'user-1',
        role: UserRoleName.DATA_MANAGER,
      } as any),
    ).resolves.toMatchObject({ status: JobStatus.PENDING });
    expect(transaction.backgroundJob.update).toHaveBeenCalled();
    expect(transaction.auditLog.create).toHaveBeenCalled();
  });
});
