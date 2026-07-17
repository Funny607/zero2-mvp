import { FileType } from '@prisma/client';
import { ImportService } from './import.service';

describe('ImportService subject ordering', () => {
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
    const prisma = {
      importError: { create: jest.fn() },
      importBatch: {
        update: jest.fn(async ({ data }: any) => ({ id: 'batch-1', ...data })),
      },
    };
    const service = new ImportService(prisma as any, subjectsService as any);
    const csv = Buffer.from(
      [
        'subjectNumber,site,registrationDate,Marker',
        'A-001,SITE,2026-01-01,1',
        'A-001,SITE,2026-01-01,2',
        'B-001,SITE,2026-01-01,1',
      ].join('\n'),
    );

    const result = await service.process('batch-1', csv, 'test.csv', FileType.CSV, 'user-1');

    expect(sameSubjectOverlap).toBe(false);
    expect(order.indexOf('end:A-001:1')).toBeLessThan(order.indexOf('start:A-001:2'));
    expect(result).toEqual(
      expect.objectContaining({ totalRows: 3, insertedRows: 2, updatedRows: 1, failedRows: 0 }),
    );
    expect(subjectsService.recalculateStage1FromRows).not.toHaveBeenCalled();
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
    const prisma = {
      importError: { create: jest.fn() },
      importBatch: {
        update: jest.fn(async ({ data }: any) => ({ id: 'batch-1', ...data })),
      },
    };
    const service = new ImportService(prisma as any, subjectsService as any);
    const csv = Buffer.from(
      [
        'Subject Number,Site,Visit/Event Title,Visit/Event Instance,Form Title,Repeating Section Number,Question Label,Type of Change,Date & Time,Value',
        'Z08-0001,Adelaide,Registration,N/A,Patient Demographics,N/A,Remote monitoring complete?,CREATED,20-Mar-2026 03:28,Yes',
        'Z08-0001,Adelaide,Registration,N/A,Patient Demographics,N/A,Last name,CREATED,20-Mar-2026 03:20,Blinded',
      ].join('\n'),
    );

    const result = await service.process(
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
    const prisma = {
      importError: { create: jest.fn() },
      importBatch: {
        update: jest.fn(async ({ data }: any) => ({ id: 'batch-1', ...data })),
      },
    };
    const service = new ImportService(prisma as any, subjectsService as any);
    const csv = Buffer.from(
      [
        'Subject Number,Site,Visit/Event Title,Form Title,Question Label,Type of Change,Date & Time,Value',
        'Z08-0001,Adelaide,Registration,Patient Demographics,Remote monitoring complete?,CREATED,20-Mar-2026 03:28,Yes',
        'Z08-0001,Adelaide,Registration,Patient Demographics,Last name,CREATED,20-Mar-2026 03:20,Blinded',
      ].join('\n'),
    );

    const result = await service.process(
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

  it('rejects a header-only import instead of reporting an empty success', async () => {
    const subjectsService = {
      upsertSubjectFromImport: jest.fn(),
      recalculateStage1FromRows: jest.fn(),
    };
    const prisma = {
      importError: { create: jest.fn() },
      importBatch: { update: jest.fn() },
    };
    const service = new ImportService(prisma as any, subjectsService as any);

    await expect(
      service.process(
        'batch-1',
        Buffer.from('subjectNumber,site,registrationDate\n'),
        'empty.csv',
        FileType.CSV,
        'user-1',
      ),
    ).rejects.toThrow('Import file contains no data rows');
    expect(prisma.importBatch.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'FAILED', totalRows: 0, failedRows: 1 }),
      }),
    );
  });
});
