import {
  ClinicalOnePrivacyTransform,
  ClinicalOneSyncErrorPhase,
  ClinicalOneSyncExecution,
  ClinicalOneSyncSource,
  JobStatus,
  ValueType,
} from '@prisma/client';
import { createHash } from 'node:crypto';
import { ClinicalOneConfigError, ClinicalOneSyncError } from './clinical-one.errors';
import { ClinicalOneSyncPersistenceService } from './clinical-one-sync.persistence';
import {
  ClinicalOneSubjectSnapshotInput,
  ClinicalOneSyncJobPayload,
} from './clinical-one-sync.types';

const payload: ClinicalOneSyncJobPayload = {
  studyId: 'ABCDEF1234567890ABCDEF1234567890',
  mode: 'test',
  source: ClinicalOneSyncSource.FIXTURE,
  execution: ClinicalOneSyncExecution.INCREMENTAL,
  trigger: 'MANUAL',
  mappingVersion: 'fixture-v1',
  windowStart: '2026-08-03T00:00:00.000Z',
  windowEnd: '2026-08-03T00:10:00.000Z',
};

function snapshot(
  overrides: Partial<ClinicalOneSubjectSnapshotInput> = {},
): ClinicalOneSubjectSnapshotInput {
  return {
    c1SubjectId: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    subjectNumber: 'MOCK-ZERO2-0001',
    screeningNumber: 'MOCK-SCREEN-0001',
    c1SiteId: 'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB',
    studyVersion: 'fixture-1.0.0',
    subjectState: 'Enrolled',
    sourceUpdatedAt: new Date('2026-08-03T00:09:00.000Z'),
    observations: [
      {
        fieldKey: 'registration_date',
        sourceEventId: 'CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC',
        sourceFormId: 'DDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDD',
        sourceItemId: 'EEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEE',
        valueType: ValueType.DATE,
        isPresent: true,
        privacyTransform: ClinicalOnePrivacyTransform.NONE,
        valueDate: new Date('2026-07-01T00:00:00.000Z'),
      },
    ],
    ...overrides,
  };
}

function persistenceHarness(existing: { id: string; snapshotChecksum: string } | null = null) {
  const transaction = {
    clinicalOneSubjectSnapshot: {
      findUnique: jest.fn().mockResolvedValue(existing),
      upsert: jest.fn().mockResolvedValue({ id: existing?.id ?? 'snapshot-1' }),
    },
    clinicalOneSnapshotObservation: {
      deleteMany: jest.fn(),
      createMany: jest.fn(),
    },
    manualValue: {
      updateMany: jest.fn(),
      deleteMany: jest.fn(),
    },
  };
  const prisma = {
    $transaction: jest.fn((callback: any) => callback(transaction)),
  };
  return {
    service: new ClinicalOneSyncPersistenceService(prisma as any),
    prisma,
    transaction,
  };
}

