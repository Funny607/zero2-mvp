import { BadRequestException } from '@nestjs/common';
import {
  FilterDefinition,
  FilterOperator,
  FilterSourceKind,
  OverallStatus,
  Prisma,
  TrafficLight,
  ValueType,
} from '@prisma/client';
import { parseBooleanValue } from '../modules/subject-query';
import { STAGE1_FIELD_DEFINITIONS } from '../modules/stage1-monitoring';
import { parseDateValue } from '../common/utils/value.util';

type FilterLike = Pick<
  FilterDefinition,
  | 'key'
  | 'sourceKind'
  | 'fieldKey'
  | 'stageKey'
  | 'operator'
  | 'valueType'
  | 'allowedValuesJson'
  | 'isEnabled'
>;

type BuiltinRule = {
  valueType: ValueType;
  operators: readonly FilterOperator[];
  prismaField: string;
  relation?: 'site';
  enumValues?: readonly string[];
};

const TEXT_OPERATORS = [
  FilterOperator.EQUALS,
  FilterOperator.CONTAINS,
  FilterOperator.IN,
] as const;
const ORDERED_OPERATORS = [
  FilterOperator.EQUALS,
  FilterOperator.GTE,
  FilterOperator.LTE,
  FilterOperator.BETWEEN,
] as const;

export const BUILTIN_FILTER_RULES: Record<string, BuiltinRule> = {
  subject_number: {
    valueType: ValueType.TEXT,
    operators: TEXT_OPERATORS,
    prismaField: 'subjectNumber',
  },
  c1_subject_id: {
    valueType: ValueType.TEXT,
    operators: TEXT_OPERATORS,
    prismaField: 'c1SubjectId',
  },
  screening_number: {
    valueType: ValueType.TEXT,
    operators: TEXT_OPERATORS,
    prismaField: 'screeningNumber',
  },
  site: {
    valueType: ValueType.TEXT,
    operators: TEXT_OPERATORS,
    prismaField: 'code',
    relation: 'site',
  },
  registration_date: {
    valueType: ValueType.DATE,
    operators: ORDERED_OPERATORS,
    prismaField: 'registrationDate',
  },
  overall_status: {
    valueType: ValueType.STATUS,
    operators: [FilterOperator.EQUALS, FilterOperator.IN],
    prismaField: 'overallStatus',
    enumValues: Object.values(OverallStatus),
  },
  traffic_light: {
    valueType: ValueType.STATUS,
    operators: [FilterOperator.EQUALS, FilterOperator.IN],
    prismaField: 'trafficLight',
    enumValues: Object.values(TrafficLight),
  },
  is_hidden: {
    valueType: ValueType.BOOLEAN,
    operators: [FilterOperator.EQUALS],
    prismaField: 'isHidden',
  },
  last_synced_at: {
    valueType: ValueType.DATE,
    operators: ORDERED_OPERATORS,
    prismaField: 'lastSyncedAt',
  },
};

function builtinRule(fieldKey: string): BuiltinRule | undefined {
  return Object.prototype.hasOwnProperty.call(BUILTIN_FILTER_RULES, fieldKey)
    ? BUILTIN_FILTER_RULES[fieldKey]
    : undefined;
}

const PROJECTION_FIELD_TYPES = new Map<string, ValueType>([
  ['registration_date', ValueType.DATE],
  ['nsc', ValueType.TEXT],
  ...STAGE1_FIELD_DEFINITIONS.map(
    (definition) => [definition.key, definition.valueType] as [string, ValueType],
  ),
  ['central_review_due_date', ValueType.DATE],
]);

function operatorsForType(valueType: ValueType): readonly FilterOperator[] {
  switch (valueType) {
    case ValueType.TEXT:
    case ValueType.STATUS:
      return TEXT_OPERATORS;
    case ValueType.DATE:
    case ValueType.NUMBER:
      return ORDERED_OPERATORS;
    case ValueType.BOOLEAN:
      return [FilterOperator.EQUALS];
    default:
      return [];
  }
}

