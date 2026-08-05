export type ClinicalOneJsonShapeKind =
  | 'null'
  | 'boolean'
  | 'number'
  | 'string'
  | 'array'
  | 'object'
  | 'truncated';

export interface ClinicalOneJsonShape {
  kind: ClinicalOneJsonShapeKind;
  length?: number;
  fields?: Record<string, ClinicalOneJsonShape>;
  itemVariants?: ClinicalOneJsonShape[];
  redactedFieldCount?: number;
}

const SAFE_FIELD_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,79}$/;
const ORACLE_ID = /^[A-F0-9]{32}$/;
const MAX_DEPTH = 5;
const MAX_FIELDS = 120;
const MAX_ARRAY_SAMPLES = 25;
const MAX_ITEM_VARIANTS = 8;

function primitiveShape(value: unknown): ClinicalOneJsonShape | undefined {
  if (value === null) return { kind: 'null' };
  if (typeof value === 'boolean') return { kind: 'boolean' };
  if (typeof value === 'number') return { kind: 'number' };
  if (typeof value === 'string') return { kind: 'string' };
  return undefined;
}

function shapeKey(shape: ClinicalOneJsonShape): string {
  return JSON.stringify(shape);
}

/**
 * Produces a bounded schema-only representation of a JSON response. Primitive
 * values are never copied. Keys that could be identifiers are counted but not
 * retained, so the observer is safe to include in a contract-probe report.
 */
export function summarizeClinicalOneJsonShape(
  value: unknown,
  depth = 0,
): ClinicalOneJsonShape {
  const primitive = primitiveShape(value);
  if (primitive) return primitive;
  if (depth >= MAX_DEPTH) return { kind: 'truncated' };

  if (Array.isArray(value)) {
    const variants = new Map<string, ClinicalOneJsonShape>();
    for (const item of value.slice(0, MAX_ARRAY_SAMPLES)) {
      const shape = summarizeClinicalOneJsonShape(item, depth + 1);
      variants.set(shapeKey(shape), shape);
      if (variants.size >= MAX_ITEM_VARIANTS) break;
    }
    return {
      kind: 'array',
      length: value.length,
      itemVariants: [...variants.values()],
    };
  }

  if (value && typeof value === 'object') {
    const fields: Record<string, ClinicalOneJsonShape> = {};
    let redactedFieldCount = 0;
    const entries = Object.entries(value as Record<string, unknown>).sort(([left], [right]) =>
      left.localeCompare(right),
    );
    for (const [key, child] of entries.slice(0, MAX_FIELDS)) {
      if (!SAFE_FIELD_NAME.test(key) || ORACLE_ID.test(key)) {
        redactedFieldCount += 1;
        continue;
      }
      fields[key] = summarizeClinicalOneJsonShape(child, depth + 1);
    }
    redactedFieldCount += Math.max(0, entries.length - MAX_FIELDS);
    return {
      kind: 'object',
      fields,
      ...(redactedFieldCount > 0 ? { redactedFieldCount } : {}),
    };
  }

  return { kind: 'truncated' };
}
