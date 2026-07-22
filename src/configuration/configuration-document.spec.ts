import {
  buildConfigurationDocument,
  configurationChecksum,
} from './configuration-document';

describe('configuration document', () => {
  it('exports filters deterministically by display order and key', () => {
    const document = buildConfigurationDocument({
      schemaVersion: '1.0',
      profileKey: 'subject-dashboard',
      profileName: 'Subject Dashboard',
      filters: [
        {
          key: 'z_filter',
          label: 'Z',
          sourceKind: 'BUILTIN',
          fieldKey: 'site',
          operator: 'IN',
          valueType: 'TEXT',
          displayOrder: 20,
        },
        {
          key: 'a_filter',
          label: 'A',
          sourceKind: 'BUILTIN',
          fieldKey: 'subject_number',
          operator: 'CONTAINS',
          valueType: 'TEXT',
          displayOrder: 10,
        },
      ],
    });

    expect(document.filters.map((filter) => filter.key)).toEqual([
      'a_filter',
      'z_filter',
    ]);
    expect(configurationChecksum(document)).toMatch(/^[a-f0-9]{64}$/);
    expect(
      configurationChecksum({
        filters: document.filters,
        profile: document.profile,
        schemaVersion: document.schemaVersion,
      }),
    ).toBe(configurationChecksum(document));
  });
});