export function validateFilterDefinition(filter: FilterLike): string[] {
  const errors: string[] = [];
  const prefix = `Filter ${filter.key}`;
  let expectedType: ValueType | undefined;
  let operators: readonly FilterOperator[] = [];
  let enumValues: readonly string[] | undefined;

  if (filter.sourceKind === FilterSourceKind.BUILTIN) {
    const rule = builtinRule(filter.fieldKey);
    if (!rule) errors.push(`${prefix}: unsupported built-in field ${filter.fieldKey}`);
    else {
      expectedType = rule.valueType;
      operators = rule.operators;
      enumValues = rule.enumValues;
    }
    if (filter.stageKey) {
      errors.push(`${prefix}: built-in fields must not declare stageKey`);
    }
  } else if (filter.sourceKind === FilterSourceKind.PROJECTION) {
    if (filter.stageKey !== 'stage1') {
      errors.push(`${prefix}: projection stageKey must be stage1`);
    }
    expectedType = PROJECTION_FIELD_TYPES.get(filter.fieldKey);
    if (!expectedType) {
      errors.push(`${prefix}: unsupported Stage 1 projection field ${filter.fieldKey}`);
    } else {
      operators = operatorsForType(expectedType);
    }
  } else {
    errors.push(`${prefix}: unsupported source kind`);
  }

  if (expectedType && filter.valueType !== expectedType) {
    errors.push(
      `${prefix}: valueType must be ${expectedType} for ${filter.fieldKey}`,
    );
  }
  if (operators.length && !operators.includes(filter.operator)) {
    errors.push(
      `${prefix}: operator ${filter.operator} is not allowed for ${filter.fieldKey}`,
    );
  }

  const allowedValues = filter.allowedValuesJson;
  if (allowedValues !== null && allowedValues !== undefined) {
    if (!Array.isArray(allowedValues)) {
      errors.push(`${prefix}: allowedValues must be an array or null`);
    } else if (
      allowedValues.some(
        (value) =>
          value === null ||
          !['string', 'number', 'boolean'].includes(typeof value),
      )
    ) {
      errors.push(`${prefix}: allowedValues may contain only scalar values`);
    } else {
      try {
        for (const value of allowedValues) {
          typedValue(expectedType ?? filter.valueType, value, filter.key);
        }
      } catch {
        errors.push(`${prefix}: allowedValues contains a value with the wrong type`);
      }
      if (
        enumValues &&
        allowedValues.some(
          (value) => !enumValues?.includes(String(value).trim().toUpperCase()),
        )
      ) {
        errors.push(`${prefix}: allowedValues contains an unsupported enum value`);
      }
    }
  }

  return errors;
}

export function validateConfigurationFilters(filters: FilterLike[]): string[] {
  if (filters.length > 50) return ['A configuration may contain at most 50 filters'];
  const errors = filters.flatMap(validateFilterDefinition);
  const keys = new Set<string>();
  for (const filter of filters) {
    if (keys.has(filter.key)) errors.push(`Duplicate filter key: ${filter.key}`);
    keys.add(filter.key);
  }
  return errors;
}

function scalarInput(value: unknown, filterKey: string): unknown {
  if (Array.isArray(value) || (value !== null && typeof value === 'object')) {
    throw new BadRequestException(`${filterKey} requires one scalar value`);
  }
  if (value === undefined || value === null || value === '') {
    throw new BadRequestException(`${filterKey} requires a value`);
  }
  return value;
}

function arrayInput(value: unknown, filterKey: string, exact?: number): unknown[] {
  if (!Array.isArray(value)) {
    throw new BadRequestException(`${filterKey} requires an array value`);
  }
  if (exact !== undefined && value.length !== exact) {
    throw new BadRequestException(`${filterKey} requires exactly ${exact} values`);
  }
  if (!value.length || value.length > 50) {
    throw new BadRequestException(`${filterKey} requires 1 to 50 values`);
  }
  return value;
}

function typedValue(valueType: ValueType, value: unknown, filterKey: string) {
  const scalar = scalarInput(value, filterKey);
  switch (valueType) {
    case ValueType.TEXT:
    case ValueType.STATUS: {
      const text = String(scalar).trim();
      if (!text || text.length > 200) {
        throw new BadRequestException(`${filterKey} must be 1 to 200 characters`);
      }
      return text;
    }
    case ValueType.DATE:
      return parseDateValue(scalar);
    case ValueType.NUMBER: {
      const number = Number(scalar);
      if (!Number.isFinite(number)) {
        throw new BadRequestException(`${filterKey} must be a finite number`);
      }
      return number;
    }
    case ValueType.BOOLEAN:
      return parseBooleanValue(scalar, filterKey) as boolean;
    default:
      throw new BadRequestException(`${filterKey} uses an unsupported value type`);
  }
}

function assertAllowedValues(filter: FilterLike, values: unknown[]) {
  if (!Array.isArray(filter.allowedValuesJson) || !filter.allowedValuesJson.length) {
    return;
  }
  const allowed = new Set(
    filter.allowedValuesJson.map((value) => String(value).trim().toLowerCase()),
  );
  for (const value of values) {
    if (!allowed.has(String(value).trim().toLowerCase())) {
      throw new BadRequestException(`${filter.key} contains a value outside allowedValues`);
    }
  }
}

