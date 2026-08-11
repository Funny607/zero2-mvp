import { NotFoundException } from '@nestjs/common';
import { EntityLogService } from './entity-log.service';

describe('EntityLogService', () => {
  const auditEntry = {
    id: '6bbd78da-1dde-4e5e-a82d-e6477426f68f',
    actorUserId: 'user-1',
    actorUser: { id: 'user-1', email: 'admin@example.test', name: 'Admin' },
    subjectId: 'subject-1',
    subject: { id: 'subject-1', subjectNumber: 'TEST-SUBJECT' },
    action: 'SUBJECT_UPDATED',
    entityType: 'Subject',
    entityId: 'subject-1',
    beforeJson: { protectedValue: 'DO-NOT-LOG-BEFORE' },
    afterJson: { protectedValue: 'DO-NOT-LOG-AFTER' },
    reason: 'Approved update',
    createdAt: new Date('2026-08-11T00:00:00.000Z'),
  };

  it('creates audit detail and a log without protected snapshots', async () => {
    const prisma = {
      auditLog: { findUnique: jest.fn().mockResolvedValue(auditEntry) },
    };
    const service = new EntityLogService(prisma as any);

    const detail = await service.auditDetail(auditEntry.id);
    const fileName = detail.logFolder.files[0].name;
    const log = await service.auditLog(auditEntry.id, fileName);

    expect(detail.actor).toEqual(expect.objectContaining({ email: 'admin@example.test' }));
    expect(detail).not.toHaveProperty('beforeJson');
    expect(detail).not.toHaveProperty('afterJson');
    expect(log).toContain('SUBJECT_UPDATED');
    expect(log).not.toContain('DO-NOT-LOG-BEFORE');
    expect(log).not.toContain('DO-NOT-LOG-AFTER');
  });

  it('renders job attempts and safe error codes without subject references or secrets', async () => {
    const job = {
      id: 'd726b9bb-7fc5-4680-aa8b-c239dd389e3f',
      type: 'C1_INCREMENTAL_SYNC',
      status: 'FAILED',
      requestedById: 'user-1',
      progressTotal: 1,
      progressProcessed: 0,
      progressFailed: 1,
      attemptCount: 1,
      maxAttempts: 3,
      createdAt: new Date('2026-08-11T00:00:00.000Z'),
      startedAt: new Date('2026-08-11T00:00:01.000Z'),
      heartbeatAt: new Date('2026-08-11T00:00:02.000Z'),
      finishedAt: new Date('2026-08-11T00:00:03.000Z'),
      lastError: 'clientSecret=DO-NOT-LOG-SECRET',
      attempts: [
        {
          attemptNumber: 1,
          status: 'FAILED',
          workerId: 'worker-1',
          startedAt: new Date('2026-08-11T00:00:01.000Z'),
          heartbeatAt: new Date('2026-08-11T00:00:02.000Z'),
          finishedAt: new Date('2026-08-11T00:00:03.000Z'),
          errorMessage: 'Bearer DO-NOT-LOG-TOKEN',
        },
      ],
      importBatch: null,
      c1SyncRun: {
        id: 'run-1',
        source: 'API',
        execution: 'INCREMENTAL',
        trigger: 'MANUAL',
        mappingVersion: 'mapping-v1',
        status: 'FAILED',
        windowStart: new Date('2026-08-10T23:59:00.000Z'),
        windowEnd: new Date('2026-08-11T00:00:00.000Z'),
        discoveredSubjects: 1,
        processedSubjects: 0,
        failedSubjects: 1,
        changedSnapshots: 0,
        unchangedSnapshots: 0,
        lastErrorCode: 'C1_HTTP_500',
        startedAt: new Date('2026-08-11T00:00:01.000Z'),
        finishedAt: new Date('2026-08-11T00:00:03.000Z'),
        createdAt: new Date('2026-08-11T00:00:00.000Z'),
        errors: [
          {
            attemptNumber: 1,
            phase: 'SUBJECT_LOAD',
            errorCode: 'C1_HTTP_500',
            retryable: true,
            subjectReference: 'DO-NOT-LOG-SUBJECT',
            createdAt: new Date('2026-08-11T00:00:02.000Z'),
          },
        ],
      },
    };
    const prisma = {
      backgroundJob: { findUnique: jest.fn().mockResolvedValue(job) },
    };
    const service = new EntityLogService(prisma as any);
    const folder = await service.jobFolder(job.id);
    const log = await service.jobLog(job.id, folder.files[0].name);

    expect(log).toContain('C1_HTTP_500');
    expect(log).toContain('BACKGROUND_JOB_ATTEMPT');
    expect(log).not.toContain('DO-NOT-LOG-SUBJECT');
    expect(log).not.toContain('DO-NOT-LOG-TOKEN');
    expect(log).not.toContain('DO-NOT-LOG-SECRET');
  });

  it('rejects unknown log entities and file names', async () => {
    const prisma = {
      auditLog: { findUnique: jest.fn().mockResolvedValue(null) },
    };
    const service = new EntityLogService(prisma as any);

    await expect(service.auditFolder(auditEntry.id)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
