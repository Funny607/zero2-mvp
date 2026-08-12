import { FileType, JobStatus } from '@prisma/client';
import { ImportProcessorService } from './import-processor.service';

function harness() {
  const transaction = {
    importBatch: { update: jest.fn() },
    rawEventObservation: { findMany: jest.fn() },
  };
  const prisma = {
    $transaction: jest.fn((callback: any) => callback(transaction)),
    importError: { create: jest.fn().mockResolvedValue({}) },
    importBatch: {
      update: jest.fn().mockImplementation(({ data }) => ({ id: 'batch-1', ...data })),
    },
  };
  const subjects = {
    upsertSubjectFromImport: jest.fn(),
    recalculateStage1FromRows: jest.fn(),
  };
  const reports = { projectC1Rows: jest.fn() };
  return {
    service: new ImportProcessorService(prisma as any, subjects as any, reports as any),
    prisma,
    transaction,
    subjects,
    reports,
  };
}

describe('ImportProcessorService atomic CSV import', () => {
  it('rolls back earlier row work and records zero changes when a later row fails', async () => {
    const fixture = harness();
    fixture.subjects.upsertSubjectFromImport
      .mockResolvedValueOnce({ inserted: true })
      .mockRejectedValueOnce(new Error('invalid later row'));
    const csv = Buffer.from([
      'subjectNumber,site',
      'Z08-0001,Z08',
      'Z08-0002,Z08',
    ].join('\n'));

    const result = await fixture.service.processBuffer(
      'batch-1',
      csv,
      'subjects.csv',
      FileType.CSV,
      'user-1',
    );

    expect(result).toMatchObject({
      status: JobStatus.FAILED,
      totalRows: 2,
      insertedRows: 0,
      updatedRows: 0,
      failedRows: 2,
    });
    expect(fixture.transaction.importBatch.update).not.toHaveBeenCalled();
    expect(fixture.subjects.upsertSubjectFromImport).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ subjectNumber: 'Z08-0001' }),
      'user-1',
      'batch-1',
      fixture.transaction,
    );
    expect(fixture.prisma.importError.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ errorMessage: 'invalid later row' }),
      }),
    );
  });

  it('rolls back Stage 1 and source writes when Stage 2 projection fails', async () => {
    const fixture = harness();
    fixture.subjects.upsertSubjectFromImport.mockResolvedValue({ inserted: true });
    fixture.subjects.recalculateStage1FromRows.mockResolvedValue({});
    fixture.reports.projectC1Rows.mockRejectedValue(new Error('stage 2 unavailable'));
    fixture.transaction.rawEventObservation.findMany.mockResolvedValue([{
      sourceRowNumber: 2,
      rawEvent: {
        rawJson: {
          subjectNumber: 'Z08-0001',
          site: 'Z08',
          'Question Label': 'Report Type',
          Value: 'Synthetic report',
        },
        sourceRowHash: 'row-hash',
      },
    }]);
    const csv = Buffer.from([
      'subjectNumber,site,Question Label,Value',
      'Z08-0001,Z08,Report Type,Synthetic report',
    ].join('\n'));

    const result = await fixture.service.processBuffer(
      'batch-1',
      csv,
      'subjects.csv',
      FileType.CSV,
      'user-1',
    );

    expect(result).toMatchObject({
      status: JobStatus.FAILED,
      totalRows: 1,
      insertedRows: 0,
      updatedRows: 0,
      failedRows: 1,
    });
    expect(fixture.subjects.recalculateStage1FromRows).toHaveBeenCalledWith(
      'Z08-0001',
      expect.any(Array),
      expect.any(Date),
      fixture.transaction,
    );
    expect(fixture.reports.projectC1Rows).toHaveBeenCalledWith(
      'Z08-0001',
      expect.any(Array),
      undefined,
      expect.any(Date),
      fixture.transaction,
    );
    expect(fixture.transaction.importBatch.update).not.toHaveBeenCalled();
    expect(fixture.prisma.importError.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          errorMessage: 'Stage 2 projection failed: stage 2 unavailable',
        }),
      }),
    );
  });
});
