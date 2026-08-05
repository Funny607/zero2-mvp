import {
  ClinicalOneSyncExecution,
  ClinicalOneSyncSource,
  JobStatus,
} from '@prisma/client';
import { SyncService } from './sync.service';

const configuration = {
  id: 'configuration-1',
  studyId: '6CB2D67E502542918EEE047B62361193',
  mode: 'test',
  source: ClinicalOneSyncSource.FIXTURE,
  mappingVersion: 'fixture-v1',
  scheduleEnabled: false,
  intervalMinutes: 15,
  overlapSeconds: 60,
  initialLookbackMinutes: 60,
  nextRunAt: null,
  lastScheduledAt: null,
  lastEnqueuedJobId: null,
  lastScheduleErrorCode: null,
  updatedById: null,
  createdAt: new Date('2026-08-04T00:00:00.000Z'),
  updatedAt: new Date('2026-08-04T00:00:00.000Z'),
};

function serviceWith(overrides: Record<string, any> = {}) {
  const prisma = {
    clinicalOneSyncConfiguration: {
      upsert: jest.fn().mockResolvedValue(configuration),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    clinicalOneSyncCursor: { findUnique: jest.fn() },
    clinicalOneSyncRun: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
    },
    backgroundJob: { findFirst: jest.fn() },
    auditLog: { create: jest.fn() },
    $transaction: jest.fn((callback: any) => callback(prisma)),
    ...overrides,
  };
  const jobs = { enqueueClinicalOneSync: jest.fn() };
  const mappingProvider = { get: jest.fn() };
  return {
    prisma,
    jobs,
    mappingProvider,
    service: new SyncService(prisma as any, jobs as any, mappingProvider as any),
  };
}

