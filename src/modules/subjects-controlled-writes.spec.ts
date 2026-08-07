import { ConflictException } from '@nestjs/common';
import { SubjectsService } from './subjects.service';

describe('SubjectsService controlled Stage 1 writes', () => {
  it('does not expose retired override or hide write methods', () => {
    const service = new SubjectsService({} as any);

    expect(service).not.toHaveProperty('createOverride');
    expect(service).not.toHaveProperty('listOverrideHistory');
    expect(service).not.toHaveProperty('deactivateOverride');
    expect(service).not.toHaveProperty('setHidden');
  });

  it('fails closed when a persisted Stage 1 projection uses the retired rule version', async () => {
    const prisma: any = {
      subjectStageStatus: {
        findUnique: jest.fn().mockResolvedValue({
          stageKey: 'stage1',
          ruleVersion: 'stage1-v1',
        }),
      },
      subjectFieldProjection: {
        findMany: jest.fn().mockResolvedValue([]),
      },
    };
    const service = new SubjectsService(prisma);
    jest.spyOn(service as any, 'getSubjectOrThrow').mockResolvedValue({ id: 'subject-1' });

    await expect(service.stageProjection('subject-1', 'stage1')).rejects.toThrow(
      ConflictException,
    );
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
