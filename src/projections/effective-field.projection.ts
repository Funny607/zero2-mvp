import { readTypedValue } from '../common/utils/value.util';

export type EffectiveFieldProjection = {
  key: string;
  label: string;
  sourceType: string;
  declaredSourceType?: string;
  origin: string;
  valueType: string;
  value: unknown;
  displayOrder: number;
  updatedAt: string | null;
  sourceUpdatedAt: string | null;
  reason?: string;
};

function isoOrNull(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function serializeValue(value: unknown): unknown {
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(serializeValue);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, item]) => [
        key,
        serializeValue(item),
      ]),
    );
  }
  return value ?? null;
}

/**
 * Resolves one effective value per field with the fixed precedence used by
 * the current Stage 1 contract: C1 projection < manual value < active
 * approved override. This pure function is shared by API mapping, persisted
 * projections, and scheduled status recalculation.
 */
export function buildEffectiveFieldProjection(
  subject: any,
): EffectiveFieldProjection[] {
  const fields = new Map<string, EffectiveFieldProjection>();

  for (const value of subject.monitoringValues ?? []) {
    fields.set(value.field.key, {
      key: value.field.key,
      label: value.field.label,
      sourceType: value.field.sourceType,
      origin: value.field.sourceType,
      valueType: value.field.valueType,
      value: serializeValue(readTypedValue(value)),
      displayOrder: value.field.displayOrder,
      updatedAt: isoOrNull(value.updatedAt),
      sourceUpdatedAt: isoOrNull(value.sourceUpdatedAt),
    });
  }

  for (const value of subject.manualValues ?? []) {
    fields.set(value.field.key, {
      key: value.field.key,
      label: value.field.label,
      sourceType: 'MANUAL',
      origin: 'MANUAL',
      valueType: value.field.valueType,
      value: serializeValue(readTypedValue(value)),
      displayOrder: value.field.displayOrder,
      updatedAt: isoOrNull(value.updatedAt),
      sourceUpdatedAt: null,
    });
  }

  for (const value of subject.fieldOverrides ?? []) {
    fields.set(value.field.key, {
      key: value.field.key,
      label: value.field.label,
      sourceType: 'OVERRIDE',
      declaredSourceType: value.field.sourceType,
      origin: 'OVERRIDE',
      valueType: value.field.valueType,
      value: serializeValue(readTypedValue(value)),
      displayOrder: value.field.displayOrder,
      updatedAt: isoOrNull(value.updatedAt),
      sourceUpdatedAt: null,
      reason: value.reason,
    });
  }

  if (!fields.has('central_review_due_date') && subject.registrationDate) {
    const registrationDate = new Date(subject.registrationDate);
    if (!Number.isNaN(registrationDate.getTime())) {
      const dueDate = new Date(
        registrationDate.getTime() + 14 * 24 * 60 * 60 * 1000,
      );
      fields.set('central_review_due_date', {
        key: 'central_review_due_date',
        label: 'Central Review Due Date',
        sourceType: 'DERIVED',
        origin: 'DERIVED',
        valueType: 'DATE',
        value: dueDate.toISOString(),
        displayOrder: 300,
        updatedAt: isoOrNull(subject.updatedAt),
        sourceUpdatedAt: null,
      });
    }
  }

  return [...fields.values()].sort(
    (left, right) =>
      (left.displayOrder ?? 0) - (right.displayOrder ?? 0) ||
      left.key.localeCompare(right.key),
  );
}
