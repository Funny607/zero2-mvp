import { FileType } from '@prisma/client';
import { ImportProcessorService } from './import-processor.service';

function withAtomicTransaction<T extends object>(database: T) {
  return Object.assign(database, {
    $transaction: jest.fn((callback: (transaction: T) => unknown) =>
      callback(database),
    ),
  });
}

describe('ImportProcessorService subject ordering', () => {
  it('keeps rows sequential per subject while processing subjects concurrently', async () => {
    const activeSubjects = new Set<string>();
    const order: string[] = [];
    let sameSubjectOverlap = false;
    const seen = new Set<string>();

    const subjectsService = {
      upsertSubjectFromImport: jest.fn(async (row: any) => {
        if (activeSubjects.has(row.subjectNumber)) sameSubjectOverlap = true;
        activeSubjects.add(row.subjectNumber);
        order.push(`start:${row.subjectNumber}:${row.Marker}`);
        await new Promise((resolve) => setTimeout(resolve, 5));
        order.push(`end:${row.subjectNumber}:${row.Marker}`);
        activeSubjects.delete(row.subjectNumber);
        const inserted = !seen.has(row.subjectNumber);
        seen.add(row.subjectNumber);
        return { inserted };
      }),
      recalculateStage1FromRows: jest.fn(),
    };
    const prisma = withAtomicTransaction({
      importError: { create: jest.fn() },
      importBatch: {
        update: jest.fn(async ({ data }: any) => ({ id: 'batch-1', ...data })),
      },
    });
    const reportsService = { projectC1Rows: jest.fn() };
    const service = new ImportProcessorService(
      prisma as any,
      subjectsService as any,
      reportsService as any,
    );
    const csv = Buffer.from(
      [
        'subjectNumber,site,registrationDate,Marker',
        'A-001,SITE,2026-01-01,1',
        'A-001,SITE,2026-01-01,2',
        'B-001,SITE,2026-01-01,1',
      ].join('\n'),
    );

    const result = await service.processBuffer(
      'batch-1',
      csv,
      'test.csv',
      FileType.CSV,
      'user-1',
    );

    expect(sameSubjectOverlap).toBe(false);
    expect(order.indexOf('end:A-001:1')).toBeLessThan(order.indexOf('start:A-001:2'));
    expect(result).toEqual(
      expect.objectContaining({ totalRows: 3, insertedRows: 2, updatedRows: 1, failedRows: 0 }),
    );
    expect(subjectsService.recalculateStage1FromRows).not.toHaveBeenCalled();
  });

  it('processes rows sequentially inside the atomic transaction', async () => {
    let active = 0;
    let maximumActive = 0;
    const subjectsService = {
      upsertSubjectFromImport: jest.fn(async () => {
        active += 1;
        maximumActive = Math.max(maximumActive, active);
        await new Promise((resolve) => setTimeout(resolve, 5));
        active -= 1;
        return { inserted: true };
      }),
      recalculateStage1FromRows: jest.fn(),
    };
    const prisma = withAtomicTransaction({
      importError: { create: jest.fn() },
      importBatch: {
        update: jest.fn(async ({ data }: any) => ({ id: 'batch-1', ...data })),
      },
    });
    const reportsService = { projectC1Rows: jest.fn() };
    const service = new ImportProcessorService(
      prisma as any,
      subjectsService as any,
      reportsService as any,
    );
    const csv = Buffer.from([
      'subjectNumber,site,registrationDate',
      ...Array.from(
        { length: 8 },
        (_, index) => `SUBJECT-${index},SITE,2026-01-01`,
      ),
    ].join('\n'));

    await service.processBuffer(
      'batch-1',
      csv,
      'test.csv',
      FileType.CSV,
      'user-1',
    );

    expect(maximumActive).toBe(1);
  });

  it('propagates heartbeat failures so the durable job can retry', async () => {
    const subjectsService = {
      upsertSubjectFromImport: jest.fn().mockResolvedValue({ inserted: true }),
      recalculateStage1FromRows: jest.fn(),
    };
    const prisma = withAtomicTransaction({
      importError: { create: jest.fn() },
      importBatch: { update: jest.fn() },
    });
    const reportsService = { projectC1Rows: jest.fn() };
    const service = new ImportProcessorService(
      prisma as any,
      subjectsService as any,
      reportsService as any,
    );

    await expect(
      service.processBuffer(
        'batch-1',
        Buffer.from(
          'subjectNumber,site,registrationDate\nSUBJECT-1,SITE,2026-01-01',
        ),
        'test.csv',
        FileType.CSV,
        'user-1',
        async () => {
          throw new Error('job lease lost');
        },
      ),
    ).rejects.toThrow('job lease lost');
    expect(prisma.importBatch.update).not.toHaveBeenCalled();
  });

  it('runs one Stage 1 projection after all long-form rows for a subject', async () => {
    let first = true;
    const subjectsService = {
      upsertSubjectFromImport: jest.fn(async () => {
        const inserted = first;
        first = false;
        return { inserted };
      }),
      recalculateStage1FromRows: jest.fn().mockResolvedValue({ mappedFieldCount: 2 }),
    };
    const prisma = withAtomicTransaction({
      importError: { create: jest.fn() },
      rawEventObservation: {
        findMany: jest.fn().mockResolvedValue([
          {
            sourceRowNumber: 2,
            rawEvent: {
              rawJson: {
                'Subject Number': 'Z08-0001',
                'Question Label': 'Remote monitoring complete?',
              },
              sourceRowHash: 'hash-1',
            },
          },
          {
            sourceRowNumber: 3,
            rawEvent: {
              rawJson: {
                'Subject Number': 'Z08-0001',
                'Question Label': 'Last name',
              },
              sourceRowHash: 'hash-2',
            },
          },
        ]),
      },
      importBatch: {
        update: jest.fn(async ({ data }: any) => ({ id: 'batch-1', ...data })),
      },
    });
    const reportsService = { projectC1Rows: jest.fn().mockResolvedValue({ reportCount: 0 }) };
    const service = new ImportProcessorService(
      prisma as any,
      subjectsService as any,
      reportsService as any,
    );
    const csv = Buffer.from(
      [
        'Subject Number,Site,Visit/Event Title,Visit/Event Instance,Form Title,Repeating Section Number,Question Label,Type of Change,Date & Time,Value',
        'Z08-0001,Adelaide,Registration,N/A,Patient Demographics,N/A,Remote monitoring complete?,CREATED,20-Mar-2026 03:28,Yes',
        'Z08-0001,Adelaide,Registration,N/A,Patient Demographics,N/A,Last name,CREATED,20-Mar-2026 03:20,Blinded',
      ].join('\n'),
    );

    const result = await service.processBuffer(
      'batch-1',
      csv,
      'subject-data.csv',
      FileType.CSV,
      'user-1',
    );

    expect(subjectsService.recalculateStage1FromRows).toHaveBeenCalledTimes(1);
    expect(subjectsService.recalculateStage1FromRows).toHaveBeenCalledWith(
      'Z08-0001',
      expect.arrayContaining([
        expect.objectContaining({ 'Question Label': 'Remote monitoring complete?' }),
        expect.objectContaining({ 'Question Label': 'Last name' }),
      ]),
      expect.any(Date),
      prisma,
    );
    expect(reportsService.projectC1Rows).toHaveBeenCalledTimes(1);
    expect(reportsService.projectC1Rows).toHaveBeenCalledWith(
      'Z08-0001',
      expect.arrayContaining([
        expect.objectContaining({ 'Question Label': 'Remote monitoring complete?' }),
      ]),
      undefined,
      expect.any(Date),
      prisma,
    );
    expect(result).toEqual(
      expect.objectContaining({
        status: 'SUCCESS',
        totalRows: 2,
        insertedRows: 1,
        updatedRows: 1,
        failedRows: 0,
      }),
    );
  });

  it('marks all subject rows failed when its Stage 1 projection fails', async () => {
    const subjectsService = {
      upsertSubjectFromImport: jest.fn().mockResolvedValue({ inserted: false }),
      recalculateStage1FromRows: jest.fn().mockRejectedValue(new Error('projection error')),
    };
    const prisma = withAtomicTransaction({
      importError: { create: jest.fn() },
      rawEventObservation: {
        findMany: jest.fn().mockResolvedValue([
          {
            sourceRowNumber: 2,
            rawEvent: {
              rawJson: {
                'Subject Number': 'Z08-0001',
                'Question Label': 'Remote monitoring complete?',
              },
              sourceRowHash: 'hash-1',
            },
          },
          {
            sourceRowNumber: 3,
            rawEvent: {
              rawJson: {
                'Subject Number': 'Z08-0001',
                'Question Label': 'Last name',
              },
              sourceRowHash: 'hash-2',
            },
          },
        ]),
      },
      importBatch: {
        update: jest.fn(async ({ data }: any) => ({ id: 'batch-1', ...data })),
      },
    });
    const reportsService = { projectC1Rows: jest.fn() };
    const service = new ImportProcessorService(
      prisma as any,
      subjectsService as any,
      reportsService as any,
    );
    const csv = Buffer.from(
      [
        'Subject Number,Site,Visit/Event Title,Form Title,Question Label,Type of Change,Date & Time,Value',
        'Z08-0001,Adelaide,Registration,Patient Demographics,Remote monitoring complete?,CREATED,20-Mar-2026 03:28,Yes',
        'Z08-0001,Adelaide,Registration,Patient Demographics,Last name,CREATED,20-Mar-2026 03:20,Blinded',
      ].join('\n'),
    );

    const result = await service.processBuffer(
      'batch-1',
      csv,
      'subject-data.csv',
      FileType.CSV,
      'user-1',
    );

    expect(result).toEqual(
      expect.objectContaining({
        status: 'FAILED',
        totalRows: 2,
        insertedRows: 0,
        updatedRows: 0,
        failedRows: 2,
      }),
    );
    expect(prisma.importError.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          errorMessage: 'Stage 1 projection failed: projection error',
        }),
      }),
    );
  });

  it('reports a Stage 2 projection failure without mislabelling it as Stage 1', async () => {
    const subjectsService = {
      upsertSubjectFromImport: jest.fn().mockResolvedValue({ inserted: false }),
      recalculateStage1FromRows: jest.fn().mockResolvedValue({ mappedFieldCount: 1 }),
    };
    const reportsService = {
      projectC1Rows: jest.fn().mockRejectedValue(new Error('report projection error')),
    };
    const prisma = withAtomicTransaction({
      importError: { create: jest.fn() },
      rawEventObservation: {
        findMany: jest.fn().mockResolvedValue([
          {
            sourceRowNumber: 2,
            rawEvent: {
              rawJson: {
                'Subject Number': 'Z08-0001',
                'Question Label': 'Report Type',
              },
              sourceRowHash: 'hash-1',
            },
          },
        ]),
      },
      importBatch: {
        update: jest.fn(async ({ data }: any) => ({ id: 'batch-1', ...data })),
      },
    });
    const service = new ImportProcessorService(
      prisma as any,
      subjectsService as any,
      reportsService as any,
    );

    const result = await service.processBuffer(
      'batch-1',
      Buffer.from(
        [
          'Subject Number,Site,Visit/Event Title,Form Title,Question Label,Type of Change,Date & Time,Value',
          'Z08-0001,Adelaide,ZERO Reports,ZERO Report Tracking,Report Type,CREATED,20-Mar-2026 03:28,Molecular',
        ].join('\n'),
      ),
      'subject-data.csv',
      FileType.CSV,
      'user-1',
    );

    expect(result).toEqual(
      expect.objectContaining({ status: 'FAILED', totalRows: 1, failedRows: 1 }),
    );
    expect(prisma.importError.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          errorMessage: 'Stage 2 projection failed: report projection error',
        }),
      }),
    );
  });

  it('rejects a header-only import instead of reporting an empty success', async () => {
    const subjectsService = {
      upsertSubjectFromImport: jest.fn(),
      recalculateStage1FromRows: jest.fn(),
    };
    const prisma = withAtomicTransaction({
      importError: { create: jest.fn() },
      importBatch: {
        update: jest.fn(async ({ data }: any) => ({ id: 'batch-1', ...data })),
      },
    });
    const reportsService = { projectC1Rows: jest.fn() };
    const service = new ImportProcessorService(
      prisma as any,
      subjectsService as any,
      reportsService as any,
    );

    await expect(
      service.processBuffer(
        'batch-1',
        Buffer.from('subjectNumber,site,registrationDate\n'),
        'empty.csv',
        FileType.CSV,
        'user-1',
      ),
    ).resolves.toEqual(expect.objectContaining({ status: 'FAILED', failedRows: 1 }));
    expect(prisma.importBatch.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'FAILED', totalRows: 0, failedRows: 1 }),
      }),
    );
  });
});
