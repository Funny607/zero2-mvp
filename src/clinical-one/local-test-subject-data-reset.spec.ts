import { readFileSync } from 'node:fs';
import { join } from 'node:path';

describe('guarded local TEST subject-data reset', () => {
  const sql = readFileSync(
    join(process.cwd(), 'scripts', 'clear-local-test-subject-data.sql'),
    'utf8',
  );
  const runner = readFileSync(
    join(process.cwd(), 'scripts', 'clear-local-test-subject-data.ps1'),
    'utf8',
  );

  it('deletes only subject-owned clinical projections and TEST sync state', () => {
    expect(sql).toContain('DELETE FROM "ClinicalOneSubjectSnapshot"');
    expect(sql).toContain('DELETE FROM "Subject"');
    expect(sql).toContain('DELETE FROM "ClinicalOneSyncCursor"');
    expect(sql).toContain("WHERE mode = 'test'");
    expect(sql).toContain('LOCAL_TEST_RESET_REFUSED_NON_TEST_CLINICAL_ONE_STATE');
    expect(sql).not.toMatch(/\bTRUNCATE\b/i);
    expect(sql).not.toMatch(/\bDROP\s+(?:DATABASE|SCHEMA|TABLE)\b/i);
  });

  it('never deletes users, sites, field definitions, filters, saved views, or import evidence', () => {
    for (const table of [
      'User',
      'Site',
      'MonitoringField',
      'ConfigurationProfile',
      'ConfigurationVersion',
      'FilterDefinition',
      'SavedSubjectFilter',
      'ImportBatch',
      'RawC1Event',
      '_prisma_migrations',
    ]) {
      expect(sql).not.toContain(`DELETE FROM "${table}"`);
    }
  });

  it('defaults to preview and requires backup, exact acknowledgement, and fail-closed restoration', () => {
    expect(runner).toContain('[switch]$Execute');
    expect(runner).toContain('Preview only; no backup was created and no row was changed.');
    expect(runner).toContain('CLEAR_ZERO2_LOCAL_TEST_SUBJECT_DATA');
    expect(runner).toContain('run ops:backup');
    expect(runner).toContain('BackupRoot must remain outside the repository');
    expect(runner).toContain('Clinical One TEST mode');
    expect(runner).toContain('loopback-only local stack');
    expect(runner).toContain('run dev:up -- --skip-build');
    expect(runner).toContain("process.env.C1_API_SYNC_ENABLED!=='false'");
  });
});
