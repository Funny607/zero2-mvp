import { BadRequestException } from '@nestjs/common';
import {
  FilterOperator,
  FilterSourceKind,
  Prisma,
  ValueType,
} from '@prisma/client';
import {
  compileConfiguredSubjectWhere,
  normalizeConfiguredFilterInputs,
  validateFilterDefinition,
} from './safe-subject-query';

function filter(overrides: Record<string, unknown> = {}) {
  return {
    key: 'site',
    sourceKind: FilterSourceKind.BUILTIN,
    fieldKey: 'site',
    stageKey: null,
    operator: FilterOperator.IN,
    valueType: ValueType.TEXT,
    allowedValuesJson: null,
    isEnabled: true,
    ...overrides,
  } as any;
}

describe('safe configured subject query', () => {
  it('compiles only configured built-in and projection filters', () => {
    const definitions = [
      filter(),
      filter({
        key: 'nsc',
        sourceKind: FilterSourceKind.PROJECTION,
        fieldKey: 'nsc',
        stageKey: 'stage1',
        operator: FilterOperator.CONTAINS,
      }),
    ];

    expect(
      compileConfiguredSubjectWhere(definitions, [
        { key: 'site', value: ['z08', 'Z09'] },
        { key: 'nsc', value: 'qa' },
      ]),
    ).toEqual({
      AND: [
        { isHidden: false },
        {
          site: {
            is: {
              code: {
                in: ['z08', 'Z09'],
                mode: Prisma.QueryMode.insensitive,
              },
            },
          },
        },
        {
          fieldProjections: {
            some: {
              stageKey: 'stage1',
              fieldKey: 'nsc',
              valueText: {
                contains: 'qa',
                mode: Prisma.QueryMode.insensitive,
              },
            },
          },
        },
      ],
    });
  });

  it('defaults to visible subjects unless an active filter explicitly selects hidden state', () => {
    const hidden = filter({
      key: 'is_hidden',
      fieldKey: 'is_hidden',
      operator: FilterOperator.EQUALS,
      valueType: ValueType.BOOLEAN,
      allowedValuesJson: [true, false],
    });
    expect(
      compileConfiguredSubjectWhere([hidden], [{ key: 'is_hidden', value: true }]),
    ).toEqual({ AND: [{ isHidden: { equals: true } }] });
    expect(compileConfiguredSubjectWhere([hidden], [])).toEqual({
      AND: [{ isHidden: false }],
    });
  });

  it('rejects unknown, disabled, duplicate, and out-of-policy inputs', () => {
    expect(() =>
      compileConfiguredSubjectWhere([filter()], [{ key: 'not_configured', value: 'x' }]),
    ).toThrow(BadRequestException);
    expect(() =>
      compileConfiguredSubjectWhere(
        [filter({ isEnabled: false })],
        [{ key: 'site', value: ['Z08'] }],
      ),
    ).toThrow('Unknown or disabled filter');
    expect(() =>
      compileConfiguredSubjectWhere([filter()], [
        { key: 'site', value: ['Z08'] },
        { key: 'site', value: ['Z09'] },
      ]),
    ).toThrow('Duplicate submitted filter');
    expect(() =>
      compileConfiguredSubjectWhere(
        [filter({ allowedValuesJson: ['Z08'] })],
        [{ key: 'site', value: ['OTHER'] }],
      ),
    ).toThrow('outside allowedValues');
  });

  it('reports unsafe fields, mismatched types, stages, and operators before activation', () => {
    expect(
      validateFilterDefinition(filter({ fieldKey: 'rawJson; DROP TABLE Subject' })),
    ).toContainEqual(expect.stringContaining('unsupported built-in field'));
    expect(
      validateFilterDefinition(filter({ fieldKey: 'constructor' })),
    ).toContainEqual(expect.stringContaining('unsupported built-in field'));
    expect(
      validateFilterDefinition(filter({ valueType: ValueType.DATE })),
    ).toContainEqual(expect.stringContaining('valueType must be TEXT'));
    expect(
      validateFilterDefinition(
        filter({
          sourceKind: FilterSourceKind.PROJECTION,
          fieldKey: 'nsc',
          stageKey: 'stage2',
        }),
      ),
    ).toContainEqual(expect.stringContaining('stageKey must be stage1'));
    expect(
      validateFilterDefinition(
        filter({ fieldKey: 'is_hidden', operator: FilterOperator.CONTAINS }),
      ),
    ).toContainEqual(expect.stringContaining('operator CONTAINS is not allowed'));
    expect(
      validateFilterDefinition(
        filter({
          fieldKey: 'overall_status',
          valueType: ValueType.STATUS,
          allowedValuesJson: ['NOT_A_STATUS'],
        }),
      ),
    ).toContainEqual(expect.stringContaining('unsupported enum value'));
  });

  it('normalizes saved values deterministically and rejects reversed ranges', () => {
    const definitions = [
      filter({ displayOrder: 20 }),
      filter({
        key: 'registration_date_range',
        fieldKey: 'registration_date',
        operator: FilterOperator.BETWEEN,
        valueType: ValueType.DATE,
        displayOrder: 10,
      }),
    ];

    expect(
      normalizeConfiguredFilterInputs(definitions, [
        { key: 'site', value: ['Z08', 'z08', 'Z09'] },
        {
          key: 'registration_date_range',
          value: ['2026-08-01', '2026-08-06'],
        },
      ]),
    ).toEqual([
      {
        key: 'registration_date_range',
        value: ['2026-08-01', '2026-08-06'],
      },
      { key: 'site', value: ['Z08', 'Z09'] },
    ]);

    expect(() =>
      normalizeConfiguredFilterInputs(definitions, [
        {
          key: 'registration_date_range',
          value: ['2026-08-06', '2026-08-01'],
        },
      ]),
    ).toThrow('range start must not be after range end');
  });

  it('treats a date-only upper bound as the inclusive full UTC day', () => {
    const dateRange = filter({
      key: 'registration_date_range',
      fieldKey: 'registration_date',
      operator: FilterOperator.BETWEEN,
      valueType: ValueType.DATE,
    });

    expect(
      compileConfiguredSubjectWhere([dateRange], [
        {
          key: 'registration_date_range',
          value: ['2026-08-01', '2026-08-06'],
        },
      ]),
    ).toEqual({
      AND: [
        { isHidden: false },
        {
          registrationDate: {
            gte: new Date('2026-08-01T00:00:00.000Z'),
            lt: new Date('2026-08-07T00:00:00.000Z'),
          },
        },
      ],
    });

    expect(
      compileConfiguredSubjectWhere([dateRange], [
        {
          key: 'registration_date_range',
          value: [
            '2026-08-01T12:00:00+10:00',
            '2026-08-06T12:00:00+10:00',
          ],
        },
      ]),
    ).toEqual({
      AND: [
        { isHidden: false },
        {
          registrationDate: {
            gte: new Date('2026-08-01T02:00:00.000Z'),
            lte: new Date('2026-08-06T02:00:00.000Z'),
          },
        },
      ],
    });
  });
});
