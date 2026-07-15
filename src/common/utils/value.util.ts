import { BadRequestException } from '@nestjs/common';
import { ValueType } from '@prisma/client';

export function parseDateValue(value: unknown): Date {
  if (value === undefined || value === null || value === '') {
    throw new BadRequestException('Date value is required');
  }
  const date = value instanceof Date ? value : new Date(String(value));
  if (Number.isNaN(date.getTime())) {
    throw new BadRequestException(`Invalid date value: ${String(value)}`);
  }
  return date;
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
