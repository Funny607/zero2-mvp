import { readFileSync } from 'node:fs';
import { join } from 'node:path';

describe('Clinical One all-subject cleanup boundary', () => {
  const cleanupSql = readFileSync(
    join(process.cwd(), 'scripts', 'clinical-one-all-subject-test-cleanup.sql'),
    'utf8',
  );
  const runner = readFileSync(
    join(process.cwd(), 'scripts', 'run-clinical-one-all-subject-full-test.ps1'),
    'utf8',
  );

  it('never deletes configuration profiles, versions, definitions, or saved views', () => {
    expect(cleanupSql).not.toContain('DELETE FROM "ConfigurationProfile"');
    expect(cleanupSql).not.toContain('DELETE FROM "ConfigurationVersion"');
    expect(cleanupSql).not.toContain('DELETE FROM "FilterDefinition"');
    expect(cleanupSql).not.toContain('DELETE FROM "SavedSubjectFilter"');
  });

  it('verifies the immutable nine-filter default contract and preserved totals', () => {
    expect(cleanupSql).toContain("WHERE key = 'subject-dashboard'");
    expect(cleanupSql).toContain("version.status = 'ACTIVE'");
    expect(runner).toContain(
      '[int64]$state.defaultActiveFilterDefinitions -ne 9',
    );
    expect(runner).toContain(
      'Final cleanup changed preserved filter data: $property.',
    );
  });
});
