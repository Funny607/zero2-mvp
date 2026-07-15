import { BadRequestException } from '@nestjs/common';
import { SourceType, ValueType } from '@prisma/client';
import { FieldOverrideService } from '../src/modules/manual-fields/field-override.service';

describe('FieldOverrideService approved override rules', () => {
  const subjectDataApi = { findById: jest.fn() };
  const fieldDataApi = { findByKey: jest.fn() };
  const overrideDataApi = { create: jest.fn(), deactivate: jest.fn() };
  const auditLogDataApi = { create: jest.fn() };
  const statusService = { recalculateSubject: jest.fn() };
  const subjectService = { getSubjectDetail: jest.fn() };

  const user = { id: 'user-1', email: 'admin@zero2.local', role: 'ADMIN' } as any;

  let service: FieldOverrideService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new FieldOverrideService(
      subjectDataApi as any,
      fieldDataApi as any,
      overrideDataApi as any,
      auditLogDataApi as any,
      statusService as any,
      subjectService as any,
    );
    subjectDataApi.findById.mockResolvedValue({ id: 'subject-1' });
  });

  it('allows approved derived due-date override', async () => {
    fieldDataApi.findByKey.mockResolvedValue({
      id: 'field-due',
      key: 'central_review_due_date',
      sourceType: SourceType.DERIVED,
      valueType: ValueType.DATE,
    });
    overrideDataApi.create.mockResolvedValue({ id: 'override-1' });
    subjectService.getSubjectDetail.mockResolvedValue({ id: 'subject-1' });

    const result = await service.createOverride(
      'subject-1',
      { fieldKey: 'central_review_due_date', value: '2026-07-01', reason: 'approved' },
      user,
    );

    expect(result).toEqual({ id: 'subject-1' });
    expect(overrideDataApi.create).toHaveBeenCalled();
    expect(auditLogDataApi.create).toHaveBeenCalled();
  });

  it('rejects invalid due date before Prisma write', async () => {
    fieldDataApi.findByKey.mockResolvedValue({
      id: 'field-due',
      key: 'central_review_due_date',
      sourceType: SourceType.DERIVED,
      valueType: ValueType.DATE,
    });

    await expect(
      service.createOverride(
        'subject-1',
        { fieldKey: 'central_review_due_date', value: 'not-a-date', reason: 'bad' },
        user,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(overrideDataApi.create).not.toHaveBeenCalled();
  });

  it('rejects C1/EDC sourced fields', async () => {
    fieldDataApi.findByKey.mockResolvedValue({
      id: 'field-comments',
      key: 'ncc_comments',
      sourceType: SourceType.C1,
      valueType: ValueType.TEXT,
    });

    await expect(
      service.createOverride(
        'subject-1',
        { fieldKey: 'ncc_comments', value: 'wrong place', reason: 'bad' },
        user,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(overrideDataApi.create).not.toHaveBeenCalled();
  });
});
