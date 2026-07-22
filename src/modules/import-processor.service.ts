import { Injectable } from '@nestjs/common';
import { FileType, JobStatus } from '@prisma/client';
import { getImportConcurrency } from '../common/config/job.config';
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
  successfulRows: number;
  insertedRows: number;
  updatedRows: number;
  allLongForm: boolean;
};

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
    let rows: any[];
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
    rows: AsyncIterable<ImportRow>,
    fileName: string,
    userId: string,
    onProgress?: ImportProgressCallback,
  ) {
    let totalRows = 0;
    let completedRows = 0;
    let failedRows = 0;
    let fatalError: Error | null = null;
    let taskFailure: Error | null = null;
    const subjectStats = new Map<string, SubjectImportStats>();
    const chains = new Map<string, Promise<void>>();
    const activeTasks = new Set<Promise<void>>();
    const concurrency = getImportConcurrency();

    const processOne = async (row: ImportRow, index: number) => {
      const subjectNumber = extractSubjectIdentity(row).subjectNumber;
      let stats: SubjectImportStats | undefined;
      if (subjectNumber) {
        stats = subjectStats.get(subjectNumber) ?? {
          subjectNumber,
          firstRowNumber: Number(row.__sourceRowNumber) || index + 2,
          totalRows: 0,
          successfulRows: 0,
          insertedRows: 0,
          updatedRows: 0,
          allLongForm: true,
        };
        stats.totalRows += 1;
        stats.allLongForm =
          stats.allLongForm &&
          Object.prototype.hasOwnProperty.call(row, 'Question Label');
        subjectStats.set(subjectNumber, stats);
      }

      try {
        const result = await this.subjectsService.upsertSubjectFromImport(
          row,
          userId,
          batchId,
        );
        if (stats) {
          stats.successfulRows += 1;
          if (result.inserted) stats.insertedRows += 1;
          else stats.updatedRows += 1;
        }
      } catch (error: any) {
        failedRows += 1;
        await this.prisma.importError.create({
          data: {
            importBatchId: batchId,
            rowNumber: Number(row.__sourceRowNumber) || index + 2,
            errorMessage: error?.message ?? String(error),
            rawRow: makeJsonSafeRow(row),
          },
        });
      } finally {
        completedRows += 1;
        if (onProgress && (completedRows % 100 === 0 || completedRows === totalRows)) {
          await onProgress({ total: totalRows, processed: completedRows, failed: failedRows });
        }
      }

    };

    try {
      for await (const row of rows) {
        const index = totalRows;
        totalRows += 1;
        const subjectNumber = extractSubjectIdentity(row).subjectNumber;
        const key = subjectNumber || `__invalid_row_${index}`;
        const previous = chains.get(key) ?? Promise.resolve();
        const task = previous
          .then(() => processOne(row, index))
          .catch((error: unknown) => {
            if (!taskFailure) {
              taskFailure = error instanceof Error
                ? error
                : new Error(String(error));
            }
          });
        chains.set(key, task);
        activeTasks.add(task);
        void task.then(() => activeTasks.delete(task));
        // `IMPORT_CONCURRENCY` is the real upper bound, not merely a batching
        // hint. Queued rows for the same subject are included in this set so
        // the stream also applies backpressure instead of growing unchecked.
        if (activeTasks.size >= concurrency) {
          await Promise.race(activeTasks);
        }
        if (taskFailure) break;
      }
    } catch (error: any) {
      fatalError = error instanceof Error ? error : new Error(String(error));
    }

    await Promise.all(activeTasks);

    // An escaped row task error is an infrastructure/control-path failure
    // (for example an error-record write or lease heartbeat failed), not a
    // malformed source row. Let the worker's retry policy handle it instead
    // of incorrectly converting it into a terminal data-quality result.
    if (taskFailure) throw taskFailure;

    if (fatalError) {
      await this.prisma.importError.create({
        data: {
          importBatchId: batchId,
          rowNumber: Math.max(1, totalRows + 1),
          errorMessage: fatalError.message,
          rawRow: { fileName },
        },
      });
      return this.prisma.importBatch.update({
        where: { id: batchId },
        data: {
          status: JobStatus.FAILED,
          totalRows,
          insertedRows: 0,
          updatedRows: 0,
          failedRows: Math.max(1, failedRows + 1),
          finishedAt: new Date(),
        },
      });
    }

    if (totalRows === 0) {
      return this.failBeforeRows(
        batchId,
        fileName,
        'Import file contains no data rows',
      );
    }

    let insertedRows = 0;
    let updatedRows = 0;
    const longFormSubjects = [...subjectStats.values()].filter(
      (stats) => stats.allLongForm,
    );
    const simpleSubjects = [...subjectStats.values()].filter(
      (stats) => !stats.allLongForm,
    );
    for (const stats of simpleSubjects) {
      insertedRows += stats.insertedRows;
      updatedRows += stats.updatedRows;
    }

    let projectionIndex = 0;
    const projectionWorker = async () => {
      while (projectionIndex < longFormSubjects.length) {
        const stats = longFormSubjects[projectionIndex];
        projectionIndex += 1;
        if (stats.successfulRows !== stats.totalRows || stats.successfulRows === 0) {
          continue;
        }
        let projectionStage = 'Stage 1';
        try {
          const observations = await this.prisma.rawEventObservation.findMany({
            where: {
              importBatchId: batchId,
              rawEvent: { subjectNumber: stats.subjectNumber },
            },
            orderBy: { sourceRowNumber: 'asc' },
            select: {
              sourceRowNumber: true,
              rawEvent: {
                select: {
                  rawJson: true,
                  sourceRowHash: true,
                },
              },
            },
          });
          const subjectRows = observations.map((observation) => ({
            ...(observation.rawEvent.rawJson as Record<string, unknown>),
            __sourceRowNumber: observation.sourceRowNumber,
            __sourceRowHash: observation.rawEvent.sourceRowHash,
          }));
          await this.subjectsService.recalculateStage1FromRows(
            stats.subjectNumber,
            subjectRows,
          );
          projectionStage = 'Stage 2';
          await this.reportsService.projectC1Rows(
            stats.subjectNumber,
            subjectRows,
          );
          insertedRows += stats.insertedRows;
          updatedRows += stats.updatedRows;
        } catch (error: any) {
          failedRows += stats.successfulRows;
          await this.prisma.importError.create({
            data: {
              importBatchId: batchId,
              rowNumber: stats.firstRowNumber,
              errorMessage: `${projectionStage} projection failed: ${error?.message ?? String(error)}`,
              rawRow: { subjectNumber: stats.subjectNumber },
            },
          });
        }
        if (onProgress) {
          await onProgress({ total: totalRows, processed: completedRows, failed: failedRows });
        }
      }
    };
    await Promise.all(
      Array.from(
        { length: Math.min(4, Math.max(1, longFormSubjects.length)) },
        () => projectionWorker(),
      ),
    );

    const status = failedRows === 0
      ? JobStatus.SUCCESS
      : insertedRows + updatedRows > 0
        ? JobStatus.PARTIAL_SUCCESS
        : JobStatus.FAILED;
    return this.prisma.importBatch.update({
      where: { id: batchId },
      data: {
        status,
        totalRows,
        insertedRows,
        updatedRows,
        failedRows,
        finishedAt: new Date(),
      },
    });
  }

  private async failBeforeRows(batchId: string, fileName: string, message: string) {
    await this.prisma.importError.create({
      data: {
        importBatchId: batchId,
        rowNumber: 1,
        errorMessage: message,
        rawRow: { fileName },
      },
    });
    return this.prisma.importBatch.update({
      where: { id: batchId },
      data: {
        status: JobStatus.FAILED,
        totalRows: 0,
        insertedRows: 0,
        updatedRows: 0,
        failedRows: 1,
        finishedAt: new Date(),
      },
    });
  }

  private async *toAsyncRows(rows: ImportRow[]): AsyncGenerator<ImportRow> {
    for (const row of rows) yield row;
  }
}