describe('ClinicalOneSyncPersistenceService snapshots', () => {
  it('atomically creates a sanitized current snapshot and observations', async () => {
    const { service, transaction } = persistenceHarness();

    await expect(
      service.persistSnapshot(
        'run-1',
        payload,
        snapshot(),
        new Date('2026-08-03T00:11:00.000Z'),
      ),
    ).resolves.toEqual({ changed: true, snapshotId: 'snapshot-1' });

    expect(transaction.clinicalOneSubjectSnapshot.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({
          subjectNumber: 'MOCK-ZERO2-0001',
          lastSyncRunId: 'run-1',
          snapshotChecksum: expect.stringMatching(/^[a-f0-9]{64}$/),
        }),
      }),
    );
    const observation =
      transaction.clinicalOneSnapshotObservation.createMany.mock.calls[0][0].data[0];
    expect(observation).toMatchObject({
      snapshotId: 'snapshot-1',
      fieldKey: 'registration_date',
      valueType: ValueType.DATE,
      privacyTransform: ClinicalOnePrivacyTransform.NONE,
      sourceKey: expect.stringMatching(/^[a-f0-9]{64}$/),
    });
    expect(observation).not.toHaveProperty('valueJson');
    expect(observation).not.toHaveProperty('rawJson');
    expect(transaction.manualValue.updateMany).not.toHaveBeenCalled();
    expect(transaction.manualValue.deleteMany).not.toHaveBeenCalled();
  });

  it('does not rewrite observations when only source timestamps changed', async () => {
    const first = persistenceHarness();
    await first.service.persistSnapshot('run-1', payload, snapshot());
    const checksum =
      first.transaction.clinicalOneSubjectSnapshot.upsert.mock.calls[0][0].create
        .snapshotChecksum;
    const second = persistenceHarness({ id: 'snapshot-1', snapshotChecksum: checksum });

    await expect(
      second.service.persistSnapshot(
        'run-2',
        payload,
        snapshot({ sourceUpdatedAt: new Date('2026-08-03T00:10:00.000Z') }),
      ),
    ).resolves.toEqual({ changed: false, snapshotId: 'snapshot-1' });

    expect(second.transaction.clinicalOneSnapshotObservation.deleteMany).not.toHaveBeenCalled();
    expect(second.transaction.clinicalOneSnapshotObservation.createMany).not.toHaveBeenCalled();
  });

  it('deletes the previous observation set when the fresh snapshot is empty', async () => {
    const first = persistenceHarness();
    await first.service.persistSnapshot('run-1', payload, snapshot());
    const checksum =
      first.transaction.clinicalOneSubjectSnapshot.upsert.mock.calls[0][0].create
        .snapshotChecksum;
    const second = persistenceHarness({ id: 'snapshot-1', snapshotChecksum: checksum });

    await second.service.persistSnapshot(
      'run-2',
      payload,
      snapshot({ observations: [] }),
    );

    expect(second.transaction.clinicalOneSnapshotObservation.deleteMany).toHaveBeenCalledWith({
      where: { snapshotId: 'snapshot-1' },
    });
    expect(second.transaction.clinicalOneSnapshotObservation.createMany).not.toHaveBeenCalled();
  });

  it('rejects raw email values and does not include them in the error', async () => {
    const { service, prisma } = persistenceHarness();
    const privateValue = 'patient@example.test';

    let error: unknown;
    try {
      await service.persistSnapshot(
        'run-1',
        payload,
        snapshot({
          observations: [
            {
              fieldKey: 'oncologist_email',
              valueType: ValueType.TEXT,
              isPresent: true,
              privacyTransform: ClinicalOnePrivacyTransform.NONE,
              valueText: privateValue,
            },
          ],
        }),
      );
    } catch (caught) {
      error = caught;
    }

    expect(error).toBeInstanceOf(ClinicalOneConfigError);
    expect(String(error)).not.toContain(privateValue);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('persists only explicitly approved sensitive source fields', async () => {
    const { service, transaction } = persistenceHarness();

    await service.persistSnapshot(
      'run-1',
      payload,
      snapshot({
        observations: [
          {
            fieldKey: 'sensitive_email_address',
            valueType: ValueType.TEXT,
            isPresent: true,
            privacyTransform: ClinicalOnePrivacyTransform.NONE,
            valueText: 'synthetic.patient@example.test',
          },
          {
            fieldKey: 'sensitive_date_of_birth',
            valueType: ValueType.DATE,
            isPresent: true,
            privacyTransform: ClinicalOnePrivacyTransform.NONE,
            valueDate: new Date('2000-01-01T00:00:00.000Z'),
          },
        ],
      }),
    );

    expect(
      transaction.clinicalOneSnapshotObservation.createMany.mock.calls[0][0]
        .data,
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          fieldKey: 'sensitive_email_address',
          valueText: 'synthetic.patient@example.test',
        }),
        expect.objectContaining({
          fieldKey: 'sensitive_date_of_birth',
          valueDate: new Date('2000-01-01T00:00:00.000Z'),
        }),
      ]),
    );
  });

  it('rejects a sensitive-looking field outside the fixed allowlist', async () => {
    const { service, prisma } = persistenceHarness();

    await expect(
      service.persistSnapshot(
        'run-1',
        payload,
        snapshot({
          observations: [
            {
              fieldKey: 'sensitive_unapproved_value',
              valueType: ValueType.TEXT,
              isPresent: true,
              privacyTransform: ClinicalOnePrivacyTransform.NONE,
              valueText: 'synthetic-value',
            },
          ],
        }),
      ),
    ).rejects.toBeInstanceOf(ClinicalOneConfigError);

    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('rejects forbidden DOB fields before persistence', async () => {
    const { service, prisma } = persistenceHarness();

    await expect(
      service.persistSnapshot(
        'run-1',
        payload,
        snapshot({
          observations: [
            {
              fieldKey: 'date_of_birth',
              valueType: ValueType.DATE,
              isPresent: true,
              privacyTransform: ClinicalOnePrivacyTransform.NONE,
              valueDate: new Date('2010-01-01T00:00:00.000Z'),
            },
          ],
        }),
      ),
    ).rejects.toBeInstanceOf(ClinicalOneConfigError);

    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});

describe('ClinicalOneSyncPersistenceService cursor lifecycle', () => {
  it('stores only a safe code and hashed subject reference for sync errors', async () => {
    const prisma = {
      clinicalOneSyncRun: {
        findUnique: jest.fn().mockResolvedValue({ id: 'run-1' }),
      },
      clinicalOneSyncErrorRecord: { create: jest.fn() },
    };
    const service = new ClinicalOneSyncPersistenceService(prisma as any);
    const c1SubjectId = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';

    await service.recordError(
      'job-1',
      2,
      ClinicalOneSyncErrorPhase.SUBJECT_LOAD,
      'C1_HTTP_503',
      { c1SubjectId, retryable: true },
    );

    const data = prisma.clinicalOneSyncErrorRecord.create.mock.calls[0][0].data;
    expect(data).toMatchObject({
      runId: 'run-1',
      attemptNumber: 2,
      phase: ClinicalOneSyncErrorPhase.SUBJECT_LOAD,
      errorCode: 'C1_HTTP_503',
      retryable: true,
      subjectReference: expect.stringMatching(/^[a-f0-9]{64}$/),
    });
    expect(JSON.stringify(data)).not.toContain(c1SubjectId);
  });

  it('selects only retryable hashed subject references on a later attempt', async () => {
    const retryableSubjectId = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
    const terminalSubjectId = 'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
    const reference = (subjectId: string) =>
      createHash('sha256').update(subjectId, 'utf8').digest('hex');
    const prisma = {
      clinicalOneSyncErrorRecord: {
        findMany: jest.fn().mockResolvedValue([
          {
            subjectReference: reference(retryableSubjectId),
            retryable: true,
          },
          {
            subjectReference: reference(terminalSubjectId),
            retryable: false,
          },
        ]),
      },
    };
    const service = new ClinicalOneSyncPersistenceService(prisma as any);

    await expect(
      service.selectSubjectsForAttempt('job-1', 2, [
        retryableSubjectId,
        terminalSubjectId,
        'CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC',
      ]),
    ).resolves.toEqual({
      subjectIds: [retryableSubjectId],
      retrySelectionApplied: true,
    });
    expect(prisma.clinicalOneSyncErrorRecord.findMany).toHaveBeenCalledWith({
      where: {
        run: { jobId: 'job-1' },
        attemptNumber: 1,
        subjectReference: { not: null },
      },
      select: { subjectReference: true, retryable: true },
    });
  });

  it('acquires a study/mode lease and detects an already-covered window', async () => {
    const cursorEnd = new Date(payload.windowEnd);
    const prisma = {
      clinicalOneSyncRun: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'run-1',
          studyId: payload.studyId,
          mode: payload.mode,
          source: payload.source,
          execution: payload.execution,
          trigger: payload.trigger,
          mappingVersion: payload.mappingVersion,
          windowStart: new Date(payload.windowStart),
          windowEnd: new Date(payload.windowEnd),
        }),
        update: jest.fn(),
      },
      clinicalOneSyncCursor: {
        upsert: jest.fn().mockResolvedValue({
          id: 'cursor-1',
          lastSuccessfulWindowEnd: cursorEnd,
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const service = new ClinicalOneSyncPersistenceService(prisma as any);

    await expect(
      service.startRun(
        { id: 'job-1' } as any,
        payload,
        new Date('2026-08-03T00:20:00.000Z'),
      ),
    ).resolves.toMatchObject({
      runId: 'run-1',
      cursorId: 'cursor-1',
      alreadyCovered: true,
    });

    expect(prisma.clinicalOneSyncCursor.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ leaseJobId: 'job-1' }),
      }),
    );
  });

  it('does not skip an already-covered window during explicit reprocessing', async () => {
    const reprocessPayload: ClinicalOneSyncJobPayload = {
      ...payload,
      execution: ClinicalOneSyncExecution.REPROCESS,
      mappingVersion: 'fixture-v2',
    };
    const prisma = {
      clinicalOneSyncRun: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'run-1',
          studyId: reprocessPayload.studyId,
          mode: reprocessPayload.mode,
          source: reprocessPayload.source,
          execution: reprocessPayload.execution,
          trigger: reprocessPayload.trigger,
          mappingVersion: reprocessPayload.mappingVersion,
          windowStart: new Date(reprocessPayload.windowStart),
          windowEnd: new Date(reprocessPayload.windowEnd),
        }),
        update: jest.fn(),
      },
      clinicalOneSyncCursor: {
        upsert: jest.fn().mockResolvedValue({
          id: 'cursor-1',
          lastSuccessfulWindowEnd: new Date(reprocessPayload.windowEnd),
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const service = new ClinicalOneSyncPersistenceService(prisma as any);

    await expect(
      service.startRun({ id: 'job-1' } as any, reprocessPayload),
    ).resolves.toMatchObject({ alreadyCovered: false });
  });

  it('refuses a job when another valid lease owns the cursor', async () => {
    const prisma = {
      clinicalOneSyncRun: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'run-1',
          studyId: payload.studyId,
          mode: payload.mode,
          source: payload.source,
          execution: payload.execution,
          trigger: payload.trigger,
          mappingVersion: payload.mappingVersion,
          windowStart: new Date(payload.windowStart),
          windowEnd: new Date(payload.windowEnd),
        }),
      },
      clinicalOneSyncCursor: {
        upsert: jest.fn().mockResolvedValue({
          id: 'cursor-1',
          lastSuccessfulWindowEnd: null,
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
    };
    const service = new ClinicalOneSyncPersistenceService(prisma as any);

    await expect(service.startRun({ id: 'job-1' } as any, payload)).rejects.toEqual(
      new ClinicalOneSyncError('LEASE_BUSY'),
    );
  });

  it('rejects a tampered job payload before acquiring a cursor lease', async () => {
    const prisma = {
      clinicalOneSyncRun: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'run-1',
          studyId: payload.studyId,
          mode: payload.mode,
          source: payload.source,
          execution: payload.execution,
          trigger: payload.trigger,
          mappingVersion: 'different-mapping',
          windowStart: new Date(payload.windowStart),
          windowEnd: new Date(payload.windowEnd),
        }),
      },
      clinicalOneSyncCursor: {
        upsert: jest.fn(),
        updateMany: jest.fn(),
      },
    };
    const service = new ClinicalOneSyncPersistenceService(prisma as any);

    await expect(service.startRun({ id: 'job-1' } as any, payload)).rejects.toEqual(
      new ClinicalOneSyncError('RUN_PAYLOAD_MISMATCH'),
    );
    expect(prisma.clinicalOneSyncCursor.upsert).not.toHaveBeenCalled();
  });

  it('advances the cursor only during successful completion', async () => {
    const transaction = {
      clinicalOneSyncCursor: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'cursor-1',
          leaseJobId: 'job-1',
          lastSuccessfulWindowEnd: null,
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      clinicalOneSyncRun: { update: jest.fn() },
    };
    const prisma = {
      $transaction: jest.fn((callback: any) => callback(transaction)),
    };
    const service = new ClinicalOneSyncPersistenceService(prisma as any);

    await service.completeRun(
      'job-1',
      'run-1',
      'cursor-1',
      payload,
      { discovered: 1, processed: 1, failed: 0, changed: 1, unchanged: 0 },
      new Date('2026-08-03T00:11:00.000Z'),
    );

    expect(transaction.clinicalOneSyncCursor.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          lastSuccessfulWindowEnd: new Date(payload.windowEnd),
          lastSuccessfulRunId: 'run-1',
          leaseJobId: null,
        }),
      }),
    );
    expect(transaction.clinicalOneSyncRun.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: JobStatus.SUCCESS }),
      }),
    );
  });

  it('releases the lease on failure without advancing the cursor', async () => {
    const transaction = {
      clinicalOneSyncRun: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'run-1',
          studyId: payload.studyId,
          mode: payload.mode,
        }),
        update: jest.fn(),
      },
      clinicalOneSyncCursor: { updateMany: jest.fn() },
    };
    const prisma = {
      $transaction: jest.fn((callback: any) => callback(transaction)),
    };
    const service = new ClinicalOneSyncPersistenceService(prisma as any);

    await service.failRun(
      'job-1',
      'SOURCE_FAILED',
      { discovered: 1, processed: 0, failed: 1, changed: 0, unchanged: 0 },
    );

    const cursorUpdate = transaction.clinicalOneSyncCursor.updateMany.mock.calls[0][0];
    expect(cursorUpdate.data).toEqual({ leaseJobId: null, leaseExpiresAt: null });
    expect(cursorUpdate.data).not.toHaveProperty('lastSuccessfulWindowEnd');
    expect(transaction.clinicalOneSyncRun.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: JobStatus.FAILED,
          lastErrorCode: 'SOURCE_FAILED',
        }),
      }),
    );
  });

  it('does not move a newer cursor backwards when an older window completes', async () => {
    const newerCursor = new Date('2026-08-03T00:30:00.000Z');
    const transaction = {
      clinicalOneSyncCursor: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'cursor-1',
          leaseJobId: 'job-1',
          lastSuccessfulWindowEnd: newerCursor,
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      clinicalOneSyncRun: { update: jest.fn() },
    };
    const prisma = {
      $transaction: jest.fn((callback: any) => callback(transaction)),
    };
    const service = new ClinicalOneSyncPersistenceService(prisma as any);

    await service.completeRun(
      'job-1',
      'run-1',
      'cursor-1',
      payload,
      { discovered: 0, processed: 0, failed: 0, changed: 0, unchanged: 0 },
    );

    const cursorData = transaction.clinicalOneSyncCursor.updateMany.mock.calls[0][0].data;
    expect(cursorData).toEqual({ leaseJobId: null, leaseExpiresAt: null });
    expect(transaction.clinicalOneSyncRun.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ cursorAfter: newerCursor }),
      }),
    );
  });

  it('never advances the incremental cursor when a reprocess run completes', async () => {
    const cursorEnd = new Date('2026-08-03T00:30:00.000Z');
    const transaction = {
      clinicalOneSyncCursor: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'cursor-1',
          leaseJobId: 'job-1',
          lastSuccessfulWindowEnd: cursorEnd,
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      clinicalOneSyncRun: { update: jest.fn() },
    };
    const prisma = {
      $transaction: jest.fn((callback: any) => callback(transaction)),
    };
    const service = new ClinicalOneSyncPersistenceService(prisma as any);

    await service.completeRun(
      'job-1',
      'run-1',
      'cursor-1',
      { ...payload, execution: ClinicalOneSyncExecution.REPROCESS },
      { discovered: 1, processed: 1, failed: 0, changed: 1, unchanged: 0 },
    );

    const cursorData = transaction.clinicalOneSyncCursor.updateMany.mock.calls[0][0].data;
    expect(cursorData).toEqual({ leaseJobId: null, leaseExpiresAt: null });
    expect(transaction.clinicalOneSyncRun.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ cursorAfter: cursorEnd }),
      }),
    );
  });

  it('establishes the incremental cursor after a successful full run', async () => {
    const transaction = {
      clinicalOneSyncCursor: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'cursor-1',
          leaseJobId: 'job-1',
          lastSuccessfulWindowEnd: null,
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      clinicalOneSyncRun: { update: jest.fn() },
    };
    const service = new ClinicalOneSyncPersistenceService({
      $transaction: jest.fn((callback: any) => callback(transaction)),
    } as any);
    const fullPayload = {
      ...payload,
      execution: ClinicalOneSyncExecution.FULL,
    };

    await service.completeRun(
      'job-1',
      'run-1',
      'cursor-1',
      fullPayload,
      { discovered: 3, processed: 3, failed: 0, changed: 3, unchanged: 0 },
    );

    expect(transaction.clinicalOneSyncCursor.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          lastSuccessfulWindowEnd: new Date(fullPayload.windowEnd),
          lastSuccessfulRunId: 'run-1',
        }),
      }),
    );
  });
});
