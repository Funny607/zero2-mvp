import { describe, expect, it } from 'vitest';
import type { ConfigurationFilter } from '../api/types';
import { configuredFilterValues } from './SubjectsPage';

function filter(
  key: string,
  operator: ConfigurationFilter['operator'],
  valueType: ConfigurationFilter['valueType'] = 'TEXT',
): ConfigurationFilter {
  return {
    key,
    label: key,
    description: null,
    sourceKind: 'BUILTIN',
    fieldKey: key,
    stageKey: null,
    operator,
    valueType,
    isEnabled: true,
    displayOrder: 1,
  };
}

describe('configured subject filter request', () => {
  it('maps scalar, multi-value and explicit false values to logical filter keys', () => {
    const params = new URLSearchParams({
      filter_subject_number: 'Z08',
      filter_overall_status: 'OVERDUE,MISSING',
      filter_is_hidden: 'false',
    });

    expect(
      configuredFilterValues(
        [
          filter('subject_number', 'CONTAINS'),
          filter('overall_status', 'IN', 'STATUS'),
          filter('is_hidden', 'EQUALS', 'BOOLEAN'),
        ],
        params,
      ),
    ).toEqual([
      { key: 'subject_number', value: 'Z08' },
      { key: 'overall_status', value: ['OVERDUE', 'MISSING'] },
      { key: 'is_hidden', value: 'false' },
    ]);
  });

  it('submits a BETWEEN filter only when both boundaries are present', () => {
    const definition = filter('registration_date_range', 'BETWEEN', 'DATE');
    const incomplete = new URLSearchParams({
      filter_registration_date_range_from: '2026-01-01',
    });
    expect(configuredFilterValues([definition], incomplete)).toEqual([]);

    incomplete.set('filter_registration_date_range_to', '2026-12-31');
    expect(configuredFilterValues([definition], incomplete)).toEqual([
      {
        key: 'registration_date_range',
        value: ['2026-01-01', '2026-12-31'],
      },
    ]);
  });
});