function conditionFor(filter: FilterLike, rawValue: unknown, enumValues?: readonly string[]) {
  const rawValues = filter.operator === FilterOperator.IN
    ? arrayInput(rawValue, filter.key)
    : filter.operator === FilterOperator.BETWEEN
      ? arrayInput(rawValue, filter.key, 2)
      : [scalarInput(rawValue, filter.key)];
  assertAllowedValues(filter, rawValues);
  let values = rawValues.map((value) => typedValue(filter.valueType, value, filter.key));

  if (enumValues) {
    values = values.map((value) => String(value).toUpperCase());
    const allowed = new Set(enumValues);
    if (values.some((value) => !allowed.has(String(value)))) {
      throw new BadRequestException(
        `${filter.key} must use one of: ${enumValues.join(', ')}`,
      );
    }
  }

  switch (filter.operator) {
    case FilterOperator.EQUALS:
      return typeof values[0] === 'string' && !enumValues
        ? { equals: values[0], mode: Prisma.QueryMode.insensitive }
        : { equals: values[0] };
    case FilterOperator.CONTAINS:
      return { contains: values[0], mode: Prisma.QueryMode.insensitive };
    case FilterOperator.IN:
      return typeof values[0] === 'string' && !enumValues
        ? { in: values, mode: Prisma.QueryMode.insensitive }
        : { in: values };
    case FilterOperator.GTE:
      return { gte: values[0] };
    case FilterOperator.LTE:
      return { lte: values[0] };
    case FilterOperator.BETWEEN:
      return { gte: values[0], lte: values[1] };
    default:
      throw new BadRequestException(`${filter.key} uses an unsupported operator`);
  }
}

function compileOne(filter: FilterLike, value: unknown): Prisma.SubjectWhereInput {
  const validationErrors = validateFilterDefinition(filter);
  if (validationErrors.length) {
    throw new BadRequestException(validationErrors[0]);
  }

  if (filter.sourceKind === FilterSourceKind.BUILTIN) {
    const rule = builtinRule(filter.fieldKey);
    if (!rule) throw new BadRequestException(`${filter.key} uses an unsupported field`);
    const condition = conditionFor(filter, value, rule.enumValues);
    if (rule.relation === 'site') {
      return { site: { is: { [rule.prismaField]: condition } } };
    }
    return { [rule.prismaField]: condition } as Prisma.SubjectWhereInput;
  }

  const condition = conditionFor(filter, value);
  const typedColumn: Partial<Record<ValueType, string>> = {
    [ValueType.TEXT]: 'valueText',
    [ValueType.STATUS]: 'valueText',
    [ValueType.DATE]: 'valueDate',
    [ValueType.NUMBER]: 'valueNumber',
    [ValueType.BOOLEAN]: 'valueBoolean',
  };
  const column = typedColumn[filter.valueType];
  if (!column) throw new BadRequestException(`${filter.key} cannot be queried safely`);
  return {
    fieldProjections: {
      some: {
        stageKey: filter.stageKey as string,
        fieldKey: filter.fieldKey,
        [column]: condition,
      },
    },
  } as Prisma.SubjectWhereInput;
}

export function compileConfiguredSubjectWhere(
  definitions: FilterLike[],
  inputs: Array<{ key: string; value: unknown }>,
): Prisma.SubjectWhereInput {
  if (inputs.length > 20) {
    throw new BadRequestException('At most 20 filters may be submitted');
  }
  const definitionsByKey = new Map(
    definitions.filter((filter) => filter.isEnabled).map((filter) => [filter.key, filter]),
  );
  const seen = new Set<string>();
  const clauses: Prisma.SubjectWhereInput[] = [];
  let explicitlyFiltersHidden = false;

  for (const input of inputs) {
    if (seen.has(input.key)) {
      throw new BadRequestException(`Duplicate submitted filter: ${input.key}`);
    }
    seen.add(input.key);
    const definition = definitionsByKey.get(input.key);
    if (!definition) {
      throw new BadRequestException(`Unknown or disabled filter: ${input.key}`);
    }
    if (
      definition.sourceKind === FilterSourceKind.BUILTIN &&
      definition.fieldKey === 'is_hidden'
    ) {
      explicitlyFiltersHidden = true;
    }
    clauses.push(compileOne(definition, input.value));
  }

  if (!explicitlyFiltersHidden) clauses.unshift({ isHidden: false });
  return { AND: clauses };
}
