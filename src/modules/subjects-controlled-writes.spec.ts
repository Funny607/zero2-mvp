import { BadRequestException, ConflictException } from '@nestjs/common';
import { ValueType } from '@prisma/client';
import { SubjectsService } from './subjects.service';

const user = {
  id: 'user-1',
  email: 'monitor@zero2.local',
  name: 'Monitor',
  role: 'NCC_MONITOR',
  tokenVersion: 0,
} as any;

function transactionPrisma(tx: any) {
  tx.$queryRaw ??= jest.fn().mockResolvedValue([{ id: 'subject-1' }]);
  return {
    $transaction: jest.fn(async (input: any) => {
      if (typeof input === 'function') return input(tx);
      return Promise.all(input);
    }),
  };
}

describe('SubjectsService controlled Stage 1 writes', () => {
  it('supersedes an active due-date override without deleting its history', async () => {
    const tx = {
      monitoringField: {
        upsert: jest.fn().mockResolvedValue({ id: 'field-due-date' }),
      },
      fieldOverride: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        create: jest.fn().mockResolvedValue({ id: 'override-new' }),
      },
      auditLog: { create: jest.fn() },
    };
    const prisma = transactionPrisma(tx);
    const service = new SubjectsService(prisma as any);
    jest
      .spyOn(service as any, 'detailWithDb')
      .mockResolvedValueOnce({ subject: { id: 'subject-1' }, overrides: [] })
      .mockResolvedValueOnce({ subject: { id: 'subject-1' }, overrides: [{}] });
    jest.spyOn(service as any, 'recalculateSubjectStatus').mockResolvedValue({});

    await service.createOverride(
      'subject-1',
      {
        fieldKey: 'central_review_due_date',
        value: '2026-08-15',
        reason: 'Approved extension',
      },
      user,
    );

    expect(tx.fieldOverride.updateMany).toHaveBeenCalledWith({
      where: {
        subjectId: 'subject-1',
        fieldId: 'field-due-date',
        isActive: true,
      },
      data: expect.objectContaining({
        isActive: false,
        deactivatedAt: expect.any(Date),
        deactivatedById: user.id,
        deactivationReason: 'Superseded by a new approved due-date override',
      }),
    });
    expect(tx.fieldOverride.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        valueDate: new Date('2026-08-15T00:00:00.000Z'),
        updatedById: user.id,
      }),
    });
    expect(tx.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: 'FIELD_OVERRIDE_CREATE',
        entityId: 'override-new',
      }),
    });
  });

  it('rejects timestamp input for a date-only due-date override', async () => {
    const prisma = transactionPrisma({});
    const service = new SubjectsService(prisma as any);

    await expect(
      service.createOverride(
        'subject-1',
        {
          fieldKey: 'central_review_due_date',
          value: '2026-08-15T00:00:00Z',
          reason: 'Ambiguous instant',
        },
        user,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('returns a controlled conflict when two active overrides race', async () => {
    const prisma = {
      $transaction: jest.fn().mockRejectedValue({ code: 'P2002' }),
    };
    const service = new SubjectsService(prisma as any);

    await expect(
      service.createOverride(
        'subject-1',
        {
          fieldKey: 'central_review_due_date',
          value: '2026-08-15',
          reason: 'Approved extension',
        },
        user,
      ),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('deactivates rather than deletes an override and recalculates the subject', async () => {
    const tx = {
      fieldOverride: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'override-1',
          isActive: true,
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      auditLog: { create: jest.fn() },
    };
    const prisma = transactionPrisma(tx);
    const service = new SubjectsService(prisma as any);
    jest
      .spyOn(service as any, 'detailWithDb')
      .mockResolvedValueOnce({ subject: { id: 'subject-1' }, overrides: [{}] })
      .mockResolvedValueOnce({ subject: { id: 'subject-1' }, overrides: [] });
    const recalculate = jest
      .spyOn(service as any, 'recalculateSubjectStatus')
      .mockResolvedValue({});

    await service.deactivateOverride(
      'subject-1',
      'override-1',
      { reason: 'Extension no longer applies' },
      user,
    );

    expect(tx.fieldOverride.updateMany).toHaveBeenCalledWith({
      where: { id: 'override-1', subjectId: 'subject-1', isActive: true },
      data: expect.objectContaining({
        isActive: false,
        deactivatedById: user.id,
        deactivationReason: 'Extension no longer applies',
      }),
    });
    expect(recalculate).toHaveBeenCalledWith(tx, 'subject-1');
    expect(tx.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: 'FIELD_OVERRIDE_DEACTIVATE',
        entityId: 'override-1',
      }),
    });
    expect(tx.fieldOverride).not.toHaveProperty('delete');
  });

  it('returns paginated active and inactive override history with actor metadata', async () => {
    const row = {
      id: 'override-1',
      field: {
        key: 'central_review_due_date',
        label: 'Central Review Due Date',
        valueType: ValueType.DATE,
      },
      valueDate: new Date('2026-08-15T00:00:00.000Z'),
      reason: 'Approved extension',
      isActive: false,
      updatedBy: { id: 'user-1', name: 'Monitor' },
      createdAt: new Date('2026-08-01T00:00:00.000Z'),
      deactivatedAt: new Date('2026-08-02T00:00:00.000Z'),
      deactivatedBy: { id: 'user-2', name: 'Admin' },
      deactivationReason: 'No longer needed',
    };
    const prisma: any = {
      fieldOverride: {
        count: jest.fn().mockResolvedValue(1),
        findMany: jest.fn().mockResolvedValue([row]),
      },
    };
    prisma.$transaction = jest.fn(async (items: any[]) => Promise.all(items));
    const service = new SubjectsService(prisma);
    jest.spyOn(service as any, 'getSubjectOrThrow').mockResolvedValue({ id: 'subject-1' });

    const result = await service.listOverrideHistory('subject-1', {
      page: 1,
      pageSize: 25,
      status: 'inactive',
    });

    expect(prisma.fieldOverride.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ isActive: false }),
      }),
    );
    expect(result).toEqual({
      data: [
        expect.objectContaining({
          id: 'override-1',
          value: '2026-08-15T00:00:00.000Z',
          isActive: false,
          createdBy: { id: 'user-1', name: 'Monitor' },
          deactivatedBy: { id: 'user-2', name: 'Admin' },
        }),
      ],
      pagination: {
        page: 1,
        pageSize: 25,
        total: 1,
        totalPages: 1,
      },
    });
  });

  it('requires a reason for an actual hide or restore but treats a repeated state as a no-op', async () => {
    const tx = {
      subject: { update: jest.fn() },
      auditLog: { create: jest.fn() },
    };
    const prisma = transactionPrisma(tx);
    const service = new SubjectsService(prisma as any);
    jest
      .spyOn(service as any, 'getSubjectOrThrow')
      .mockResolvedValueOnce({ id: 'subject-1', isHidden: false })
      .mockResolvedValueOnce({ id: 'subject-1', isHidden: false });

    await expect(
      service.setHidden('subject-1', { isHidden: true }, user),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.setHidden('subject-1', { isHidden: false }, user),
    ).resolves.toEqual(expect.objectContaining({ id: 'subject-1', isHidden: false }));
    expect(tx.subject.update).not.toHaveBeenCalled();
    expect(tx.auditLog.create).not.toHaveBeenCalled();
  });

  it('returns paginated redacted subject history with safe actor metadata', async () => {
    const entry = {
      id: 'audit-1',
      actorUserId: 'user-1',
      actorUser: { id: 'user-1', name: 'Monitor' },
      subjectId: 'subject-1',
      action: 'SUBJECT_HIDE',
      entityType: 'Subject',
      entityId: 'subject-1',
      beforeJson: { hidden: false },
      afterJson: { hidden: true },
      reason: 'Duplicate investigation',
      createdAt: new Date('2026-08-01T00:00:00.000Z'),
    };
    const prisma: any = {
      auditLog: {
        count: jest.fn().mockResolvedValue(1),
        findMany: jest.fn().mockResolvedValue([entry]),
      },
    };
    prisma.$transaction = jest.fn(async (items: any[]) => Promise.all(items));
    const service = new SubjectsService(prisma);
    jest.spyOn(service as any, 'getSubjectOrThrow').mockResolvedValue({ id: 'subject-1' });

    const result = await service.history('subject-1', {
      page: 1,
      pageSize: 25,
      action: 'SUBJECT_HIDE',
    });

    expect(prisma.auditLog.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { subjectId: 'subject-1', action: 'SUBJECT_HIDE' },
      }),
    );
    expect(result.data[0]).toEqual(
      expect.objectContaining({
        id: 'audit-1',
        actor: { id: 'user-1', name: 'Monitor' },
        sensitiveDetails: { available: true, redacted: true },
      }),
    );
    expect(result.data[0]).not.toHaveProperty('beforeJson');
    expect(result.data[0]).not.toHaveProperty('afterJson');
  });

  it('projects NSC assignment history without exposing full audit snapshots', async () => {
    const entry = {
      id: 'audit-2',
      actorUserId: 'user-1',
      actorUser: { id: 'user-1', name: 'Monitor' },
      subjectId: 'subject-1',
      action: 'MANUAL_FIELD_UPDATE',
      entityType: 'ManualValue',
      entityId: null,
      beforeJson: {
        subject: { nscAssignment: 'AB', nccComments: 'not returned' },
      },
      afterJson: {
        subject: { nscAssignment: 'CD', nccComments: 'not returned' },
      },
      reason: 'Reassigned workload',
      createdAt: new Date('2026-08-01T00:00:00.000Z'),
    };
    const prisma: any = {
      auditLog: {
        count: jest.fn().mockResolvedValue(1),
        findMany: jest.fn().mockResolvedValue([entry]),
      },
    };
    prisma.$transaction = jest.fn(async (items: any[]) => Promise.all(items));
    const service = new SubjectsService(prisma);
    jest.spyOn(service as any, 'getSubjectOrThrow').mockResolvedValue({ id: 'subject-1' });

    const result = await service.assignmentHistory('subject-1', {
      page: 1,
      pageSize: 25,
    });

    expect(result.data[0]).toEqual({
      id: 'audit-2',
      subjectId: 'subject-1',
      fieldKey: 'nsc',
      previousValue: 'AB',
      value: 'CD',
      reason: 'Reassigned workload',
      actor: { id: 'user-1', name: 'Monitor' },
      createdAt: '2026-08-01T00:00:00.000Z',
    });
    expect(JSON.stringify(result)).not.toContain('not returned');
  });
});
