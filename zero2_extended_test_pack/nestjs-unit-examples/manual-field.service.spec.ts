import { BadRequestException } from '@nestjs/common';
import { SourceType, ValueType } from '@prisma/client';
import { ManualFieldService } from '../src/modules/manual-fields/manual-field.service';

describe('ManualFieldService client feedback rules', () => {
  const subjectDataApi = { findById: jest.fn() };
  const fieldDataApi = { findByKey: jest.fn() };
  const manualValueDataApi = { findBySubjectAndField: jest.fn(), upsertValue: jest.fn() };
  const auditLogDataApi = { create: jest.fn() };
  const statusService = { recalculateSubject: jest.fn() };
  const subjectService = { getSubjectDetail: jest.fn() };

  const user = { id: 'user-1', email: 'admin@zero2.local', role: 'ADMIN' } as any;

  let service: ManualFieldService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new ManualFieldService(
      subjectDataApi as any,
      fieldDataApi as any,
      manualValueDataApi as any,
      auditLogDataApi as any,
      statusService as any,
      subjectService as any,
    );
    subjectDataApi.findById.mockResolvedValue({ id: 'subject-1' });
  });

  it('allows NSC assignment as the only dashboard manual field', async () => {
    fieldDataApi.findByKey.mockResolvedValue({
      id: 'field-nsc',
      key: 'nsc',
      sourceType: SourceType.MANUAL,
      valueType: ValueType.TEXT,
    });
    manualValueDataApi.findBySubjectAndField.mockResolvedValue(null);
    manualValueDataApi.upsertValue.mockResolvedValue({ id: 'manual-1', valueText: 'SB' });
    subjectService.getSubjectDetail.mockResolvedValue({ id: 'subject-1', nsc: 'SB' });

    const result = await service.updateManualFields(
      'subject-1',
      { fields: [{ key: 'nsc', value: 'SB' }], reason: 'assign NSC' } as any,
      user,
    );

    expect(result).toEqual({ id: 'subject-1', nsc: 'SB' });
    expect(auditLogDataApi.create).toHaveBeenCalled();
  });

  it('rejects C1/EDC comments as read-only dashboard data', async () => {
    fieldDataApi.findByKey.mockResolvedValue({
      id: 'field-comments',
      key: 'ncc_comments',
      sourceType: SourceType.C1,
      valueType: ValueType.TEXT,
    });

    await expect(
      service.updateManualFields(
        'subject-1',
        { fields: [{ key: 'ncc_comments', value: 'wrong place' }], reason: 'bad' } as any,
        user,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(manualValueDataApi.upsertValue).not.toHaveBeenCalled();
  });
});
