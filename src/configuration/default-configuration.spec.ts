import { readFileSync } from 'fs';
import { join } from 'path';
import { validateConfigurationFilters } from './safe-subject-query';

describe('default subject-filter JSON', () => {
  it('contains only filters accepted by the activation whitelist', () => {
    const document = JSON.parse(
      readFileSync(
        join(process.cwd(), 'config', 'default-subject-filters.json'),
        'utf8',
      ),
    );
    expect(document.schemaVersion).toBe('1.0');
    expect(document.profile.key).toBe('subject-dashboard');
    expect(
      validateConfigurationFilters(
        document.filters.map((filter: any) => ({
          ...filter,
          allowedValuesJson: filter.allowedValues,
        })),
      ),
    ).toEqual([]);
  });
});
