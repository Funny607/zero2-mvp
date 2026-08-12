import {
  BackgroundJobType,
  ClinicalOneSyncErrorPhase,
  ClinicalOneSyncExecution,
  ClinicalOneSyncSource,
  JobStatus,
} from '@prisma/client';
import {
  ClinicalOneContractError,
  ClinicalOneSyncError,
} from './clinical-one.errors';
import { ClinicalOneSyncJobHandler } from './clinical-one-sync-job.handler';

const payload = {
  studyId: 'ABCDEF1234567890ABCDEF1234567890',
  mode: 'test',
  source: ClinicalOneSyncSource.FIXTURE,
  execution: ClinicalOneSyncExecution.INCREMENTAL,
  trigger: 'MANUAL',
  mappingVersion: 'fixture-v1',
  windowStart: '2026-08-03T00:00:00.000Z',
  windowEnd: '2026-08-03T00:10:00.000Z',
};

const job = {
  id: 'job-c1-1',
  type: BackgroundJobType.C1_INCREMENTAL_SYNC,
  status: JobStatus.RUNNING,
  payloadJson: payload,
} as any;

function createHandler(
  persistence: unknown,
  fixtureSource: unknown,
  apiSource: unknown = {
    source: ClinicalOneSyncSource.API,
    discoverSubjectIds: jest.fn(),
    loadSubjectSnapshot: jest.fn(),
  },
  projection: unknown = {
    projectSnapshot: jest.fn().mockResolvedValue({}),
  },
): ClinicalOneSyncJobHandler {
  const persistenceMock = persistence as Record<string, unknown>;
  persistenceMock.recordError ??= jest.fn();
  persistenceMock.selectSubjectsForAttempt ??= jest.fn(
    async (_jobId: string, _attemptNumber: number, subjectIds: string[]) => ({
      subjectIds,
      retrySelectionApplied: false,
    }),
  );
  return new ClinicalOneSyncJobHandler(
    persistenceMock as any,
    fixtureSource as any,
    apiSource as any,
    projection as any,
  );
}

