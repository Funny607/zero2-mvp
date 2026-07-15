import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { FileType, JobStatus } from '@prisma/client';
import { parse } from 'csv-parse/sync';
import * as XLSX from 'xlsx';
import * as crypto from 'crypto';
import { PrismaService } from '../prisma.service';
import { SubjectsService } from './subjects.service';
import { RequestUser } from '../common/types/request-user.type';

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
        await this.prisma.importError.create({ data: { importBatchId: batch.id, rowNumber: 1, errorMessage: error?.message ?? String(error), rawRow: { fileName } } });
        await this.prisma.importBatch.update({ where: { id: batch.id }, data: { status: JobStatus.FAILED, failedRows: 1, finishedAt: new Date() } });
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

    let insertedRows = 0;
    let updatedRows = 0;
    let failedRows = 0;

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      try {
        const result = await this.subjectsService.upsertSubjectFromImport(row, userId, batchId);
        if (result.inserted) insertedRows += 1;
        else updatedRows += 1;
      } catch (error: any) {
        failedRows += 1;
        await this.prisma.importError.create({
          data: { importBatchId: batchId, rowNumber: i + 2, errorMessage: error?.message ?? String(error), rawRow: row },
        });
      }
    }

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
    if (lower.endsWith('.xlsx') || lower.endsWith('.xls')) return FileType.EXCEL;
    throw new BadRequestException('Only CSV and Excel files are supported');
  }

  private parseRows(buffer: Buffer, fileType: FileType): any[] {
    if (fileType === FileType.EXCEL) {
      const workbook = XLSX.read(buffer, { type: 'buffer' });
      const sheet = workbook.Sheets[workbook.SheetNames[0]];
      return XLSX.utils.sheet_to_json(sheet, { defval: '' }) as any[];
    }

    const text = buffer.toString('utf8').replace(/^\uFEFF/, '');
    const records = parse(text, { skip_empty_lines: true, relax_column_count: true });
    if (!records.length) return [];

    const headerIndex = this.findHeaderIndex(records);
    if (headerIndex < 0) throw new BadRequestException('Could not find CSV header row');
    const headers = records[headerIndex].map((h: any) => String(h).trim());
    const rows = records.slice(headerIndex + 1).map((rec: any[]) => {
      const row: any = {};
      for (let i = 0; i < headers.length; i++) row[headers[i]] = rec[i] ?? '';
      this.normalizeKeys(row);
      row.__sourceRowHash = crypto.createHash('sha1').update(JSON.stringify(row)).digest('hex');
      return row;
    });
    return rows.filter((r) => Object.values(r).some((v) => String(v ?? '').trim() !== ''));
  }

  private findHeaderIndex(records: any[][]): number {
    return records.findIndex((rec) => {
      const normalized = rec.map((v) => String(v).trim().toLowerCase());
      return normalized.includes('subjectnumber') || normalized.includes('subject number') || normalized.includes('study version');
    });
  }

  private normalizeKeys(row: any) {
    if (row.subjectNumber === undefined && row['Subject Number'] !== undefined) row.subjectNumber = row['Subject Number'];
    if (row.site === undefined && row.Site !== undefined) row.site = row.Site;
    if (row.registrationDate === undefined && row['Registration Date'] !== undefined) row.registrationDate = row['Registration Date'];
    if (row.registrationDate === undefined && row['Date & Time'] !== undefined && row['Visit/Event Title'] === 'Registration') row.registrationDate = row['Date & Time'];
  }
}
