import {
  buildClinicalOneUatAcceptance,
  clinicalOneUatDocumentFingerprint,
  parseAcceptedClinicalOneUatReport,
  parseClinicalOneUatAcceptanceDocument,
} from './clinical-one-uat-acceptance';
import {
  buildClinicalOneUatReport,
  clinicalOneUatRunReference,
} from './clinical-one-uat-report';

function passReport() {
  return buildClinicalOneUatReport({
    generatedAt: new Date('2026-08-08T10:10:00.000Z'),
    maximumWindowMinutes: 10,
    mappingVerified: true,
    runtimeReady: true,
    scheduleDisabledDuringRun: true,
    cursorCommitted: true,
    enqueueAuditRecorded: true,
    mappingAuditRecorded: true,
    scheduleAuditRecorded: true,
    run: {
      runReference: clinicalOneUatRunReference('private-run-id'),
      status: 'SUCCESS',
      source: 'API',
      execution: 'INCREMENTAL',
      trigger: 'MANUAL',
      mappingVersion: 'zero2-test-stage1-1.0.0.37-v4',
      windowStart: '2026-08-08T10:00:00.000Z',
      windowEnd: '2026-08-08T10:10:00.000Z',
      finishedAt: '2026-08-08T10:10:05.000Z',
      discoveredSubjects: 2,
      processedSubjects: 2,
      failedSubjects: 0,
      changedSnapshots: 1,
      unchangedSnapshots: 1,
      jobAttemptCount: 1,
      errorRecordCount: 0,
    },
    dashboardBefore: {
      totalSubjects: 1,
      complete: 0,
      pending: 1,
      missing: 0,
      overdue: 0,
      notApplicable: 0,
      lastSyncAt: null,
    },
    dashboardAfter: {
      totalSubjects: 2,
      complete: 1,
      pending: 1,
      missing: 0,
      overdue: 0,
      notApplicable: 0,
      lastSyncAt: '2026-08-08T10:10:05.000Z',
    },
    cleanup: {
      apiGateDisabled: true,
      scheduleDisabled: true,
      mappingRestored: true,
      containerCredentialsRemoved: true,
      processCredentialsRestored: true,
    },
  });
}

describe('Clinical One Stage 1 UAT acceptance', () => {
  it('strictly accepts a sanitized Batch 7I PASS report', () => {
    const source = passReport();
    expect(parseAcceptedClinicalOneUatReport(source)).toEqual({
      reportVersion: 1,
      generatedAt: '2026-08-08T10:10:00.000Z',
      runReference: expect.stringMatching(/^[a-f0-9]{24}$/),
      windowDurationSeconds: 600,
      reportFingerprint: clinicalOneUatDocumentFingerprint(source),
    });
  });

  it.each([
    ['overall', (report: any) => (report.overall = 'FAILED')],
    ['unknown field', (report: any) => (report.subjectNumber = 'PRIVATE')],
    [
      'mapping fingerprint',
      (report: any) => (report.mapping.fingerprint = '0'.repeat(64)),
    ],
    [
      'empty window',
      (report: any) => {
        report.run.discoveredSubjects = 0;
        report.run.processedSubjects = 0;
        report.run.changedSnapshots = 0;
        report.run.unchangedSnapshots = 0;
      },
    ],
    [
      'failed check',
      (report: any) => (report.checks[0].outcome = 'FAIL'),
    ],
    [
      'incomplete cleanup',
      (report: any) => (report.cleanup.apiGateDisabled = false),
    ],
    [
      'dashboard total mismatch',
      (report: any) => (report.dashboard.after.totalSubjects = 99),
    ],
  ])('rejects unsafe report evidence: %s', (_name, mutate) => {
    const report: any = JSON.parse(JSON.stringify(passReport()));
    mutate(report);
    expect(() => parseAcceptedClinicalOneUatReport(report)).toThrow(
      /UAT acceptance is invalid/,
    );
  });

  it('creates a privacy-minimized acceptance that authorizes only manual incremental TEST sync', () => {
    const document = buildClinicalOneUatAcceptance(passReport(), {
      acceptanceId: 'zero2-stage1-uat-20260808',
      acceptedBy: 'ZERO2_PROJECT_TEAM',
      acceptedAt: new Date('2026-08-08T10:20:00.000Z'),
    });

    expect(document).toMatchObject({
      decision: 'ACCEPTED',
      studyId: '6CB2D67E502542918EEE047B62361193',
      mode: 'test',
      authorizations: {
        manualIncrementalTestSync: true,
        manualFullTestSync: false,
        manualReprocessTestSync: false,
        automaticTestSync: false,
        productionSync: false,
      },
    });
    expect(parseClinicalOneUatAcceptanceDocument(document)).toEqual(document);
    expect(JSON.stringify(document)).not.toMatch(
      /subjectNumber|subjectId|clientSecret|accessToken/,
    );
  });

  it('rejects an acceptance timestamp before its evidence report', () => {
    expect(() =>
      buildClinicalOneUatAcceptance(passReport(), {
        acceptanceId: 'zero2-stage1-uat-20260808',
        acceptedBy: 'ZERO2_PROJECT_TEAM',
        acceptedAt: new Date('2026-08-08T10:00:00.000Z'),
      }),
    ).toThrow(/ACCEPTED_AT_BEFORE_REPORT/);
  });

  it('rejects tampered or expanded authorization documents', () => {
    const document: any = buildClinicalOneUatAcceptance(passReport(), {
      acceptanceId: 'zero2-stage1-uat-20260808',
      acceptedBy: 'ZERO2_PROJECT_TEAM',
      acceptedAt: new Date('2026-08-08T10:20:00.000Z'),
    });
    document.authorizations.automaticTestSync = true;
    expect(() => parseClinicalOneUatAcceptanceDocument(document)).toThrow(
      /ACCEPTANCE_AUTOMATIC/,
    );
  });
});