describe('ClinicalOneSyncJobHandler', () => {
  const originalNodeEnv = process.env.NODE_ENV;
  const originalHeartbeatMs = process.env.C1_SYNC_HEARTBEAT_MS;
  const originalApiSyncEnabled = process.env.C1_API_SYNC_ENABLED;

  afterEach(() => {
    process.env.NODE_ENV = originalNodeEnv;
    if (originalHeartbeatMs === undefined) delete process.env.C1_SYNC_HEARTBEAT_MS;
    else process.env.C1_SYNC_HEARTBEAT_MS = originalHeartbeatMs;
    if (originalApiSyncEnabled === undefined) {
      delete process.env.C1_API_SYNC_ENABLED;
    } else {
      process.env.C1_API_SYNC_ENABLED = originalApiSyncEnabled;
    }
    jest.useRealTimers();
  });

  it('stores fixture snapshots, heartbeats, and completes the cursor', async () => {
    const persistence = {
      startRun: jest.fn().mockResolvedValue({
        runId: 'run-1',
        cursorId: 'cursor-1',
        cursorBefore: null,
        alreadyCovered: false,
      }),
      markDiscovered: jest.fn(),
      persistSnapshot: jest.fn().mockResolvedValue({ changed: true, snapshotId: 's1' }),
      updateRunProgress: jest.fn(),
      renewLease: jest.fn(),
      completeRun: jest.fn(),
      failRun: jest.fn(),
    };
    const source = {
      source: ClinicalOneSyncSource.FIXTURE,
      discoverSubjectIds: jest.fn().mockResolvedValue([
        'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
        'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB',
      ]),
      loadSubjectSnapshot: jest
        .fn()
        .mockImplementation((_payload, c1SubjectId) => ({ c1SubjectId })),
    };
    const heartbeat = jest.fn();
    const projection = { projectSnapshot: jest.fn().mockResolvedValue({}) };
    const handler = createHandler(persistence, source, undefined, projection);

    await expect(handler.handle(job, heartbeat)).resolves.toEqual({
      status: JobStatus.SUCCESS,
      total: 2,
      processed: 2,
      failed: 0,
      changed: 2,
      unchanged: 0,
    });

    expect(persistence.persistSnapshot).toHaveBeenCalledTimes(2);
    expect(projection.projectSnapshot).toHaveBeenNthCalledWith(1, 's1');
    expect(projection.projectSnapshot).toHaveBeenNthCalledWith(2, 's1');
    expect(heartbeat).toHaveBeenNthCalledWith(1, 0, 2, 0);
    expect(heartbeat).toHaveBeenNthCalledWith(2, 1, 2, 0);
    expect(heartbeat).toHaveBeenNthCalledWith(3, 2, 2, 0);
    expect(persistence.renewLease).toHaveBeenCalledTimes(3);
    expect(persistence.completeRun).toHaveBeenCalledTimes(1);
    expect(persistence.failRun).not.toHaveBeenCalled();
  });

  it('does not load the source when the requested window is already covered', async () => {
    const persistence = {
      startRun: jest.fn().mockResolvedValue({
        runId: 'run-1',
        cursorId: 'cursor-1',
        cursorBefore: new Date(payload.windowEnd),
        alreadyCovered: true,
      }),
      completeRun: jest.fn(),
      failRun: jest.fn(),
    };
    const source = {
      source: ClinicalOneSyncSource.FIXTURE,
      discoverSubjectIds: jest.fn(),
      loadSubjectSnapshot: jest.fn(),
    };
    const handler = createHandler(persistence, source);

    await expect(handler.handle(job, jest.fn())).resolves.toMatchObject({
      total: 0,
      processed: 0,
    });

    expect(source.discoverSubjectIds).not.toHaveBeenCalled();
    expect(source.loadSubjectSnapshot).not.toHaveBeenCalled();
    expect(persistence.completeRun).toHaveBeenCalledTimes(1);
  });

  it('fails safely and leaves cursor completion untouched when one subject fails', async () => {
    const persistence = {
      startRun: jest.fn().mockResolvedValue({
        runId: 'run-1',
        cursorId: 'cursor-1',
        cursorBefore: null,
        alreadyCovered: false,
      }),
      markDiscovered: jest.fn(),
      persistSnapshot: jest
        .fn()
        .mockRejectedValueOnce(new Error('private-patient-value'))
        .mockResolvedValueOnce({ changed: false, snapshotId: 's2' }),
      updateRunProgress: jest.fn(),
      renewLease: jest.fn(),
      completeRun: jest.fn(),
      failRun: jest.fn(),
    };
    const source = {
      source: ClinicalOneSyncSource.FIXTURE,
      discoverSubjectIds: jest.fn().mockResolvedValue([
        'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
        'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB',
      ]),
      loadSubjectSnapshot: jest
        .fn()
        .mockImplementation((_payload, c1SubjectId) => ({ c1SubjectId })),
    };
    const handler = createHandler(persistence, source);

    let error: unknown;
    try {
      await handler.handle(job, jest.fn());
    } catch (caught) {
      error = caught;
    }

    expect(error).toBeInstanceOf(ClinicalOneSyncError);
    expect(String(error)).toContain('SUBJECT_SNAPSHOT_FAILED');
    expect(String(error)).not.toContain('private-patient-value');
    expect(persistence.completeRun).not.toHaveBeenCalled();
    expect(persistence.failRun).toHaveBeenCalledWith(
      'job-c1-1',
      'SUBJECT_SNAPSHOT_FAILED',
      expect.objectContaining({ processed: 2, failed: 1 }),
    );
    expect((persistence as any).recordError).toHaveBeenCalledWith(
      'job-c1-1',
      1,
      ClinicalOneSyncErrorPhase.SNAPSHOT_PERSIST,
      'SUBJECT_SNAPSHOT_FAILED',
      expect.objectContaining({
        c1SubjectId: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
        retryable: true,
      }),
    );
  });

  it('preserves safe contract diagnostics and does not retry deterministic subject contracts', async () => {
    const subjectId = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
    const persistence = {
      startRun: jest.fn().mockResolvedValue({
        runId: 'run-1',
        cursorId: 'cursor-1',
        cursorBefore: null,
        alreadyCovered: false,
      }),
      markDiscovered: jest.fn(),
      updateRunProgress: jest.fn(),
      renewLease: jest.fn(),
      completeRun: jest.fn(),
      failRun: jest.fn(),
      recordError: jest.fn(),
    };
    const source = {
      source: ClinicalOneSyncSource.FIXTURE,
      discoverSubjectIds: jest.fn().mockResolvedValue([subjectId]),
      loadSubjectSnapshot: jest.fn().mockRejectedValue(
        new ClinicalOneContractError(
          'mapped item',
          'CHOICE_ENTRY_INVALID_REGISTRATION_MONITORING',
        ),
      ),
    };
    const handler = createHandler(persistence, source);
    const expectedCode =
      'C1_CONTRACT_INVALID_CHOICE_ENTRY_INVALID_REGISTRATION_MONITORING';

    await expect(handler.handle(job, jest.fn())).rejects.toMatchObject({
      code: expectedCode,
      retryable: false,
    });
    expect(persistence.recordError).toHaveBeenCalledWith(
      'job-c1-1',
      1,
      ClinicalOneSyncErrorPhase.SUBJECT_LOAD,
      expectedCode,
      { c1SubjectId: subjectId, retryable: false },
    );
    expect(persistence.failRun).toHaveBeenCalledWith(
      'job-c1-1',
      expectedCode,
      expect.objectContaining({ processed: 1, failed: 1 }),
    );
  });

  it('aggregates mixed subject failures deterministically without retrying non-retryable subjects', async () => {
    const subjectIds = [
      'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
      'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB',
    ];
    for (const failures of [
      [new ClinicalOneSyncError('TEMPORARY_SUBJECT_FAILURE', true), new ClinicalOneSyncError('INVALID_SUBJECT_CONTRACT', false)],
      [new ClinicalOneSyncError('INVALID_SUBJECT_CONTRACT', false), new ClinicalOneSyncError('TEMPORARY_SUBJECT_FAILURE', true)],
    ]) {
      const persistence = {
        startRun: jest.fn().mockResolvedValue({
          runId: 'run-1',
          cursorId: 'cursor-1',
          cursorBefore: null,
          alreadyCovered: false,
        }),
        markDiscovered: jest.fn(),
        updateRunProgress: jest.fn(),
        renewLease: jest.fn(),
        completeRun: jest.fn(),
        failRun: jest.fn(),
        recordError: jest.fn(),
      };
      const source = {
        source: ClinicalOneSyncSource.FIXTURE,
        discoverSubjectIds: jest.fn().mockResolvedValue(subjectIds),
        loadSubjectSnapshot: jest.fn()
          .mockRejectedValueOnce(failures[0])
          .mockRejectedValueOnce(failures[1]),
      };
      const handler = createHandler(persistence, source);

      await expect(handler.handle(job, jest.fn())).rejects.toMatchObject({
        code: 'SUBJECT_FAILURES_MIXED',
        retryable: false,
      });
      expect(persistence.recordError).toHaveBeenCalledWith(
        job.id,
        1,
        ClinicalOneSyncErrorPhase.SUBJECT_LOAD,
        'TEMPORARY_SUBJECT_FAILURE',
        expect.objectContaining({ retryable: true }),
      );
      expect(persistence.recordError).toHaveBeenCalledWith(
        job.id,
        1,
        ClinicalOneSyncErrorPhase.SUBJECT_LOAD,
        'INVALID_SUBJECT_CONTRACT',
        expect.objectContaining({ retryable: false }),
      );
    }
  });

  it('processes only subjects marked retryable by the previous attempt', async () => {
    const retryableSubjectId = 'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
    const persistence = {
      startRun: jest.fn().mockResolvedValue({
        runId: 'run-1',
        cursorId: 'cursor-1',
        cursorBefore: null,
        alreadyCovered: false,
      }),
      selectSubjectsForAttempt: jest.fn().mockResolvedValue({
        subjectIds: [retryableSubjectId],
        retrySelectionApplied: true,
      }),
      markDiscovered: jest.fn(),
      persistSnapshot: jest.fn().mockResolvedValue({
        changed: true,
        snapshotId: 'snapshot-1',
      }),
      updateRunProgress: jest.fn(),
      renewLease: jest.fn(),
      completeRun: jest.fn(),
      failRun: jest.fn(),
    };
    const source = {
      source: ClinicalOneSyncSource.FIXTURE,
      discoverSubjectIds: jest.fn().mockResolvedValue([
        'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
        retryableSubjectId,
      ]),
      loadSubjectSnapshot: jest
        .fn()
        .mockImplementation((_payload, c1SubjectId) => ({ c1SubjectId })),
    };
    const handler = createHandler(persistence, source);

    await expect(
      handler.handle({ ...job, attemptCount: 2 }, jest.fn()),
    ).resolves.toMatchObject({ total: 1, processed: 1, failed: 0 });
    expect(persistence.selectSubjectsForAttempt).toHaveBeenCalledWith(
      job.id,
      2,
      [
        'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
        retryableSubjectId,
      ],
    );
    expect(source.loadSubjectSnapshot).toHaveBeenCalledTimes(1);
    expect(source.loadSubjectSnapshot).toHaveBeenCalledWith(
      payload,
      retryableSubjectId,
    );
  });

  it('fails with a sanitized code when the independent heartbeat is lost', async () => {
    const persistence = {
      startRun: jest.fn().mockResolvedValue({
        runId: 'run-1',
        cursorId: 'cursor-1',
        cursorBefore: null,
        alreadyCovered: false,
      }),
      markDiscovered: jest.fn(),
      renewLease: jest.fn().mockRejectedValue(new Error('private-database-detail')),
      completeRun: jest.fn(),
      failRun: jest.fn(),
    };
    const source = {
      source: ClinicalOneSyncSource.FIXTURE,
      discoverSubjectIds: jest.fn().mockResolvedValue([]),
      loadSubjectSnapshot: jest.fn(),
    };
    const handler = createHandler(persistence, source);

    let error: unknown;
    try {
      await handler.handle(job, jest.fn());
    } catch (caught) {
      error = caught;
    }

    expect(error).toMatchObject({ code: 'HEARTBEAT_FAILED' });
    expect(String(error)).not.toContain('private-database-detail');
    expect(persistence.completeRun).not.toHaveBeenCalled();
    expect(persistence.failRun).toHaveBeenCalledWith(
      'job-c1-1',
      'HEARTBEAT_FAILED',
      expect.any(Object),
    );
    expect((persistence as any).recordError).toHaveBeenCalledWith(
      'job-c1-1',
      1,
      ClinicalOneSyncErrorPhase.HEARTBEAT,
      'HEARTBEAT_FAILED',
      expect.objectContaining({ retryable: true }),
    );
  });

  it('refuses the API source before acquiring a run when the gate is disabled', async () => {
    delete process.env.C1_API_SYNC_ENABLED;
    const persistence = { startRun: jest.fn(), failRun: jest.fn() };
    const source = { source: ClinicalOneSyncSource.FIXTURE };
    const apiSource = {
      source: ClinicalOneSyncSource.API,
      discoverSubjectIds: jest.fn(),
      loadSubjectSnapshot: jest.fn(),
    };
    const handler = createHandler(persistence, source, apiSource);

    await expect(
      handler.handle(
        {
          ...job,
          payloadJson: { ...payload, source: ClinicalOneSyncSource.API },
        },
        jest.fn(),
      ),
    ).rejects.toMatchObject({ code: 'API_SOURCE_NOT_ENABLED' });
    expect(persistence.startRun).not.toHaveBeenCalled();
    expect(apiSource.discoverSubjectIds).not.toHaveBeenCalled();
  });

  it('routes enabled API jobs to the API source adapter', async () => {
    process.env.C1_API_SYNC_ENABLED = 'true';
    const persistence = {
      startRun: jest.fn().mockResolvedValue({
        runId: 'run-api',
        cursorId: 'cursor-api',
        cursorBefore: null,
        alreadyCovered: false,
      }),
      markDiscovered: jest.fn(),
      renewLease: jest.fn(),
      completeRun: jest.fn(),
      failRun: jest.fn(),
    };
    const fixtureSource = {
      source: ClinicalOneSyncSource.FIXTURE,
      discoverSubjectIds: jest.fn(),
      loadSubjectSnapshot: jest.fn(),
    };
    const apiSource = {
      source: ClinicalOneSyncSource.API,
      discoverSubjectIds: jest.fn().mockResolvedValue([]),
      loadSubjectSnapshot: jest.fn(),
    };
    const handler = createHandler(persistence, fixtureSource, apiSource);
    const apiJob = {
      ...job,
      payloadJson: { ...payload, source: ClinicalOneSyncSource.API },
    };

    await expect(handler.handle(apiJob, jest.fn())).resolves.toMatchObject({
      total: 0,
      processed: 0,
      failed: 0,
    });

    expect(apiSource.discoverSubjectIds).toHaveBeenCalledTimes(1);
    expect(fixtureSource.discoverSubjectIds).not.toHaveBeenCalled();
  });

  it('never runs the fixture source in production', async () => {
    process.env.NODE_ENV = 'production';
    const persistence = { failRun: jest.fn() };
    const source = {
      source: ClinicalOneSyncSource.FIXTURE,
      discoverSubjectIds: jest.fn(),
      loadSubjectSnapshot: jest.fn(),
    };
    const handler = createHandler(persistence, source);

    await expect(handler.handle(job, jest.fn())).rejects.toMatchObject({
      code: 'FIXTURE_SOURCE_DISABLED',
    });
    expect(source.discoverSubjectIds).not.toHaveBeenCalled();
  });

  it('deduplicates subject IDs discovered through multiple event categories', async () => {
    const persistence = {
      startRun: jest.fn().mockResolvedValue({
        runId: 'run-1',
        cursorId: 'cursor-1',
        cursorBefore: null,
        alreadyCovered: false,
      }),
      markDiscovered: jest.fn(),
      persistSnapshot: jest.fn().mockResolvedValue({ changed: true, snapshotId: 's1' }),
      updateRunProgress: jest.fn(),
      renewLease: jest.fn(),
      completeRun: jest.fn(),
      failRun: jest.fn(),
    };
    const subjectId = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
    const source = {
      source: ClinicalOneSyncSource.FIXTURE,
      discoverSubjectIds: jest.fn().mockResolvedValue([subjectId, subjectId]),
      loadSubjectSnapshot: jest.fn().mockResolvedValue({ c1SubjectId: subjectId }),
    };
    const handler = createHandler(persistence, source);

    await expect(handler.handle(job, jest.fn())).resolves.toMatchObject({
      total: 1,
      processed: 1,
      failed: 0,
    });

    expect(source.loadSubjectSnapshot).toHaveBeenCalledTimes(1);
    expect(persistence.markDiscovered).toHaveBeenCalledWith('run-1', 1);
  });

  it('renews both leases while subject discovery is still running', async () => {
    jest.useFakeTimers();
    process.env.C1_SYNC_HEARTBEAT_MS = '1000';
    let finishDiscovery!: (subjectIds: string[]) => void;
    const discovery = new Promise<string[]>((resolve) => {
      finishDiscovery = resolve;
    });
    const persistence = {
      startRun: jest.fn().mockResolvedValue({
        runId: 'run-1',
        cursorId: 'cursor-1',
        cursorBefore: null,
        alreadyCovered: false,
      }),
      markDiscovered: jest.fn(),
      renewLease: jest.fn(),
      completeRun: jest.fn(),
      failRun: jest.fn(),
    };
    const source = {
      source: ClinicalOneSyncSource.FIXTURE,
      discoverSubjectIds: jest.fn().mockReturnValue(discovery),
      loadSubjectSnapshot: jest.fn(),
    };
    const heartbeat = jest.fn();
    const handler = createHandler(persistence, source);

    const result = handler.handle(job, heartbeat);
    await Promise.resolve();
    await Promise.resolve();
    await jest.advanceTimersByTimeAsync(1000);

    expect(persistence.renewLease).toHaveBeenCalledWith('cursor-1', 'job-c1-1');
    expect(heartbeat).toHaveBeenCalledWith(0, 0, 0);
    expect(persistence.completeRun).not.toHaveBeenCalled();

    finishDiscovery([]);
    await expect(result).resolves.toMatchObject({ total: 0, processed: 0 });
  });

  it('reprojects an unchanged snapshot and keeps the cursor incomplete when projection fails', async () => {
    const subjectId = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
    const persistence = {
      startRun: jest.fn().mockResolvedValue({
        runId: 'run-1',
        cursorId: 'cursor-1',
        cursorBefore: null,
        alreadyCovered: false,
      }),
      markDiscovered: jest.fn(),
      persistSnapshot: jest
        .fn()
        .mockResolvedValue({ changed: false, snapshotId: 'snapshot-1' }),
      updateRunProgress: jest.fn(),
      renewLease: jest.fn(),
      completeRun: jest.fn(),
      failRun: jest.fn(),
    };
    const source = {
      source: ClinicalOneSyncSource.FIXTURE,
      discoverSubjectIds: jest.fn().mockResolvedValue([subjectId]),
      loadSubjectSnapshot: jest.fn().mockResolvedValue({ c1SubjectId: subjectId }),
    };
    const projection = {
      projectSnapshot: jest
        .fn()
        .mockRejectedValue(
          new ClinicalOneSyncError('SUBJECT_PROJECTION_FAILED'),
        ),
    };
    const handler = createHandler(persistence, source, undefined, projection);

    await expect(handler.handle(job, jest.fn())).rejects.toMatchObject({
      code: 'SUBJECT_PROJECTION_FAILED',
    });

    expect(projection.projectSnapshot).toHaveBeenCalledWith('snapshot-1');
    expect(persistence.completeRun).not.toHaveBeenCalled();
    expect(persistence.failRun).toHaveBeenCalledWith(
      'job-c1-1',
      'SUBJECT_PROJECTION_FAILED',
      expect.objectContaining({ processed: 1, failed: 1 }),
    );
  });

  it('marks a UAT acceptance gate failure as non-retryable', async () => {
    process.env.NODE_ENV = 'test';
    const persistence = {
      startRun: jest.fn().mockResolvedValue({
        runId: 'run-1',
        cursorId: 'cursor-1',
        cursorBefore: null,
        alreadyCovered: false,
      }),
      recordError: jest.fn(),
      failRun: jest.fn(),
    };
    const source = {
      source: ClinicalOneSyncSource.FIXTURE,
      discoverSubjectIds: jest
        .fn()
        .mockRejectedValue(
          new ClinicalOneSyncError('UAT_ACCEPTANCE_NOT_CONFIGURED'),
        ),
      loadSubjectSnapshot: jest.fn(),
    };
    const handler = createHandler(persistence, source);

    await expect(handler.handle(job, jest.fn())).rejects.toMatchObject({
      code: 'UAT_ACCEPTANCE_NOT_CONFIGURED',
      retryable: false,
    });
    expect(persistence.recordError).toHaveBeenCalledWith(
      'job-c1-1',
      1,
      ClinicalOneSyncErrorPhase.DISCOVERY,
      'UAT_ACCEPTANCE_NOT_CONFIGURED',
      { retryable: false },
    );
  });
});
