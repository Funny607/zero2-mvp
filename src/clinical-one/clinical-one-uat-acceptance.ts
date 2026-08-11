import { createHash } from 'node:crypto';
import { ClinicalOneConfigError } from './clinical-one.errors';
import { CLINICAL_ONE_APPROVED_SUBJECT_UAT_CHECKS } from './clinical-one-approved-subject-uat-report';
import { CLINICAL_ONE_STAGE1_UAT_MAPPING } from './clinical-one-uat-report';

const ZERO2_STUDY_ID = '6CB2D67E502542918EEE047B62361193';
const ACCEPTANCE_ID_PATTERN = /^[a-z0-9][a-z0-9-]{2,99}$/;
const ACCEPTED_BY_PATTERN = /^[A-Z0-9][A-Z0-9_-]{2,99}$/;
const SHA256_PATTERN = /^[a-f0-9]{64}$/;
const RUN_REFERENCE_PATTERN = /^[a-f0-9]{24}$/;
const ISO_TIMESTAMP_PATTERN =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

export const CLINICAL_ONE_STAGE1_UAT_CHECKS = Object.freeze([
  'PUBLISHED_V6_MAPPING_VERIFIED',
  'API_RUNTIME_READY',
  'AUTOMATIC_SCHEDULE_DISABLED',
  'MANUAL_INCREMENTAL_RUN_SUCCEEDED',
  'WINDOW_BOUNDED',
  'RUN_COUNTERS_CONSISTENT',
  'SINGLE_JOB_ATTEMPT_WITHOUT_RECORDED_ERRORS',
  'SUBJECT_PERSISTENCE_AND_STAGE1_PROJECTION_OBSERVED',
  'CURSOR_COMMITTED',
  'DASHBOARD_LAST_SYNC_UPDATED',
  'MANUAL_ENQUEUE_AUDITED',
  'CONTROL_CHANGES_AUDITED',
  'API_GATE_DISABLED_AFTER_UAT',
  'SCHEDULE_DISABLED_AFTER_UAT',
  'MAPPING_SELECTION_RESTORED',
  'CONTAINER_CREDENTIALS_REMOVED',
  'PROCESS_CREDENTIALS_RESTORED',
] as const);

type JsonRecord = Record<string, unknown>;

export interface AcceptedClinicalOneUatReport {
  reportVersion: 1;
  evidenceType: 'NORMAL_INCREMENTAL' | 'APPROVED_SUBJECT_REPROCESS';
  generatedAt: string;
  runReference: string;
  windowDurationSeconds: number;
  reportFingerprint: string;
}

export interface ClinicalOneUatAcceptanceDocument {
  schemaVersion: 1;
  acceptanceId: string;
  recordType: 'CONTROLLED_TEST_TENANT_STAGE1_UAT_ACCEPTANCE';
  decision: 'ACCEPTED';
  acceptedAt: string;
  acceptedBy: string;
  studyId: string;
  mode: 'test';
  mapping: {
    mappingVersion: string;
    fingerprint: string;
    status: 'PUBLISHED';
  };
  evidence: {
    evidenceType: 'NORMAL_INCREMENTAL' | 'APPROVED_SUBJECT_REPROCESS';
    reportVersion: 1;
    reportGeneratedAt: string;
    reportFingerprint: string;
    runReference: string;
    windowDurationSeconds: number;
    subjectsObserved: true;
  };
  verification: {
    allChecksPassed: true;
    cleanupVerified: true;
  };
  authorizations: {
    manualIncrementalTestSync: true;
    manualFullTestSync: true;
    manualReprocessTestSync: true;
    automaticTestSync: true;
    productionSync: false;
  };
}

export class ClinicalOneUatAcceptanceError extends ClinicalOneConfigError {
  constructor(readonly code: string) {
    super(`Clinical One UAT acceptance is invalid (${code})`);
    this.name = 'ClinicalOneUatAcceptanceError';
  }
}

function invalid(code: string): never {
  throw new ClinicalOneUatAcceptanceError(code);
}

function record(value: unknown, code: string): JsonRecord {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return invalid(code);
  }
  return value as JsonRecord;
}

function exactKeys(
  source: JsonRecord,
  required: readonly string[],
  code: string,
): void {
  const allowed = new Set(required);
  if (
    required.some(
      (key) => !Object.prototype.hasOwnProperty.call(source, key),
    ) ||
    Object.keys(source).some((key) => !allowed.has(key))
  ) {
    invalid(code);
  }
}