function restoreEnvironment(name: string, value: string | undefined) {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

describe('SyncService control plane', () => {
  const originalNodeEnv = process.env.NODE_ENV;
  const originalSource = process.env.C1_SYNC_SOURCE;
  const originalApiGate = process.env.C1_API_SYNC_ENABLED;

  beforeEach(() => {
    process.env.NODE_ENV = 'test';
    process.env.C1_SYNC_SOURCE = 'FIXTURE';
    process.env.C1_API_SYNC_ENABLED = 'false';
  });

  afterEach(() => {
    restoreEnvironment('NODE_ENV', originalNodeEnv);
    restoreEnvironment('C1_SYNC_SOURCE', originalSource);
    restoreEnvironment('C1_API_SYNC_ENABLED', originalApiGate);
  });

  it('returns sanitized fixture readiness, cursor, and run state', async () => {
    const { service, prisma, mappingProvider } = serviceWith();
    prisma.clinicalOneSyncCursor.findUnique.mockResolvedValue({
      lastSuccessfulWindowEnd: new Date('2026-08-04T01:00:00.000Z'),
      lastSuccessfulRunId: 'run-1',
      leaseExpiresAt: null,
    });
    prisma.clinicalOneSyncRun.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 'run-1', status: JobStatus.SUCCESS })
      .mockResolvedValueOnce({ id: 'run-1', status: JobStatus.SUCCESS });

    await expect(
      service.status(new Date('2026-08-04T02:00:00.000Z')),
    ).resolves.toMatchObject({
      configuration: {
        studyId: configuration.studyId,
        source: ClinicalOneSyncSource.FIXTURE,
      },
      readiness: { runnable: true, mappingStatus: 'FIXTURE', reasons: [] },
      cursor: { lastSuccessfulRunId: 'run-1', leaseActive: false },
      activeRun: null,
    });
    expect(mappingProvider.get).not.toHaveBeenCalled();
  });

  it('builds an incremental window from the cursor with the safety overlap', async () => {
    const { service, prisma, jobs } = serviceWith();
    prisma.backgroundJob.findFirst.mockResolvedValue(null);
    prisma.clinicalOneSyncCursor.findUnique.mockResolvedValue({
      lastSuccessfulWindowEnd: new Date('2026-08-04T01:00:00.000Z'),
    });
    jobs.enqueueClinicalOneSync.mockResolvedValue({
      id: 'job-1',
      status: JobStatus.PENDING,
    });
    prisma.clinicalOneSyncRun.findUnique.mockResolvedValue({ id: 'run-1' });

    await service.trigger(
      { id: 'user-1' } as any,
      { execution: ClinicalOneSyncExecution.INCREMENTAL },
      new Date('2026-08-04T01:15:00.789Z'),
    );

    expect(jobs.enqueueClinicalOneSync).toHaveBeenCalledWith(
      expect.objectContaining({
        requestedBy: { id: 'user-1' },
        source: ClinicalOneSyncSource.FIXTURE,
        trigger: 'MANUAL',
        windowStart: new Date('2026-08-04T00:59:00.000Z'),
        windowEnd: new Date('2026-08-04T01:15:00.000Z'),
      }),
    );
  });

  it('rejects a second manual run while one is active', async () => {
    const { service, prisma, jobs } = serviceWith();
    prisma.backgroundJob.findFirst.mockResolvedValue({
      id: 'job-active',
      status: JobStatus.RUNNING,
    });

    await expect(
      service.trigger(
        { id: 'user-1' } as any,
        { execution: ClinicalOneSyncExecution.INCREMENTAL },
      ),
    ).rejects.toThrow('already queued or running');
    expect(jobs.enqueueClinicalOneSync).not.toHaveBeenCalled();
  });

  it.each([
    '2026-08-04',
    '2026-08-04T00:00:00',
  ])('rejects a direct reprocess timestamp without a timezone: %s', async (windowStart) => {
    const { service, prisma } = serviceWith();
    prisma.backgroundJob.findFirst.mockResolvedValue(null);

    await expect(
      service.trigger(
        { id: 'user-1' } as any,
        {
          execution: ClinicalOneSyncExecution.REPROCESS,
          windowStart,
          windowEnd: '2026-08-04T01:00:00.000Z',
        },
      ),
    ).rejects.toThrow('explicit timezone');
  });

  it('persists and audits schedule changes without credentials', async () => {
    const { service, prisma } = serviceWith();
    const updated = {
      ...configuration,
      scheduleEnabled: true,
      intervalMinutes: 30,
      nextRunAt: new Date('2026-08-04T02:00:00.000Z'),
      updatedById: 'user-1',
    };
    prisma.clinicalOneSyncConfiguration.update.mockResolvedValue(updated);

    await service.updateSchedule(
      { id: 'user-1' } as any,
      {
        enabled: true,
        intervalMinutes: 30,
        overlapSeconds: 60,
        initialLookbackMinutes: 120,
      },
      new Date('2026-08-04T02:00:00.000Z'),
    );

    expect(prisma.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: 'C1_SYNC_SCHEDULE_UPDATED',
          actorUserId: 'user-1',
        }),
      }),
    );
  });

  it('atomically claims one due schedule and queues a scheduled job', async () => {
    const dueConfiguration = {
      ...configuration,
      scheduleEnabled: true,
      nextRunAt: new Date('2026-08-04T01:59:00.000Z'),
    };
    const { service, prisma, jobs } = serviceWith();
    prisma.clinicalOneSyncConfiguration.upsert.mockResolvedValue(
      dueConfiguration,
    );
    prisma.clinicalOneSyncConfiguration.updateMany.mockResolvedValue({
      count: 1,
    });
    prisma.clinicalOneSyncConfiguration.update.mockResolvedValue(
      dueConfiguration,
    );
    prisma.backgroundJob.findFirst.mockResolvedValue(null);
    prisma.clinicalOneSyncCursor.findUnique.mockResolvedValue(null);
    jobs.enqueueClinicalOneSync.mockResolvedValue({ id: 'job-scheduled' });

    await expect(
      service.enqueueDueScheduledSync(
        new Date('2026-08-04T02:00:00.000Z'),
      ),
    ).resolves.toMatchObject({ id: 'job-scheduled' });
    expect(prisma.clinicalOneSyncConfiguration.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ nextRunAt: { lte: expect.any(Date) } }),
      }),
    );
    expect(jobs.enqueueClinicalOneSync).toHaveBeenCalledWith(
      expect.objectContaining({ trigger: 'SCHEDULED' }),
    );
  });

  it('keeps the fixture source fail-closed in production', async () => {
    process.env.NODE_ENV = 'production';
    const { service, prisma } = serviceWith();
    prisma.clinicalOneSyncCursor.findUnique.mockResolvedValue(null);
    prisma.clinicalOneSyncRun.findFirst.mockResolvedValue(null);

    await expect(service.status()).resolves.toMatchObject({
      readiness: {
        runnable: false,
        reasons: ['FIXTURE_SOURCE_DISABLED'],
      },
    });
  });

  it('reports the independent API and draft-mapping gates without a network call', async () => {
    process.env.C1_SYNC_SOURCE = 'API';
    const apiConfiguration = {
      ...configuration,
      source: ClinicalOneSyncSource.API,
      mappingVersion: 'draft-v1',
    };
    const { service, prisma, mappingProvider } = serviceWith();
    prisma.clinicalOneSyncConfiguration.upsert.mockResolvedValue(
      apiConfiguration,
    );
    prisma.clinicalOneSyncCursor.findUnique.mockResolvedValue(null);
    prisma.clinicalOneSyncRun.findFirst.mockResolvedValue(null);
    mappingProvider.get.mockResolvedValue({
      mapping: {
        status: 'DRAFT',
        activationBlockers: ['TENANT_CONFIRMATION'],
        studyId: apiConfiguration.studyId,
        mode: apiConfiguration.mode,
      },
    });

    await expect(service.status()).resolves.toMatchObject({
      readiness: {
        runnable: false,
        clientConfigurationReady: false,
        reasons: expect.arrayContaining([
          'API_SOURCE_NOT_ENABLED',
          'MAPPING_NOT_PUBLISHED',
          'MAPPING_ACTIVATION_BLOCKED',
        ]),
      },
    });
    expect(mappingProvider.get).toHaveBeenCalledWith('draft-v1');
  });
});
