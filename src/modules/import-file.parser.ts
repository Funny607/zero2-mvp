import { BadRequestException } from '@nestjs/common';
import { FileType } from '@prisma/client';
import { createReadStream } from 'fs';
import { parse as parseStream } from 'csv-parse';
import { parse } from 'csv-parse/sync';
import { computeSourceRowHash } from './c1-import-mapping';

function normalizeRecord(record: any[]): any[] {
  return record.map((value, index) => {
    if (index !== 0 || typeof value !== 'string') return value;
    return value.replace(/^\uFEFF/, '');
  });
}

function findHeaderIndex(records: any[][]): number {
  return records.findIndex((record) => {
    const normalized = normalizeRecord(record).map((value) =>
      String(value ?? '').trim().toLowerCase(),
    );
    return normalized.includes('subjectnumber') || normalized.includes('subject number');
  });
}

function normalizeKeys(row: any) {
  if (row.subjectNumber === undefined && row['Subject Number'] !== undefined) {
    row.subjectNumber = row['Subject Number'];
  }
  if (row.c1SubjectId === undefined && row['Subject ID'] !== undefined) {
    row.c1SubjectId = row['Subject ID'];
  }
  if (row.screeningNumber === undefined && row['Screening Number'] !== undefined) {
    row.screeningNumber = row['Screening Number'];
  }
  if (row.site === undefined && row.Site !== undefined) row.site = row.Site;
  if (row.registrationDate === undefined && row['Registration Date'] !== undefined) {
    row.registrationDate = row['Registration Date'];
  }
}

function recordsToRows(records: any[][]): any[] {
  if (!records.length) return [];

  const headerIndex = findHeaderIndex(records);
  if (headerIndex < 0) {
    throw new BadRequestException('Could not find a Subject Number header row');
  }

  const headers = normalizeRecord(records[headerIndex]).map((header) =>
    String(header ?? '').trim(),
  );
  const rows: any[] = [];

  for (const [recordOffset, record] of records.slice(headerIndex + 1).entries()) {
    const row: any = {};
    for (let index = 0; index < headers.length; index += 1) {
      if (headers[index]) row[headers[index]] = record[index] ?? '';
    }

    if (!Object.values(row).some((value) => String(value ?? '').trim() !== '')) continue;

    normalizeKeys(row);
    row.__sourceRowNumber = headerIndex + recordOffset + 2;
    row.__sourceRowHash = computeSourceRowHash(row);
    rows.push(row);
  }

  return rows;
}

export function parseImportRows(buffer: Buffer, fileType: FileType): any[] {
  if (fileType !== FileType.CSV) {
    throw new BadRequestException(
      'Only Clinical One CSV exports are supported in Sprint 1',
    );
  }

  const text = buffer.toString('utf8').replace(/^\uFEFF/, '');
  const records = parse(text, {
    // Keep blank records so reported source row numbers still match the
    // original C1 export, whose report metadata contains several blank lines.
    skip_empty_lines: false,
    relax_column_count: true,
  }) as any[][];
  return recordsToRows(records);
}

/**
 * Streams logical CSV records from disk. Only one row plus the CSV parser's
 * bounded internal buffer is held here; subject grouping happens through the
 * persisted RawEventObservation records after ingestion.
 */
export async function* streamImportRows(
  filePath: string,
  fileType: FileType,
): AsyncGenerator<any> {
  if (fileType !== FileType.CSV) {
    throw new BadRequestException(
      'Only Clinical One CSV exports are supported',
    );
  }

  let headers: string[] | null = null;
  let recordNumber = 0;
  const parser = createReadStream(filePath).pipe(
    parseStream({
      skip_empty_lines: false,
      relax_column_count: true,
    }),
  );

  try {
    for await (const parsedRecord of parser) {
      recordNumber += 1;
      const record = normalizeRecord(parsedRecord as any[]);
      if (!headers) {
        const normalized = record.map((value) =>
          String(value ?? '').trim().toLowerCase(),
        );
        if (
          normalized.includes('subjectnumber') ||
          normalized.includes('subject number')
        ) {
          headers = record.map((header) => String(header ?? '').trim());
        }
        continue;
      }

      const row: any = {};
      for (let index = 0; index < headers.length; index += 1) {
        if (headers[index]) row[headers[index]] = record[index] ?? '';
      }
      if (!Object.values(row).some((value) => String(value ?? '').trim() !== '')) {
        continue;
      }
      normalizeKeys(row);
      row.__sourceRowNumber = recordNumber;
      row.__sourceRowHash = computeSourceRowHash(row);
      yield row;
    }
  } catch (error: any) {
    throw new BadRequestException(
      `Failed to parse import file: ${error?.message ?? String(error)}`,
    );
  }

  if (!headers) {
    throw new BadRequestException('Could not find a Subject Number header row');
  }
}
