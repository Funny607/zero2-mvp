import {
  buildClinicalOneApprovedSubjectUatReport,
  buildFailedClinicalOneApprovedSubjectUatReport,
  CLINICAL_ONE_APPROVED_SUBJECT_UAT_CHECKS,
  ClinicalOneApprovedSubjectUatReportInput,
} from './clinical-one-approved-subject-uat-report';

const input = (): ClinicalOneApprovedSubjectUatReportInput => ({
  generatedAt: new Date('2026-08-09T00:05:00.000Z'),
  maximumWindowMinutes: 10,
  mappingVerified: true,
  runtimeReady: true,
  scheduleDisabledDuringRun: true,
  approvedSubjectSelected: true,
  cursorUnchanged: true,
  enqueueAuditRecorded: true,
  mappingAuditRecorded: true,
  scheduleAuditRecorded: true,
  run: {
    runReference: 'a'.repeat(24),
    status: 'SUCCESS',
    source: 'API',
    execution: 'REPROCESS',
    trigger: 'MANUAL',
    mappingVersion: 'zero2-test-stage1-1.0.0.37-v6',
    windowStart: '2026-08-09T00:00:00.000Z',
    windowEnd: '2026-08-09T00:01:00.000Z',
    finishedAt: '2026-08-09T00:02:00.000Z',
    discoveredSubjects: 1,
    processedSubjects: 1,
    failedSubjects: 0,
    changedSnapshots: 1,
    unchangedSnapshots: 0,
    jobAttemptCount: 1,
    errorRecordCount: 0,
  },
  dashboardBefore: {
    totalSubjects: 1,
    complete: 0,
    pending: 0,
    missing: 0,
    overdue: 1,
    notApplicable: 0,
    lastSyncAt: '2026-08-08T00:00:00.000Z',
  },
  dashboardAfter: {
    totalSubjects: 1,
    complete: 0,
    pending: 0,
    missing: 0,
    overdue: 1,
    notApplicable: 0,
    lastSyncAt: '2026-08-09T00:02:00.000Z',
  },
  cleanup: {
    apiGateDisabled: true,
    scheduleDisabled: true,
    mappingRestored: true,
    containerCredentialsRemoved: true,
    processCredentialsRestored: true,
  },
});

describe('approved-subject Clinical One UAT report', () => {
  it('passes exactly one sanitized REPROCESS without changing the normal cursor', () => {
    const report = buildClinicalOneApprovedSubjectUatReport(input());
    expect(report.overall).toBe('PASS');
    expect(report.selection).toEqual({
      method: 'EXACT_APPROVED_TEST_SUBJECT_NUMBER',
      requestedSubjects: 1,
      identifiersIncluded: false,
    });
    expect(report.checks).toHaveLength(19);
    expect(report.checks.map((item) => item.check)).toEqual(
      CLINICAL_ONE_APPROVED_SUBJECT_UAT_CHECKS,
    );
    expect(report.checks.every((item) => item.outcome === 'PASS')).toBe(true);
    const serialized = JSON.stringify(report);
    expect(serialized).not.toMatch(/Z08-0001|11111111111111111111111111111111/);
  });

  it('fails closed if more than one subject is processed or the cursor changes', () => {
    const unsafe = input();
    unsafe.run.discoveredSubjects = 2;
    unsafe.run.processedSubjects = 2;
    unsafe.run.changedSnapshots = 2;
    unsafe.cursorUnchanged = false;
    const report = buildClinicalOneApprovedSubjectUatReport(unsafe);
    expect(report.overall).toBe('FAILED');
    expect(report.checks).toEqual(
      expect.arrayContaining([
        {
          check: 'EXACTLY_ONE_SUBJECT_PROCESSED',
          outcome: 'FAIL',
        },
        {
          check: 'NORMAL_INCREMENTAL_CURSOR_UNCHANGED',
          outcome: 'FAIL',
        },
      ]),
    );
  });

  it('emits only a safe phase and code on failure', () => {
    const report = buildFailedClinicalOneApprovedSubjectUatReport({
      generatedAt: new Date('2026-08-09T00:05:00.000Z'),
      phase: 'RUN',
      code: 'APPROVED_SUBJECT_NOT_FOUND',
      cleanup: input().cleanup,
    });
    expect(report).toMatchObject({
      sensitiveDataIncluded: false,
      failure: { phase: 'RUN', code: 'APPROVED_SUBJECT_NOT_FOUND' },
      overall: 'FAILED',
    });
  });
});
