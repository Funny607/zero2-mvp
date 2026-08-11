import { NotFoundException } from '@nestjs/common';
import { AuditController } from './audit.controller';

describe('AuditController sensitive access contract', () => {
  const entry = {
    id: '6bbd78da-1dde-4e5e-a82d-e6477426f68f',
    actorUserId: 'user-1',
    subjectId: 'subject-1',
    action: 'SUBJECT_UPDATED',
    entityType: 'Subject',
    entityId: 'subject-1',
    beforeJson: { secret: 'before' },
    afterJson: { secret: 'after' },
    reason: null,
    createdAt: new Date('2026-07-22T00:00:00.000Z'),
  };

  it('returns redacted summaries from the list endpoint', async () => {
    const prisma = {
      auditLog: { findMany: jest.fn().mockResolvedValue([entry]) },
    };
    const controller = new AuditController(prisma as any, {} as any);

    const result = await controller.list({ take: 100 });

    expect(result[0]).not.toHaveProperty('beforeJson');
    expect(result[0]).not.toHaveProperty('afterJson');
    expect(result[0].sensitiveDetails.available).toBe(true);
  });

  it('reveals snapshots only through the explicit endpoint and audits access', async () => {
    const prisma = {
      auditLog: {
        findUnique: jest.fn().mockResolvedValue(entry),
        create: jest.fn().mockResolvedValue({ id: 'access-log' }),
      },
    };
    const controller = new AuditController(prisma as any, {} as any);

    await expect(
      controller.sensitiveDetails(entry.id, { user: { id: 'auditor-1' } }),
    ).resolves.toEqual({
      id: entry.id,
      beforeJson: { secret: 'before' },
      afterJson: { secret: 'after' },
    });
    expect(prisma.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        actorUserId: 'auditor-1',
        action: 'AUDIT_SENSITIVE_DETAILS_VIEWED',
        entityId: entry.id,
      }),
    });
  });

  it('does not create an access audit for a missing entry', async () => {
    const prisma = {
      auditLog: {
        findUnique: jest.fn().mockResolvedValue(null),
        create: jest.fn(),
      },
    };
    const controller = new AuditController(prisma as any, {} as any);

    await expect(
      controller.sensitiveDetails(entry.id, { user: { id: 'auditor-1' } }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.auditLog.create).not.toHaveBeenCalled();
  });

  it('opens a redacted audit detail and its virtual log folder through the log service', async () => {
    const entityLogs = {
      auditDetail: jest.fn().mockResolvedValue({ id: entry.id, logFolder: { files: [] } }),
      auditFolder: jest.fn().mockResolvedValue({ path: `zero2://logs/audit/${entry.id}` }),
      auditLog: jest.fn().mockResolvedValue('# safe log'),
    };
    const controller = new AuditController({} as any, entityLogs as any);

    await expect(controller.detail(entry.id)).resolves.toEqual({
      id: entry.id,
      logFolder: { files: [] },
    });
    await expect(controller.logFolder(entry.id)).resolves.toEqual({
      path: `zero2://logs/audit/${entry.id}`,
    });
    await expect(controller.logFile(entry.id, `audit-${entry.id}.log`)).resolves.toBe(
      '# safe log',
    );
  });
});
