import {
  buildClinicalOneUatReport,
  buildFailedClinicalOneUatReport,
  clinicalOneUatRunReference,
  ClinicalOneUatCleanupState,
  ClinicalOneUatDashboardSummary,
} from './clinical-one-uat-report';

const clean: ClinicalOneUatCleanupState = {
  apiGateDisabled: true,
  scheduleDisabled: true,
  mappingRestored: true,
  containerCredentialsRemoved: true,
  processCredentialsRestored: true,
};

const dashboard = (
  lastSyncAt: string | null,
): ClinicalOneUatDashboardSummary => ({
  totalSubjects: 12,
  complete: 3,
  pending: 2,
  missing: 4,
  overdue: 2,
  notApplicable: 1,
  lastSyncAt,
});

function input(discoveredSubjects = 1) {
  return {
    generatedAt: new Date('2026-08-08T10:00:00.000Z'),
    maximumWindowMinutes: 10,
    mappingVerified: true,
    runtimeReady: true,
    scheduleDisabledDuringRun: true,
    cursorCommitted: true,
    enqueueAuditRecorded: true,
    mappingAuditRecorded: true,
    scheduleAuditRecorded: true,
    run: {
      runReference: clinicalOneUatRunReference('run-id-not-a-subject-id'),
      status: 'SUCCESS',
      source: 'API',
      execution: 'INCREMENTAL',
      trigger: 'MANUAL',
      mappingVersion: 'zero2-test-stage1-1.0.0.37-v6',
      windowStart: '2026-08-08T09:50:00.000Z',
      windowEnd: '2026-08-08T10:00:00.000Z',
      finishedAt: '2026-08-08T10:00:05.000Z',
      discoveredSubjects,
      processedSubjects: discoveredSubjects,
      failedSubjects: 0,
      changedSnapshots: discoveredSubjects,
      unchangedSnapshots: 0,
      jobAttemptCount: 1,
      errorRecordCount: 0,
    },
    dashboardBefore: dashboard('2026-08-08T09:00:00.000Z'),
    dashboardAfter: dashboard('2026-08-08T10:00:05.000Z'),
    cleanup: clean,
  };
}

describe('Clinical One controlled UAT report', () => {
  it('reports PASS only when subject persistence and projection were observed', () => {
    const report = buildClinicalOneUatReport(input());
    expect(report.overall).toBe('PASS');
    expect(report.checks).not.toContainEqual(
      expect.objectContaining({ outcome: 'FAIL' }),
    );
    expect(report.sensitiveDataIncluded).toBe(false);
  });

  it('does not claim complete UAT when the bounded window has no subjects', () => {
    const report = buildClinicalOneUatReport(input(0));
    expect(report.overall).toBe('INCOMPLETE_NO_SUBJECTS');
    expect(report.checks).toContainEqual({
      check: 'SUBJECT_PERSISTENCE_AND_STAGE1_PROJECTION_OBSERVED',
      outcome: 'NOT_OBSERVED',
    });
  });

  it('fails inconsistent counters or unsafe cleanup', () => {
    const source = input();
    source.run.processedSubjects = 0;
    source.cleanup = { ...clean, apiGateDisabled: false };
    const report = buildClinicalOneUatReport(source);
    expect(report.overall).toBe('FAILED');
    expect(report.checks).toEqual(
      expect.arrayContaining([
        { check: 'RUN_COUNTERS_CONSISTENT', outcome: 'FAIL' },
        { check: 'API_GATE_DISABLED_AFTER_UAT', outcome: 'FAIL' },
      ]),
    );
  });

  it('fails when the durable job retried or retained an error record', () => {
    const source = input();
    source.run.jobAttemptCount = 2;
    source.run.errorRecordCount = 1;

    const report = buildClinicalOneUatReport(source);

    expect(report.overall).toBe('FAILED');
    expect(report.checks).toContainEqual({
      check: 'SINGLE_JOB_ATTEMPT_WITHOUT_RECORDED_ERRORS',
      outcome: 'FAIL',
    });
  });

  it('emits only a safe phase and code for an early failure', () => {
    const secret = 'DO-NOT-LEAK-UAT-SECRET';
    const report = buildFailedClinicalOneUatReport({
      generatedAt: new Date('2026-08-08T10:00:00.000Z'),
      phase: 'PREFLIGHT',
      code: 'CREDENTIAL_FILE_INVALID',
      cleanup: clean,
    });
    const serialized = JSON.stringify(report);
    expect(report.overall).toBe('FAILED');
    expect(serialized).not.toContain(secret);
    expect(serialized).not.toMatch(/subjectNumber|subjectId|clientSecret|accessToken/);
  });

  it('uses a one-way bounded run reference', () => {
    const reference = clinicalOneUatRunReference('run-123');
    expect(reference).toMatch(/^[a-f0-9]{24}$/);
    expect(reference).not.toContain('run-123');
  });
});
