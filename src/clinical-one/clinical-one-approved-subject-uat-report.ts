import {
  CLINICAL_ONE_STAGE1_UAT_MAPPING,
  ClinicalOneUatCleanupState,
  ClinicalOneUatDashboardSummary,
  ClinicalOneUatRunEvidence,
} from './clinical-one-uat-report';

export type ClinicalOneApprovedSubjectUatCheckOutcome = 'PASS' | 'FAIL';

export interface ClinicalOneApprovedSubjectUatReportInput {
  generatedAt?: Date;
  maximumWindowMinutes: number;
  mappingVerified: boolean;
  runtimeReady: boolean;
  scheduleDisabledDuringRun: boolean;
  approvedSubjectSelected: boolean;
  cursorUnchanged: boolean;
  enqueueAuditRecorded: boolean;
  mappingAuditRecorded: boolean;
  scheduleAuditRecorded: boolean;
  run: ClinicalOneUatRunEvidence;
  dashboardBefore: ClinicalOneUatDashboardSummary;
  dashboardAfter: ClinicalOneUatDashboardSummary;
  cleanup: ClinicalOneUatCleanupState;
}

export interface ClinicalOneApprovedSubjectUatFailureInput {
  generatedAt?: Date;
  phase: string;
  code: string;
  cleanup: ClinicalOneUatCleanupState;
}

interface ClinicalOneApprovedSubjectUatCheck {
  check: string;
  outcome: ClinicalOneApprovedSubjectUatCheckOutcome;
}

export const CLINICAL_ONE_APPROVED_SUBJECT_UAT_CHECKS = Object.freeze([
  'PUBLISHED_V6_MAPPING_VERIFIED',
  'API_RUNTIME_READY',
  'AUTOMATIC_SCHEDULE_DISABLED',
  'EXACT_APPROVED_TEST_SUBJECT_SELECTED',
  'MANUAL_APPROVED_SUBJECT_REPROCESS_SUCCEEDED',
  'WINDOW_BOUNDED',
  'EXACTLY_ONE_SUBJECT_PROCESSED',
  'RUN_COUNTERS_CONSISTENT',
  'SINGLE_JOB_ATTEMPT_WITHOUT_RECORDED_ERRORS',
  'SUBJECT_SNAPSHOT_AND_STAGE1_PROJECTION_SUCCEEDED',
  'NORMAL_INCREMENTAL_CURSOR_UNCHANGED',
  'DASHBOARD_LAST_SYNC_UPDATED',
  'MANUAL_ENQUEUE_AUDITED',
  'CONTROL_CHANGES_AUDITED',
  'API_GATE_DISABLED_AFTER_UAT',
  'SCHEDULE_DISABLED_AFTER_UAT',
  'MAPPING_SELECTION_RESTORED',
  'CONTAINER_CREDENTIALS_AND_SELECTOR_REMOVED',
  'PROCESS_CREDENTIALS_AND_SELECTOR_RESTORED',
] as const);

function check(
  name: string,
  passed: boolean,
): ClinicalOneApprovedSubjectUatCheck {
  return { check: name, outcome: passed ? 'PASS' : 'FAIL' };
}

