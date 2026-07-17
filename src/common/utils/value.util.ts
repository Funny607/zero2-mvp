import { BadRequestException } from '@nestjs/common';
import { ValueType } from '@prisma/client';

export function parseDateValue(value: unknown): Date {
  if (value === undefined || value === null || value === '') {
    throw new BadRequestException('Date value is required');
  }
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) {
      throw new BadRequestException(`Invalid date value: ${String(value)}`);
    }
    return new Date(value.getTime());
  }

  const text = String(value).trim();
  const dateOnly = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (dateOnly) {
    const year = Number(dateOnly[1]);
    const month = Number(dateOnly[2]);
    const day = Number(dateOnly[3]);
    const date = new Date(Date.UTC(year, month - 1, day));
    if (
      date.getUTCFullYear() !== year ||
      date.getUTCMonth() !== month - 1 ||
      date.getUTCDate() !== day
    ) {
      throw new BadRequestException(`Invalid date value: ${text}`);
    }
    return date;
  }

  // API values with a time must include a timezone so deployment timezone
  // cannot silently change the stored calendar date.
  const isoWithTimezone = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/;
  if (isoWithTimezone.test(text)) {
    const date = new Date(text);
    if (!Number.isNaN(date.getTime())) return date;
  }
  throw new BadRequestException(`Invalid date value: ${text}`);
}

/**
 * Parses dates originating from CSV imports and legacy normalized rows.
 * Spreadsheet software can expose dates as day serials; passing those serials to the JavaScript
 * Date constructor can either fail or create a date thousands of years ahead.
 */
export function parseImportDateValue(value: unknown): Date {
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value <= 0 || value >= 2_958_466) {
      throw new BadRequestException(`Invalid Excel date value: ${String(value)}`);
    }
    const excelEpochOffset = 25_569;
    const millisecondsPerDay = 86_400_000;
    const date = new Date(Math.round((value - excelEpochOffset) * millisecondsPerDay));
    if (Number.isNaN(date.getTime())) {
      throw new BadRequestException(`Invalid Excel date value: ${String(value)}`);
    }
    return date;
  }
  if (value instanceof Date) return parseDateValue(value);

  const text = String(value ?? '').trim();
  const c1Date = text.match(
    /^(\d{1,2})-([A-Za-z]{3})-(\d{4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/,
  );
  if (c1Date) {
    const months: Record<string, number> = {
      jan: 0,
      feb: 1,
      mar: 2,
      apr: 3,
      may: 4,
      jun: 5,
      jul: 6,
      aug: 7,
      sep: 8,
      oct: 9,
      nov: 10,
      dec: 11,
    };
    const day = Number(c1Date[1]);
    const month = months[c1Date[2].toLowerCase()];
    const year = Number(c1Date[3]);
    const hour = Number(c1Date[4] ?? 0);
    const minute = Number(c1Date[5] ?? 0);
    const second = Number(c1Date[6] ?? 0);
    if (month === undefined || hour > 23 || minute > 59 || second > 59) {
      throw new BadRequestException(`Invalid import date value: ${text}`);
    }
    const date = new Date(Date.UTC(year, month, day, hour, minute, second));
    if (
      date.getUTCFullYear() !== year ||
      date.getUTCMonth() !== month ||
      date.getUTCDate() !== day
    ) {
      throw new BadRequestException(`Invalid import date value: ${text}`);
    }
    return date;
  }

  const australianDate = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (australianDate) {
    const day = Number(australianDate[1]);
    const month = Number(australianDate[2]);
    const year = Number(australianDate[3]);
    return parseDateValue(
      `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
    );
  }

  return parseDateValue(text);
}

export function readTypedValue(row: any): unknown {
  if (!row) return null;
  if (row.valueJson !== undefined && row.valueJson !== null) return row.valueJson;
  if (row.valueDate !== undefined && row.valueDate !== null) return row.valueDate;
  if (row.valueNumber !== undefined && row.valueNumber !== null) return row.valueNumber;
  if (row.valueBoolean !== undefined && row.valueBoolean !== null) return row.valueBoolean;
  return row.valueText ?? null;
}

export function makeTypedValue(valueType: ValueType, value: unknown) {
  if (value === undefined || value === null || value === '') return {};
  switch (valueType) {
    case ValueType.DATE:
      return { valueDate: parseDateValue(value) };
    case ValueType.NUMBER: {
      const n = Number(value);
      if (!Number.isFinite(n)) throw new BadRequestException(`Invalid number value: ${String(value)}`);
      return { valueNumber: n };
    }
    case ValueType.BOOLEAN: {
      if (typeof value === 'boolean') return { valueBoolean: value };
      const normalized = String(value).trim().toLowerCase();
      if (['true', 'yes', 'y', '1'].includes(normalized)) return { valueBoolean: true };
      if (['false', 'no', 'n', '0'].includes(normalized)) return { valueBoolean: false };
      throw new BadRequestException(`Invalid boolean value: ${String(value)}`);
    }
    case ValueType.JSON:
      if (typeof value === 'string') {
        try { return { valueJson: JSON.parse(value) }; } catch { return { valueJson: value }; }
      }
      return { valueJson: value as any };
    default:
      return { valueText: String(value) };
  }
}