function literal<T extends string | number | boolean>(
  value: unknown,
  expected: T,
  code: string,
): T {
  if (value !== expected) invalid(code);
  return expected;
}

function stringValue(
  source: JsonRecord,
  key: string,
  code: string,
  maximum = 200,
): string {
  const value = source[key];
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    Buffer.byteLength(value, 'utf8') > maximum
  ) {
    return invalid(code);
  }
  return value;
}

function count(source: JsonRecord, key: string, code: string): number {
  const value = source[key];
  if (!Number.isSafeInteger(value) || (value as number) < 0) invalid(code);
  return value as number;
}

function positiveCount(source: JsonRecord, key: string, code: string): number {
  const value = count(source, key, code);
  if (value === 0) invalid(code);
  return value;
}

function isoTimestamp(value: unknown, code: string): string {
  const timestamp = typeof value === 'string' ? Date.parse(value) : Number.NaN;
  if (
    typeof value !== 'string' ||
    !ISO_TIMESTAMP_PATTERN.test(value) ||
    !Number.isFinite(timestamp) ||
    new Date(timestamp).toISOString() !== value
  ) {
    return invalid(code);
  }
  return value;
}

function nullableIsoTimestamp(value: unknown, code: string): string | null {
  if (value === null) return null;
  return isoTimestamp(value, code);
}

