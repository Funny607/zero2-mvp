import { NotFoundException } from '@nestjs/common';
import { ImportService } from './import.service';

describe('ImportService sensitive error access', () => {
  const user = {
    id: 'data-manager-1',
    email: 'data.manager@zero2.local',
    name: 'Data Manager',
    role: 'DATA_MANAGER',
    tokenVersion: 0,
  } as any;

  it('returns redacted error summaries', async () => {
    const prisma = {
      importBatch: { findUnique: jest.fn().mockResolvedValue({ id: 'batch-1' }) },
      importError: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'error-1',
            importBatchId: 'batch-1',
            rowNumber: 7,
            errorMessage: 'Invalid row',
            rawRow: { subject: 'SENSITIVE' },
            createdAt: new Date(),
          },
        ]),
      },
    };
    const service = new ImportService(prisma as any, {} as any);

    const result = await service.getErrors('batch-1');

    expect(result[0]).not.toHaveProperty('rawRow');
    expect(result[0].sensitiveDetails.available).toBe(true);
  });

  it('reveals one source row and records the access', async () => {
    const error = {
      id: 'error-1',
      importBatchId: 'batch-1',
      rowNumber: 7,
      rawRow: { subject: 'SENSITIVE' },
    };
    const prisma = {
      importError: { findFirst: jest.fn().mockResolvedValue(error) },
      auditLog: { create: jest.fn().mockResolvedValue({ id: 'audit-1' }) },
    };
    const service = new ImportService(prisma as any, {} as any);

    await expect(
      service.getErrorSensitiveDetails('batch-1', 'error-1', user),
    ).resolves.toEqual(error);
    expect(prisma.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        actorUserId: user.id,
        action: 'IMPORT_ERROR_SENSITIVE_DETAILS_VIEWED',
      }),
    });
  });

  it('rejects an error that does not belong to the requested batch', async () => {
    const prisma = {
      importError: { findFirst: jest.fn().mockResolvedValue(null) },
      auditLog: { create: jest.fn() },
    };
    const service = new ImportService(prisma as any, {} as any);

    await expect(
      service.getErrorSensitiveDetails('batch-1', 'error-2', user),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.auditLog.create).not.toHaveBeenCalled();
  });
});
