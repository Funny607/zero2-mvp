import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { FileType, JobStatus } from '@prisma/client';
import { PrismaService } from '../prisma.service';
import { SubjectsService } from './subjects.service';
import { RequestUser } from '../common/types/request-user.type';
import { parseImportRows } from './import-file.parser';
import { extractSubjectIdentity, makeJsonSafeRow } from './c1-import-mapping';

type IndexedImportRow = {
  index: number;
  row: any;
};

@Injectable()
export class ImportService {
  constructor(private readonly prisma: PrismaService, private readonly subjectsService: SubjectsService) {}

  async start(file: Express.Multer.File, mode: string | undefined, user: RequestUser) {
    if (!file) throw new BadRequestException('File is required');
    const fileName = file.originalname || 'upload';
    const fileType = this.fileType(fileName);

    const batch = await this.prisma.importBatch.create({
      data: { fileName, fileType, status: JobStatus.RUNNING, importedById: user.id },
    });

    if (String(mode).toLowerCase() === 'sync') {
      return this.process(batch.id, file.buffer, fileName, fileType, user.id);
    }

    setImmediate(() => {
      this.process(batch.id, file.buffer, fileName, fileType, user.id).catch(async (error) => {
        const current = await this.prisma.importBatch.findUnique({
          where: { id: batch.id },
          select: { status: true },
        });
        if (current?.status === JobStatus.RUNNING) {
          await this.prisma.importError.create({ data: { importBatchId: batch.id, rowNumber: 1, errorMessage: error?.message ?? String(error), rawRow: { fileName } } });
          await this.prisma.importBatch.update({ where: { id: batch.id }, data: { status: JobStatus.FAILED, failedRows: 1, finishedAt: new Date() } });
        }
      });
    });

    return { ...batch, accepted: true, mode: 'ASYNC' };
  }

  async process(batchId: string, buffer: Buffer, fileName: string, fileType: FileType, userId: string) {
    let rows: any[];
    try {
      rows = this.parseRows(buffer, fileType);
    } catch (error: any) {
      await this.prisma.importError.create({
        data: { importBatchId: batchId, rowNumber: 1, errorMessage: `Failed to parse import file: ${error?.message ?? String(error)}`, rawRow: { fileName } },
      });
      await this.prisma.importBatch.update({
        where: { id: batchId },
        data: { status: JobStatus.FAILED, totalRows: 0, failedRows: 1, finishedAt: new Date() },
      });
      throw new BadRequestException(`Failed to parse import file: ${error?.message ?? String(error)}`);
    }

    if (rows.length === 0) {
      const message = 'Import file contains no data rows';
      await this.prisma.importError.create({
        data: {
          importBatchId: batchId,
          rowNumber: 1,
          errorMessage: message,
          rawRow: { fileName },
        },
      });
      await this.prisma.importBatch.update({
        where: { id: batchId },
        data: {
          status: JobStatus.FAILED,
          totalRows: 0,
          failedRows: 1,
          finishedAt: new Date(),
        },
      });
      throw new BadRequestException(message);
    }

    let insertedRows = 0;
    let updatedRows = 0;
    let failedRows = 0;

    const groups = this.groupRowsBySubject(rows);
    let nextGroupIndex = 0;
    const workerCount = Math.min(4, groups.length);

    const worker = async () => {
      while (nextGroupIndex < groups.length) {
        const groupIndex = nextGroupIndex;
        nextGroupIndex += 1;

        // Preserve source order within a subject so multiple C1 changes to the
        // same dashboard field cannot race each other. Different subjects can
        // be processed concurrently to reduce large-import wall time.
        const group = groups[groupIndex];
        const successfulRows: any[] = [];
        let groupInsertedRows = 0;
        let groupUpdatedRows = 0;
        for (const { index, row } of group) {
          try {
            const result = await this.subjectsService.upsertSubjectFromImport(
              row,
              userId,
              batchId,
            );
            successfulRows.push(row);
            if (result.inserted) groupInsertedRows += 1;
            else groupUpdatedRows += 1;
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
          }
        }

        const isCompleteLongFormSnapshot =
          successfulRows.length === group.length &&
          successfulRows.length > 0 &&
          successfulRows.every((row) =>
            Object.prototype.hasOwnProperty.call(row, 'Question Label'),
          );
        if (isCompleteLongFormSnapshot) {
          const first = group[0];
          const subjectNumber = extractSubjectIdentity(first.row).subjectNumber;
          try {
            await this.subjectsService.recalculateStage1FromRows(
              subjectNumber,
              successfulRows,
            );
          } catch (error: any) {
            // All raw rows remain available for diagnosis/retry, but this
            // subject is not counted as successfully processed until its
            // Stage 1 projection and status transaction also succeeds.
            failedRows += successfulRows.length;
            await this.prisma.importError.create({
              data: {
                importBatchId: batchId,
                rowNumber:
                  Number(first.row.__sourceRowNumber) || first.index + 2,
                errorMessage: `Stage 1 projection failed: ${
                  error?.message ?? String(error)
                }`,
                rawRow: makeJsonSafeRow(first.row),
              },
            });
            continue;
          }
        }

        insertedRows += groupInsertedRows;
        updatedRows += groupUpdatedRows;
      }
    };

    await Promise.all(Array.from({ length: workerCount }, () => worker()));

    const status = failedRows === 0 ? JobStatus.SUCCESS : insertedRows + updatedRows > 0 ? JobStatus.PARTIAL_SUCCESS : JobStatus.FAILED;
    return this.prisma.importBatch.update({
      where: { id: batchId },
      data: { status, totalRows: rows.length, insertedRows, updatedRows, failedRows, finishedAt: new Date() },
    });
  }

  async listBatches() {
    return this.prisma.importBatch.findMany({ orderBy: { startedAt: 'desc' }, take: 50 });
  }

  async getBatch(id: string) {
    const batch = await this.prisma.importBatch.findUnique({ where: { id } });
    if (!batch) throw new NotFoundException('Import batch not found');
    return batch;
  }

  async getErrors(id: string) {
    await this.getBatch(id);
    return this.prisma.importError.findMany({ where: { importBatchId: id }, orderBy: { rowNumber: 'asc' }, take: 500 });
  }

  private fileType(name: string): FileType {
    const lower = name.toLowerCase();
    if (lower.endsWith('.csv')) return FileType.CSV;
    throw new BadRequestException(
      'Only Clinical One CSV exports are supported in Sprint 1',
    );
  }

  private parseRows(buffer: Buffer, fileType: FileType): any[] {
    return parseImportRows(buffer, fileType);
  }

  private groupRowsBySubject(rows: any[]): IndexedImportRow[][] {
    const groups = new Map<string, IndexedImportRow[]>();
    rows.forEach((row, index) => {
      const subjectNumber = extractSubjectIdentity(row).subjectNumber;
      // Invalid rows get their own group and retain their precise error row.
      const key = subjectNumber || `__invalid_row_${index}`;
      const group = groups.get(key) ?? [];
      group.push({ index, row });
      groups.set(key, group);
    });
    return [...groups.values()];
  }
}
