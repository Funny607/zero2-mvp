import { BadRequestException } from '@nestjs/common';
import {
  FilterOperator,
  FilterSourceKind,
  Prisma,
  ValueType,
} from '@prisma/client';
import {
  compileConfiguredSubjectWhere,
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
});
