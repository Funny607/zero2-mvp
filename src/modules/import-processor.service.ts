import { Injectable } from '@nestjs/common';
import { FileType, JobStatus, Prisma } from '@prisma/client';
import { getImportTransactionTimeoutMs } from '../common/config/job.config';
import { PrismaService } from '../prisma.service';
import {
  extractSubjectIdentity,
  makeJsonSafeRow,
} from './c1-import-mapping';
import { parseImportRows, streamImportRows } from './import-file.parser';
import { SubjectsService } from './subjects.service';
import { ReportsService } from '../reports/reports.service';

type ImportRow = Record<string, unknown> & {
  __sourceRowNumber?: number;
};

type SubjectImportStats = {
  subjectNumber: string;
  firstRowNumber: number;
  totalRows: number;
  insertedRows: number;
  updatedRows: number;
  allLongForm: boolean;
};

type ImportFailure = {
  rowNumber: number;
  errorMessage: string;
  rawRow: Prisma.InputJsonValue;
};

class AtomicImportRejected extends Error {
  constructor() {
    super('CSV import was rejected atomically');
    this.name = 'AtomicImportRejected';
  }
}

export type ImportProgress = {
  total: number;
  processed: number;
  failed: number;
};

export type ImportProgressCallback = (progress: ImportProgress) => Promise<void>;