function parseDashboard(value: unknown, code: string, requireLastSync: boolean) {
  const source = record(value, `${code}_OBJECT`);
  exactKeys(
    source,
    [
      'totalSubjects',
      'complete',
      'pending',
      'missing',
      'overdue',
      'notApplicable',
      'lastSyncAt',
    ],
    `${code}_KEYS`,
  );
  const totalSubjects = count(source, 'totalSubjects', `${code}_TOTAL`);
  const statuses = [
    count(source, 'complete', `${code}_COMPLETE`),
    count(source, 'pending', `${code}_PENDING`),
    count(source, 'missing', `${code}_MISSING`),
    count(source, 'overdue', `${code}_OVERDUE`),
    count(source, 'notApplicable', `${code}_NOT_APPLICABLE`),
  ];
  if (statuses.reduce((sum, value) => sum + value, 0) !== totalSubjects) {
    invalid(`${code}_TOTAL_MISMATCH`);
  }
  const lastSyncAt = nullableIsoTimestamp(
    source.lastSyncAt,
    `${code}_LAST_SYNC`,
  );
  if (requireLastSync && lastSyncAt === null) invalid(`${code}_LAST_SYNC`);
  return { totalSubjects, lastSyncAt };
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) {
    return `[${value.map((entry) => canonicalJson(entry)).join(',')}]`;
  }
  const source = value as JsonRecord;
  return `{${Object.keys(source)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonicalJson(source[key])}`)
    .join(',')}}`;
}

export function clinicalOneUatDocumentFingerprint(value: unknown): string {
  return createHash('sha256').update(canonicalJson(value), 'utf8').digest('hex');
}

export function parseAcceptedClinicalOneUatReport(
  value: unknown,
): AcceptedClinicalOneUatReport {
  const source = record(value, 'REPORT_OBJECT');
  if (source.purpose === 'CONTROLLED_TEST_TENANT_APPROVED_SUBJECT_STAGE1_UAT') {
    return parseAcceptedApprovedSubjectUatReport(source, value);
  }
  exactKeys(
    source,
    [
      'reportVersion',
      'generatedAt',
      'purpose',
      'persistence',
      'sensitiveDataIncluded',
      'mapping',
      'run',
      'dashboard',
      'checks',
      'cleanup',
      'overall',
    ],
    'REPORT_KEYS',
  );
  literal(source.reportVersion, 1, 'REPORT_VERSION');
  const generatedAt = isoTimestamp(source.generatedAt, 'REPORT_GENERATED_AT');
  literal(
    source.purpose,
    'CONTROLLED_TEST_TENANT_STAGE1_UAT',
    'REPORT_PURPOSE',
  );
  literal(
    source.persistence,
    'ZERO2_LOCAL_TEST_DATABASE',
    'REPORT_PERSISTENCE',
  );
  literal(source.sensitiveDataIncluded, false, 'REPORT_PRIVACY');
  literal(source.overall, 'PASS', 'REPORT_OVERALL');

  const mapping = record(source.mapping, 'REPORT_MAPPING_OBJECT');
  exactKeys(
    mapping,
    ['mappingVersion', 'fingerprint', 'status'],
    'REPORT_MAPPING_KEYS',
  );
  literal(
    mapping.mappingVersion,
    CLINICAL_ONE_STAGE1_UAT_MAPPING.mappingVersion,
    'REPORT_MAPPING_VERSION',
  );
  literal(
    mapping.fingerprint,
    CLINICAL_ONE_STAGE1_UAT_MAPPING.fingerprint,
    'REPORT_MAPPING_FINGERPRINT',
  );
  literal(mapping.status, 'PUBLISHED', 'REPORT_MAPPING_STATUS');

  const run = record(source.run, 'REPORT_RUN_OBJECT');
  exactKeys(
    run,
    [
      'reference',
      'status',
      'source',
      'execution',
      'trigger',
      'mappingVersion',
      'windowDurationSeconds',
      'discoveredSubjects',
      'processedSubjects',
      'failedSubjects',
      'changedSnapshots',
      'unchangedSnapshots',
      'jobAttemptCount',
      'errorRecordCount',
    ],
    'REPORT_RUN_KEYS',
  );
  const runReference = stringValue(run, 'reference', 'REPORT_RUN_REFERENCE', 24);
  if (!RUN_REFERENCE_PATTERN.test(runReference)) invalid('REPORT_RUN_REFERENCE');
  literal(run.status, 'SUCCESS', 'REPORT_RUN_STATUS');
  literal(run.source, 'API', 'REPORT_RUN_SOURCE');
  literal(run.execution, 'INCREMENTAL', 'REPORT_RUN_EXECUTION');
  literal(run.trigger, 'MANUAL', 'REPORT_RUN_TRIGGER');
  literal(
    run.mappingVersion,
    CLINICAL_ONE_STAGE1_UAT_MAPPING.mappingVersion,
    'REPORT_RUN_MAPPING',
  );
  const windowDurationSeconds = positiveCount(
    run,
    'windowDurationSeconds',
    'REPORT_RUN_WINDOW',
  );
  if (windowDurationSeconds > 3_600) invalid('REPORT_RUN_WINDOW');
  const discovered = positiveCount(
    run,
    'discoveredSubjects',
    'REPORT_RUN_DISCOVERED',
  );
  const processed = count(run, 'processedSubjects', 'REPORT_RUN_PROCESSED');
  const failed = count(run, 'failedSubjects', 'REPORT_RUN_FAILED');
  const changed = count(run, 'changedSnapshots', 'REPORT_RUN_CHANGED');
  const unchanged = count(run, 'unchangedSnapshots', 'REPORT_RUN_UNCHANGED');
  if (
    processed !== discovered ||
    failed !== 0 ||
    changed + unchanged !== processed
  ) {
    invalid('REPORT_RUN_COUNTERS');
  }
  if (
    count(run, 'jobAttemptCount', 'REPORT_RUN_ATTEMPTS') !== 1 ||
    count(run, 'errorRecordCount', 'REPORT_RUN_ERRORS') !== 0
  ) {
    invalid('REPORT_RUN_JOB_RESULT');
  }

  const dashboard = record(source.dashboard, 'REPORT_DASHBOARD_OBJECT');
  exactKeys(dashboard, ['before', 'after'], 'REPORT_DASHBOARD_KEYS');
  parseDashboard(dashboard.before, 'REPORT_DASHBOARD_BEFORE', false);
  parseDashboard(dashboard.after, 'REPORT_DASHBOARD_AFTER', true);

  if (!Array.isArray(source.checks)) invalid('REPORT_CHECKS_ARRAY');
  const checks = source.checks as unknown[];
  if (checks.length !== CLINICAL_ONE_STAGE1_UAT_CHECKS.length) {
    invalid('REPORT_CHECKS_COUNT');
  }
  checks.forEach((value, index) => {
    const item = record(value, 'REPORT_CHECK_OBJECT');
    exactKeys(item, ['check', 'outcome'], 'REPORT_CHECK_KEYS');
    literal(
      item.check,
      CLINICAL_ONE_STAGE1_UAT_CHECKS[index],
      'REPORT_CHECK_NAME',
    );
    literal(item.outcome, 'PASS', 'REPORT_CHECK_OUTCOME');
  });

  const cleanup = record(source.cleanup, 'REPORT_CLEANUP_OBJECT');
  exactKeys(
    cleanup,
    [
      'apiGateDisabled',
      'scheduleDisabled',
      'mappingRestored',
      'containerCredentialsRemoved',
      'processCredentialsRestored',
    ],
    'REPORT_CLEANUP_KEYS',
  );
  for (const key of Object.keys(cleanup)) {
    literal(cleanup[key], true, 'REPORT_CLEANUP_INCOMPLETE');
  }

  return {
    reportVersion: 1,
    evidenceType: 'NORMAL_INCREMENTAL',
    generatedAt,
    runReference,
    windowDurationSeconds,
    reportFingerprint: clinicalOneUatDocumentFingerprint(value),
  };
}

function parseAcceptedApprovedSubjectUatReport(
  source: JsonRecord,
  originalValue: unknown,
): AcceptedClinicalOneUatReport {
  exactKeys(
    source,
    [
      'reportVersion',
      'generatedAt',
      'purpose',
      'persistence',
      'sensitiveDataIncluded',
      'selection',
      'mapping',
      'run',
      'dashboard',
      'cursor',
      'checks',
      'cleanup',
      'overall',
    ],
    'REPORT_KEYS',
  );
  literal(source.reportVersion, 1, 'REPORT_VERSION');
  const generatedAt = isoTimestamp(source.generatedAt, 'REPORT_GENERATED_AT');
  literal(
    source.purpose,
    'CONTROLLED_TEST_TENANT_APPROVED_SUBJECT_STAGE1_UAT',
    'REPORT_PURPOSE',
  );
  literal(
    source.persistence,
    'ZERO2_LOCAL_TEST_DATABASE',
    'REPORT_PERSISTENCE',
  );
  literal(source.sensitiveDataIncluded, false, 'REPORT_PRIVACY');
  literal(source.overall, 'PASS', 'REPORT_OVERALL');

  const selection = record(source.selection, 'REPORT_SELECTION_OBJECT');
  exactKeys(
    selection,
    ['method', 'requestedSubjects', 'identifiersIncluded'],
    'REPORT_SELECTION_KEYS',
  );
  literal(
    selection.method,
    'EXACT_APPROVED_TEST_SUBJECT_NUMBER',
    'REPORT_SELECTION_METHOD',
  );
  literal(selection.requestedSubjects, 1, 'REPORT_SELECTION_COUNT');
  literal(selection.identifiersIncluded, false, 'REPORT_SELECTION_PRIVACY');

  const mapping = record(source.mapping, 'REPORT_MAPPING_OBJECT');
  exactKeys(
    mapping,
    ['mappingVersion', 'fingerprint', 'status'],
    'REPORT_MAPPING_KEYS',
  );
  literal(
    mapping.mappingVersion,
    CLINICAL_ONE_STAGE1_UAT_MAPPING.mappingVersion,
    'REPORT_MAPPING_VERSION',
  );
  literal(
    mapping.fingerprint,
    CLINICAL_ONE_STAGE1_UAT_MAPPING.fingerprint,
    'REPORT_MAPPING_FINGERPRINT',
  );
  literal(mapping.status, 'PUBLISHED', 'REPORT_MAPPING_STATUS');

  const run = record(source.run, 'REPORT_RUN_OBJECT');
  exactKeys(
    run,
    [
      'reference',
      'status',
      'source',
      'execution',
      'trigger',
      'mappingVersion',
      'windowDurationSeconds',
      'discoveredSubjects',
      'processedSubjects',
      'failedSubjects',
      'changedSnapshots',
      'unchangedSnapshots',
      'jobAttemptCount',
      'errorRecordCount',
    ],
    'REPORT_RUN_KEYS',
  );
  const runReference = stringValue(run, 'reference', 'REPORT_RUN_REFERENCE', 24);
  if (!RUN_REFERENCE_PATTERN.test(runReference)) invalid('REPORT_RUN_REFERENCE');
  literal(run.status, 'SUCCESS', 'REPORT_RUN_STATUS');
  literal(run.source, 'API', 'REPORT_RUN_SOURCE');
  literal(run.execution, 'REPROCESS', 'REPORT_RUN_EXECUTION');
  literal(run.trigger, 'MANUAL', 'REPORT_RUN_TRIGGER');
  literal(
    run.mappingVersion,
    CLINICAL_ONE_STAGE1_UAT_MAPPING.mappingVersion,
    'REPORT_RUN_MAPPING',
  );
  const windowDurationSeconds = positiveCount(
    run,
    'windowDurationSeconds',
    'REPORT_RUN_WINDOW',
  );
  if (windowDurationSeconds > 3_600) invalid('REPORT_RUN_WINDOW');
  literal(
    count(run, 'discoveredSubjects', 'REPORT_RUN_DISCOVERED'),
    1,
    'REPORT_RUN_DISCOVERED',
  );
  literal(
    count(run, 'processedSubjects', 'REPORT_RUN_PROCESSED'),
    1,
    'REPORT_RUN_PROCESSED',
  );
  literal(
    count(run, 'failedSubjects', 'REPORT_RUN_FAILED'),
    0,
    'REPORT_RUN_FAILED',
  );
  const changed = count(run, 'changedSnapshots', 'REPORT_RUN_CHANGED');
  const unchanged = count(run, 'unchangedSnapshots', 'REPORT_RUN_UNCHANGED');
  if (changed + unchanged !== 1) invalid('REPORT_RUN_COUNTERS');
  literal(
    count(run, 'jobAttemptCount', 'REPORT_RUN_ATTEMPTS'),
    1,
    'REPORT_RUN_ATTEMPTS',
  );
  literal(
    count(run, 'errorRecordCount', 'REPORT_RUN_ERRORS'),
    0,
    'REPORT_RUN_ERRORS',
  );

  const dashboard = record(source.dashboard, 'REPORT_DASHBOARD_OBJECT');
  exactKeys(dashboard, ['before', 'after'], 'REPORT_DASHBOARD_KEYS');
  parseDashboard(dashboard.before, 'REPORT_DASHBOARD_BEFORE', false);
  parseDashboard(dashboard.after, 'REPORT_DASHBOARD_AFTER', true);

  const cursor = record(source.cursor, 'REPORT_CURSOR_OBJECT');
  exactKeys(
    cursor,
    ['normalIncrementalCursorUnchanged'],
    'REPORT_CURSOR_KEYS',
  );
  literal(
    cursor.normalIncrementalCursorUnchanged,
    true,
    'REPORT_CURSOR_CHANGED',
  );

  if (!Array.isArray(source.checks)) invalid('REPORT_CHECKS_ARRAY');
  const checks = source.checks as unknown[];
  if (checks.length !== CLINICAL_ONE_APPROVED_SUBJECT_UAT_CHECKS.length) {
    invalid('REPORT_CHECKS_COUNT');
  }
  checks.forEach((value, index) => {
    const item = record(value, 'REPORT_CHECK_OBJECT');
    exactKeys(item, ['check', 'outcome'], 'REPORT_CHECK_KEYS');
    literal(
      item.check,
      CLINICAL_ONE_APPROVED_SUBJECT_UAT_CHECKS[index],
      'REPORT_CHECK_NAME',
    );
    literal(item.outcome, 'PASS', 'REPORT_CHECK_OUTCOME');
  });

  const cleanup = record(source.cleanup, 'REPORT_CLEANUP_OBJECT');
  exactKeys(
    cleanup,
    [
      'apiGateDisabled',
      'scheduleDisabled',
      'mappingRestored',
      'containerCredentialsRemoved',
      'processCredentialsRestored',
    ],
    'REPORT_CLEANUP_KEYS',
  );
  for (const key of Object.keys(cleanup)) {
    literal(cleanup[key], true, 'REPORT_CLEANUP_INCOMPLETE');
  }

  return {
    reportVersion: 1,
    evidenceType: 'APPROVED_SUBJECT_REPROCESS',
    generatedAt,
    runReference,
    windowDurationSeconds,
    reportFingerprint: clinicalOneUatDocumentFingerprint(originalValue),
  };
}

export function buildClinicalOneUatAcceptance(
  reportValue: unknown,
  options: {
    acceptanceId: string;
    acceptedBy: string;
    acceptedAt?: Date;
  },
): ClinicalOneUatAcceptanceDocument {
  const report = parseAcceptedClinicalOneUatReport(reportValue);
  if (!ACCEPTANCE_ID_PATTERN.test(options.acceptanceId)) {
    invalid('ACCEPTANCE_ID');
  }
  if (!ACCEPTED_BY_PATTERN.test(options.acceptedBy)) {
    invalid('ACCEPTED_BY');
  }
  const acceptedAt = (options.acceptedAt ?? new Date()).toISOString();
  if (Date.parse(acceptedAt) < Date.parse(report.generatedAt)) {
    invalid('ACCEPTED_AT_BEFORE_REPORT');
  }
  return {
    schemaVersion: 1,
    acceptanceId: options.acceptanceId,
    recordType: 'CONTROLLED_TEST_TENANT_STAGE1_UAT_ACCEPTANCE',
    decision: 'ACCEPTED',
    acceptedAt,
    acceptedBy: options.acceptedBy,
    studyId: ZERO2_STUDY_ID,
    mode: 'test',
    mapping: { ...CLINICAL_ONE_STAGE1_UAT_MAPPING },
    evidence: {
      evidenceType: report.evidenceType,
      reportVersion: report.reportVersion,
      reportGeneratedAt: report.generatedAt,
      reportFingerprint: report.reportFingerprint,
      runReference: report.runReference,
      windowDurationSeconds: report.windowDurationSeconds,
      subjectsObserved: true,
    },
    verification: {
      allChecksPassed: true,
      cleanupVerified: true,
    },
    authorizations: {
      manualIncrementalTestSync: true,
      manualFullTestSync: true,
      manualReprocessTestSync: true,
      automaticTestSync: true,
      productionSync: false,
    },
  };
}

export function parseClinicalOneUatAcceptanceDocument(
  value: unknown,
): ClinicalOneUatAcceptanceDocument {
  const source = record(value, 'ACCEPTANCE_OBJECT');
  exactKeys(
    source,
    [
      'schemaVersion',
      'acceptanceId',
      'recordType',
      'decision',
      'acceptedAt',
      'acceptedBy',
      'studyId',
      'mode',
      'mapping',
      'evidence',
      'verification',
      'authorizations',
    ],
    'ACCEPTANCE_KEYS',
  );
  literal(source.schemaVersion, 1, 'ACCEPTANCE_SCHEMA_VERSION');
  const acceptanceId = stringValue(
    source,
    'acceptanceId',
    'ACCEPTANCE_ID',
    100,
  );
  if (!ACCEPTANCE_ID_PATTERN.test(acceptanceId)) invalid('ACCEPTANCE_ID');
  literal(
    source.recordType,
    'CONTROLLED_TEST_TENANT_STAGE1_UAT_ACCEPTANCE',
    'ACCEPTANCE_RECORD_TYPE',
  );
  literal(source.decision, 'ACCEPTED', 'ACCEPTANCE_DECISION');
  const acceptedAt = isoTimestamp(source.acceptedAt, 'ACCEPTED_AT');
  const acceptedBy = stringValue(source, 'acceptedBy', 'ACCEPTED_BY', 100);
  if (!ACCEPTED_BY_PATTERN.test(acceptedBy)) invalid('ACCEPTED_BY');
  literal(source.studyId, ZERO2_STUDY_ID, 'ACCEPTANCE_STUDY');
  literal(source.mode, 'test', 'ACCEPTANCE_MODE');

  const mapping = record(source.mapping, 'ACCEPTANCE_MAPPING_OBJECT');
  exactKeys(
    mapping,
    ['mappingVersion', 'fingerprint', 'status'],
    'ACCEPTANCE_MAPPING_KEYS',
  );
  literal(
    mapping.mappingVersion,
    CLINICAL_ONE_STAGE1_UAT_MAPPING.mappingVersion,
    'ACCEPTANCE_MAPPING_VERSION',
  );
  literal(
    mapping.fingerprint,
    CLINICAL_ONE_STAGE1_UAT_MAPPING.fingerprint,
    'ACCEPTANCE_MAPPING_FINGERPRINT',
  );
  literal(mapping.status, 'PUBLISHED', 'ACCEPTANCE_MAPPING_STATUS');

  const evidence = record(source.evidence, 'ACCEPTANCE_EVIDENCE_OBJECT');
  exactKeys(
    evidence,
    [
      'evidenceType',
      'reportVersion',
      'reportGeneratedAt',
      'reportFingerprint',
      'runReference',
      'windowDurationSeconds',
      'subjectsObserved',
    ],
    'ACCEPTANCE_EVIDENCE_KEYS',
  );
  const evidenceType = stringValue(
    evidence,
    'evidenceType',
    'ACCEPTANCE_EVIDENCE_TYPE',
  );
  if (
    evidenceType !== 'NORMAL_INCREMENTAL' &&
    evidenceType !== 'APPROVED_SUBJECT_REPROCESS'
  ) {
    invalid('ACCEPTANCE_EVIDENCE_TYPE');
  }
  literal(evidence.reportVersion, 1, 'ACCEPTANCE_REPORT_VERSION');
  const reportGeneratedAt = isoTimestamp(
    evidence.reportGeneratedAt,
    'ACCEPTANCE_REPORT_GENERATED_AT',
  );
  const reportFingerprint = stringValue(
    evidence,
    'reportFingerprint',
    'ACCEPTANCE_REPORT_FINGERPRINT',
    64,
  );
  if (!SHA256_PATTERN.test(reportFingerprint)) {
    invalid('ACCEPTANCE_REPORT_FINGERPRINT');
  }
  const runReference = stringValue(
    evidence,
    'runReference',
    'ACCEPTANCE_RUN_REFERENCE',
    24,
  );
  if (!RUN_REFERENCE_PATTERN.test(runReference)) {
    invalid('ACCEPTANCE_RUN_REFERENCE');
  }
  const windowDurationSeconds = positiveCount(
    evidence,
    'windowDurationSeconds',
    'ACCEPTANCE_WINDOW',
  );
  if (windowDurationSeconds > 3_600) invalid('ACCEPTANCE_WINDOW');
  literal(evidence.subjectsObserved, true, 'ACCEPTANCE_SUBJECTS');
  if (Date.parse(acceptedAt) < Date.parse(reportGeneratedAt)) {
    invalid('ACCEPTED_AT_BEFORE_REPORT');
  }

  const verification = record(
    source.verification,
    'ACCEPTANCE_VERIFICATION_OBJECT',
  );
  exactKeys(
    verification,
    ['allChecksPassed', 'cleanupVerified'],
    'ACCEPTANCE_VERIFICATION_KEYS',
  );
  literal(
    verification.allChecksPassed,
    true,
    'ACCEPTANCE_CHECKS_NOT_VERIFIED',
  );
  literal(
    verification.cleanupVerified,
    true,
    'ACCEPTANCE_CLEANUP_NOT_VERIFIED',
  );

  const authorizations = record(
    source.authorizations,
    'ACCEPTANCE_AUTHORIZATIONS_OBJECT',
  );
  exactKeys(
    authorizations,
    [
      'manualIncrementalTestSync',
      'manualFullTestSync',
      'manualReprocessTestSync',
      'automaticTestSync',
      'productionSync',
    ],
    'ACCEPTANCE_AUTHORIZATIONS_KEYS',
  );
  literal(
    authorizations.manualIncrementalTestSync,
    true,
    'ACCEPTANCE_MANUAL_INCREMENTAL',
  );
  literal(authorizations.manualFullTestSync, true, 'ACCEPTANCE_MANUAL_FULL');
  literal(
    authorizations.manualReprocessTestSync,
    true,
    'ACCEPTANCE_MANUAL_REPROCESS',
  );
  literal(authorizations.automaticTestSync, true, 'ACCEPTANCE_AUTOMATIC');
  literal(authorizations.productionSync, false, 'ACCEPTANCE_PRODUCTION');

  return {
    schemaVersion: 1,
    acceptanceId,
    recordType: 'CONTROLLED_TEST_TENANT_STAGE1_UAT_ACCEPTANCE',
    decision: 'ACCEPTED',
    acceptedAt,
    acceptedBy,
    studyId: ZERO2_STUDY_ID,
    mode: 'test',
    mapping: { ...CLINICAL_ONE_STAGE1_UAT_MAPPING },
    evidence: {
      evidenceType,
      reportVersion: 1,
      reportGeneratedAt,
      reportFingerprint,
      runReference,
      windowDurationSeconds,
      subjectsObserved: true,
    },
    verification: { allChecksPassed: true, cleanupVerified: true },
    authorizations: {
      manualIncrementalTestSync: true,
      manualFullTestSync: true,
      manualReprocessTestSync: true,
      automaticTestSync: true,
      productionSync: false,
    },
  };
}