function safeDate(value: string | null): number | null {
  if (!value) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function safeCount(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0;
}

function safeDashboard(summary: ClinicalOneUatDashboardSummary) {
  return {
    totalSubjects: summary.totalSubjects,
    complete: summary.complete,
    pending: summary.pending,
    missing: summary.missing,
    overdue: summary.overdue,
    notApplicable: summary.notApplicable,
    lastSyncAt: summary.lastSyncAt,
  };
}

export function buildClinicalOneApprovedSubjectUatReport(
  input: ClinicalOneApprovedSubjectUatReportInput,
) {
  const run = input.run;
  const windowStart = safeDate(run.windowStart);
  const windowEnd = safeDate(run.windowEnd);
  const finishedAt = safeDate(run.finishedAt);
  const dashboardLastSync = safeDate(input.dashboardAfter.lastSyncAt);
  const windowDurationMs =
    windowStart === null || windowEnd === null ? null : windowEnd - windowStart;
  const countsValid = [
    run.discoveredSubjects,
    run.processedSubjects,
    run.failedSubjects,
    run.changedSnapshots,
    run.unchangedSnapshots,
  ].every(safeCount);
  const exactlyOneSubject =
    countsValid &&
    run.discoveredSubjects === 1 &&
    run.processedSubjects === 1 &&
    run.failedSubjects === 0 &&
    run.changedSnapshots + run.unchangedSnapshots === 1;
  const dashboardUpdated =
    finishedAt !== null &&
    dashboardLastSync !== null &&
    dashboardLastSync >= finishedAt;
  const checks: ClinicalOneApprovedSubjectUatCheck[] = [
    check('PUBLISHED_V6_MAPPING_VERIFIED', input.mappingVerified),
    check('API_RUNTIME_READY', input.runtimeReady),
    check('AUTOMATIC_SCHEDULE_DISABLED', input.scheduleDisabledDuringRun),
    check('EXACT_APPROVED_TEST_SUBJECT_SELECTED', input.approvedSubjectSelected),
    check(
      'MANUAL_APPROVED_SUBJECT_REPROCESS_SUCCEEDED',
      run.status === 'SUCCESS' &&
        run.source === 'API' &&
        run.execution === 'REPROCESS' &&
        run.trigger === 'MANUAL' &&
        run.mappingVersion === CLINICAL_ONE_STAGE1_UAT_MAPPING.mappingVersion,
    ),
    check(
      'WINDOW_BOUNDED',
      windowDurationMs !== null &&
        windowDurationMs > 0 &&
        windowDurationMs <= input.maximumWindowMinutes * 60_000,
    ),
    check('EXACTLY_ONE_SUBJECT_PROCESSED', exactlyOneSubject),
    check('RUN_COUNTERS_CONSISTENT', exactlyOneSubject),
    check(
      'SINGLE_JOB_ATTEMPT_WITHOUT_RECORDED_ERRORS',
      run.jobAttemptCount === 1 && run.errorRecordCount === 0,
    ),
    check(
      'SUBJECT_SNAPSHOT_AND_STAGE1_PROJECTION_SUCCEEDED',
      exactlyOneSubject,
    ),
    check('NORMAL_INCREMENTAL_CURSOR_UNCHANGED', input.cursorUnchanged),
    check('DASHBOARD_LAST_SYNC_UPDATED', dashboardUpdated),
    check('MANUAL_ENQUEUE_AUDITED', input.enqueueAuditRecorded),
    check(
      'CONTROL_CHANGES_AUDITED',
      input.mappingAuditRecorded && input.scheduleAuditRecorded,
    ),
    check('API_GATE_DISABLED_AFTER_UAT', input.cleanup.apiGateDisabled),
    check('SCHEDULE_DISABLED_AFTER_UAT', input.cleanup.scheduleDisabled),
    check('MAPPING_SELECTION_RESTORED', input.cleanup.mappingRestored),
    check(
      'CONTAINER_CREDENTIALS_AND_SELECTOR_REMOVED',
      input.cleanup.containerCredentialsRemoved,
    ),
    check(
      'PROCESS_CREDENTIALS_AND_SELECTOR_RESTORED',
      input.cleanup.processCredentialsRestored,
    ),
  ];
  const overall = checks.every((item) => item.outcome === 'PASS')
    ? ('PASS' as const)
    : ('FAILED' as const);
  return {
    reportVersion: 1,
    generatedAt: (input.generatedAt ?? new Date()).toISOString(),
    purpose: 'CONTROLLED_TEST_TENANT_APPROVED_SUBJECT_STAGE1_UAT',
    persistence: 'ZERO2_LOCAL_TEST_DATABASE',
    sensitiveDataIncluded: false,
    selection: {
      method: 'EXACT_APPROVED_TEST_SUBJECT_NUMBER',
      requestedSubjects: 1,
      identifiersIncluded: false,
    },
    mapping: CLINICAL_ONE_STAGE1_UAT_MAPPING,
    run: {
      reference: run.runReference,
      status: run.status,
      source: run.source,
      execution: run.execution,
      trigger: run.trigger,
      mappingVersion: run.mappingVersion,
      windowDurationSeconds:
        windowDurationMs === null ? null : Math.floor(windowDurationMs / 1_000),
      discoveredSubjects: run.discoveredSubjects,
      processedSubjects: run.processedSubjects,
      failedSubjects: run.failedSubjects,
      changedSnapshots: run.changedSnapshots,
      unchangedSnapshots: run.unchangedSnapshots,
      jobAttemptCount: run.jobAttemptCount,
      errorRecordCount: run.errorRecordCount,
    },
    dashboard: {
      before: safeDashboard(input.dashboardBefore),
      after: safeDashboard(input.dashboardAfter),
    },
    cursor: { normalIncrementalCursorUnchanged: input.cursorUnchanged },
    checks,
    cleanup: { ...input.cleanup },
    overall,
  };
}

export function buildFailedClinicalOneApprovedSubjectUatReport(
  input: ClinicalOneApprovedSubjectUatFailureInput,
) {
  return {
    reportVersion: 1,
    generatedAt: (input.generatedAt ?? new Date()).toISOString(),
    purpose: 'CONTROLLED_TEST_TENANT_APPROVED_SUBJECT_STAGE1_UAT',
    persistence: 'ZERO2_LOCAL_TEST_DATABASE',
    sensitiveDataIncluded: false,
    selection: {
      method: 'EXACT_APPROVED_TEST_SUBJECT_NUMBER',
      requestedSubjects: 1,
      identifiersIncluded: false,
    },
    mapping: CLINICAL_ONE_STAGE1_UAT_MAPPING,
    failure: { phase: input.phase, code: input.code },
    cleanup: { ...input.cleanup },
    overall: 'FAILED' as const,
  };
}
