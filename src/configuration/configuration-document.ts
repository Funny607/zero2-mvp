import { createHash } from 'crypto';

export type ConfigurationDocumentFilter = {
  key: string;
  label: string;
  description: string | null;
  sourceKind: string;
  fieldKey: string;
  stageKey: string | null;
  operator: string;
  valueType: string;
  allowedValues: unknown[] | null;
  isEnabled: boolean;
  displayOrder: number;
};

export type ConfigurationDocument = {
  schemaVersion: string;
  profile: {
    key: string;
    name: string;
    description: string | null;
  };
  filters: ConfigurationDocumentFilter[];
};

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, item]) => [key, canonicalize(item)]),
    );
  }
  return value;
}

export function configurationChecksum(document: ConfigurationDocument): string {
  return createHash('sha256')
    .update(JSON.stringify(canonicalize(document)), 'utf8')
    .digest('hex');
}

export function buildConfigurationDocument(input: {
  schemaVersion: string;
  profileKey: string;
  profileName: string;
  profileDescription?: string | null;
  filters: Array<Record<string, any>>;
}): ConfigurationDocument {
  return {
    schemaVersion: input.schemaVersion,
    profile: {
      key: input.profileKey,
      name: input.profileName,
      description: input.profileDescription ?? null,
    },
    filters: [...input.filters]
      .sort(
        (left, right) =>
          Number(left.displayOrder ?? 0) - Number(right.displayOrder ?? 0) ||
          String(left.key).localeCompare(String(right.key)),
      )
      .map((filter) => ({
        key: String(filter.key),
        label: String(filter.label),
        description: filter.description ?? null,
        sourceKind: String(filter.sourceKind),
        fieldKey: String(filter.fieldKey),
        stageKey: filter.stageKey ?? null,
        operator: String(filter.operator),
        valueType: String(filter.valueType),
        allowedValues: Array.isArray(filter.allowedValuesJson)
          ? filter.allowedValuesJson
          : Array.isArray(filter.allowedValues)
            ? filter.allowedValues
            : null,
        isEnabled: filter.isEnabled ?? true,
        displayOrder: Number(filter.displayOrder ?? 0),
      })),
  };
}
