import { createHash } from 'node:crypto';

export const CLINICAL_ONE_STAGE1_UAT_MAPPING = Object.freeze({
  mappingVersion: 'zero2-test-stage1-1.0.0.37-v6',
  fingerprint:
    '4b4f015e1ca032fc14b5595877161e54416ec0eaae785556d378a60fc0b2817b',
  status: 'PUBLISHED',
});

export type ClinicalOneUatOverall =
  | 'PASS'
  | 'INCOMPLETE_NO_SUBJECTS'
  | 'FAILED';

export type ClinicalOneUatCheckOutcome = 'PASS' | 'FAIL' | 'NOT_OBSERVED';

export interface ClinicalOneUatCleanupState {
  apiGateDisabled: boolean;
  scheduleDisabled: boolean;
  mappingRestored: boolean;
  containerCredentialsRemoved: boolean;
  processCredentialsRestored: boolean;
}

export interface ClinicalOneUatDashboardSummary {
  totalSubjects: number;
  complete: number;
  pending: number;
  missing: number;
  overdue: number;
  notApplicable: number;
  lastSyncAt: string | null;
}

export interface ClinicalOneUatRunEvidence {
  runReference: string;
  status: string;
  source: string;
  execution: string;
  trigger: string;
  mappingVersion: string;
  windowStart: string;
  windowEnd: string;
  finishedAt: string | null;
  discoveredSubjects: number;
  processedSubjects: number;
  failedSubjects: number;
  changedSnapshots: number;
  unchangedSnapshots: number;
  jobAttemptCount: number;
  errorRecordCount: number;
}

export interface ClinicalOneUatReportInput {
  generatedAt?: Date;
  maximumWindowMinutes: number;
  mappingVerified: boolean;
  runtimeReady: boolean;
  scheduleDisabledDuringRun: boolean;
  cursorCommitted: boolean;
  enqueueAuditRecorded: boolean;
  mappingAuditRecorded: boolean;
  scheduleAuditRecorded: boolean;
  run: ClinicalOneUatRunEvidence;
  dashboardBefore: ClinicalOneUatDashboardSummary;
  dashboardAfter: ClinicalOneUatDashboardSummary;
  cleanup: ClinicalOneUatCleanupState;
}

export interface ClinicalOneUatFailureInput {
  generatedAt?: Date;
  phase: string;
  code: string;
  cleanup: ClinicalOneUatCleanupState;
}

interface ClinicalOneUatCheck {
  check: string;
  outcome: ClinicalOneUatCheckOutcome;
}

function check(
  name: string,
  passed: boolean,
  notObserved = false,
): ClinicalOneUatCheck {
  return {
    check: name,
    outcome: notObserved ? 'NOT_OBSERVED' : passed ? 'PASS' : 'FAIL',
  };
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

export function clinicalOneUatRunReference(runId: string): string {
  return createHash('sha256').update(runId, 'utf8').digest('hex').slice(0, 24);
}

export function buildClinicalOneUatReport(input: ClinicalOneUatReportInput) {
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
  const countersConsistent =
    countsValid &&
    run.processedSubjects === run.discoveredSubjects &&
    run.failedSubjects === 0 &&
    run.changedSnapshots + run.unchangedSnapshots === run.processedSubjects;
  const subjectsObserved = run.discoveredSubjects > 0;
  const subjectPipelineVerified = subjectsObserved && countersConsistent;
  const dashboardUpdated =
    finishedAt !== null &&
    dashboardLastSync !== null &&
    dashboardLastSync >= finishedAt;
  const checks: ClinicalOneUatCheck[] = [
    check('PUBLISHED_V6_MAPPING_VERIFIED', input.mappingVerified),
    check('API_RUNTIME_READY', input.runtimeReady),
    check('AUTOMATIC_SCHEDULE_DISABLED', input.scheduleDisabledDuringRun),
    check(
      'MANUAL_INCREMENTAL_RUN_SUCCEEDED',
      run.status === 'SUCCESS' &&
        run.source === 'API' &&
        run.execution === 'INCREMENTAL' &&
        run.trigger === 'MANUAL' &&
        run.mappingVersion === CLINICAL_ONE_STAGE1_UAT_MAPPING.mappingVersion,
    ),
    check(
      'WINDOW_BOUNDED',
      windowDurationMs !== null &&
        windowDurationMs > 0 &&
        windowDurationMs <= input.maximumWindowMinutes * 60_000,
    ),
    check('RUN_COUNTERS_CONSISTENT', countersConsistent),
    check(
      'SINGLE_JOB_ATTEMPT_WITHOUT_RECORDED_ERRORS',
      run.jobAttemptCount === 1 && run.errorRecordCount === 0,
    ),
    check(
      'SUBJECT_PERSISTENCE_AND_STAGE1_PROJECTION_OBSERVED',
      subjectPipelineVerified,
      !subjectsObserved,
    ),
    check('CURSOR_COMMITTED', input.cursorCommitted),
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
      'CONTAINER_CREDENTIALS_REMOVED',
      input.cleanup.containerCredentialsRemoved,
    ),
    check(
      'PROCESS_CREDENTIALS_RESTORED',
      input.cleanup.processCredentialsRestored,
    ),
  ];
  const failed = checks.some((item) => item.outcome === 'FAIL');
  const overall: ClinicalOneUatOverall = failed
    ? 'FAILED'
    : subjectsObserved
      ? 'PASS'
      : 'INCOMPLETE_NO_SUBJECTS';

  return {
    reportVersion: 1,
    generatedAt: (input.generatedAt ?? new Date()).toISOString(),
    purpose: 'CONTROLLED_TEST_TENANT_STAGE1_UAT',
    persistence: 'ZERO2_LOCAL_TEST_DATABASE',
    sensitiveDataIncluded: false,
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
    checks,
    cleanup: { ...input.cleanup },
    overall,
  };
}

export function buildFailedClinicalOneUatReport(
  input: ClinicalOneUatFailureInput,
) {
  return {
    reportVersion: 1,
    generatedAt: (input.generatedAt ?? new Date()).toISOString(),
    purpose: 'CONTROLLED_TEST_TENANT_STAGE1_UAT',
    persistence: 'ZERO2_LOCAL_TEST_DATABASE',
    sensitiveDataIncluded: false,
    mapping: CLINICAL_ONE_STAGE1_UAT_MAPPING,
    failure: {
      phase: input.phase,
      code: input.code,
    },
    cleanup: { ...input.cleanup },
    overall: 'FAILED' as const,
  };
}