@Injectable()
export class ImportProcessorService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly subjectsService: SubjectsService,
    private readonly reportsService: ReportsService,
  ) {}

  processBuffer(
    batchId: string,
    buffer: Buffer,
    fileName: string,
    fileType: FileType,
    userId: string,
    onProgress?: ImportProgressCallback,
  ) {
    let rows: ImportRow[];
    try {
      rows = parseImportRows(buffer, fileType);
    } catch (error: any) {
      return this.failBeforeRows(
        batchId,
        fileName,
        `Failed to parse import file: ${error?.message ?? String(error)}`,
      );
    }
    return this.processRows(
      batchId,
      this.toAsyncRows(rows),
      fileName,
      userId,
      onProgress,
    );
  }

  processFile(
    batchId: string,
    filePath: string,
    fileName: string,
    fileType: FileType,
    userId: string,
    onProgress?: ImportProgressCallback,
  ) {
    return this.processRows(
      batchId,
      streamImportRows(filePath, fileType),
      fileName,
      userId,
      onProgress,
    );
  }

  private async processRows(
    batchId: string,
    sourceRows: AsyncIterable<ImportRow>,
    fileName: string,
    userId: string,
    onProgress?: ImportProgressCallback,
  ) {
    const rows: ImportRow[] = [];
    try {
      for await (const row of sourceRows) rows.push(row);
    } catch (error: any) {
      return this.rejectImport(batchId, rows.length, [{
        rowNumber: Math.max(1, rows.length + 1),
        errorMessage: `Failed to parse import file: ${error?.message ?? String(error)}`,
        rawRow: { fileName },
      }]);
    }

    if (rows.length === 0) {
      return this.failBeforeRows(batchId, fileName, 'Import file contains no data rows');
    }

    const failures: ImportFailure[] = [];
    const subjectStats = new Map<string, SubjectImportStats>();

    try {
      return await this.prisma.$transaction(async (transaction) => {
        let insertedRows = 0;
        let updatedRows = 0;

        for (let index = 0; index < rows.length; index += 1) {
          const row = rows[index];
          const rowNumber = Number(row.__sourceRowNumber) || index + 2;
          const subjectNumber = extractSubjectIdentity(row).subjectNumber;
          let stats: SubjectImportStats | undefined;
          if (subjectNumber) {
            stats = subjectStats.get(subjectNumber) ?? {
              subjectNumber,
              firstRowNumber: rowNumber,
              totalRows: 0,
              insertedRows: 0,
              updatedRows: 0,
              allLongForm: true,
            };
            stats.totalRows += 1;
            stats.allLongForm = stats.allLongForm &&
              Object.prototype.hasOwnProperty.call(row, 'Question Label');
            subjectStats.set(subjectNumber, stats);
          }

          try {
            const result = await this.subjectsService.upsertSubjectFromImport(
              row,
              userId,
              batchId,
              transaction,
            );
            if (stats) {
              if (result.inserted) stats.insertedRows += 1;
              else stats.updatedRows += 1;
            }
          } catch (error: any) {
            failures.push({
              rowNumber,
              errorMessage: error?.message ?? String(error),
              rawRow: makeJsonSafeRow(row),
            });
          }

          const processed = index + 1;
          if (onProgress && (processed % 100 === 0 || processed === rows.length)) {
            await onProgress({
              total: rows.length,
              processed,
              failed: failures.length,
            });
          }
        }

        if (failures.length > 0) throw new AtomicImportRejected();

        for (const stats of subjectStats.values()) {
          if (!stats.allLongForm) {
            insertedRows += stats.insertedRows;
            updatedRows += stats.updatedRows;
            continue;
          }

          let projectionStage = 'Stage 1';
          try {
            const observations = await transaction.rawEventObservation.findMany({
              where: {
                importBatchId: batchId,
                rawEvent: { subjectNumber: stats.subjectNumber },
              },
              orderBy: { sourceRowNumber: 'asc' },
              select: {
                sourceRowNumber: true,
                rawEvent: {
                  select: { rawJson: true, sourceRowHash: true },
                },
              },
            });
            const subjectRows = observations.map((observation) => ({
              ...(observation.rawEvent.rawJson as Record<string, unknown>),
              __sourceRowNumber: observation.sourceRowNumber,
              __sourceRowHash: observation.rawEvent.sourceRowHash,
            }));
            const projectedAt = new Date();
            await this.subjectsService.recalculateStage1FromRows(
              stats.subjectNumber,
              subjectRows,
              projectedAt,
              transaction,
            );
            projectionStage = 'Stage 2';
            await this.reportsService.projectC1Rows(
              stats.subjectNumber,
              subjectRows,
              undefined,
              projectedAt,
              transaction,
            );
            insertedRows += stats.insertedRows;
            updatedRows += stats.updatedRows;
          } catch (error: any) {
            failures.push({
              rowNumber: stats.firstRowNumber,
              errorMessage: `${projectionStage} projection failed: ${error?.message ?? String(error)}`,
              rawRow: { subjectNumber: stats.subjectNumber },
            });
          }
        }

        if (failures.length > 0) throw new AtomicImportRejected();

        return transaction.importBatch.update({
          where: { id: batchId },
          data: {
            status: JobStatus.SUCCESS,
            totalRows: rows.length,
            insertedRows,
            updatedRows,
            failedRows: 0,
            finishedAt: new Date(),
          },
        });
      }, {
        maxWait: 30_000,
        timeout: getImportTransactionTimeoutMs(),
      });
    } catch (error) {
      if (!(error instanceof AtomicImportRejected)) throw error;
      return this.rejectImport(batchId, rows.length, failures);
    }
  }

  private async rejectImport(
    batchId: string,
    totalRows: number,
    failures: ImportFailure[],
  ) {
    for (const failure of failures) {
      await this.prisma.importError.create({
        data: { importBatchId: batchId, ...failure },
      });
    }
    return this.prisma.importBatch.update({
      where: { id: batchId },
      data: {
        status: JobStatus.FAILED,
        totalRows,
        insertedRows: 0,
        updatedRows: 0,
        // Atomic rejection means every source row was rejected, even when a
        // single row or projection supplied the diagnostic that caused it.
        failedRows: Math.max(1, totalRows),
        finishedAt: new Date(),
      },
    });
  }

  private async failBeforeRows(batchId: string, fileName: string, message: string) {
    return this.rejectImport(batchId, 0, [{
      rowNumber: 1,
      errorMessage: message,
      rawRow: { fileName },
    }]);
  }

  private async *toAsyncRows(rows: ImportRow[]): AsyncGenerator<ImportRow> {
    for (const row of rows) yield row;
  }
}
