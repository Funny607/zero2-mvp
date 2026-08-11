import type { BackgroundJob, ClinicalField, DomainKey, ImportBatch, OverallStatus, Subject } from '../data';
import type { FilterDefinition, FilterProfile, FilterVersion, FilterVersionStatus } from '../filterConfig';
import type { ApiConfigurationFilter, ApiConfigurationProfile, ApiConfigurationVersion, ApiEffectiveField, ApiImportBatch, ApiJob, ApiSavedFilter, ApiSavedFilterSidebar, ApiSubject, ApiSubjectDetail } from './new-ui-types';

const validStatuses = new Set<OverallStatus>(['COMPLETE', 'PENDING', 'MISSING', 'OVERDUE', 'NOT_APPLICABLE']);
export const STAGE1_BUSINESS_TIME_ZONE = 'Australia/Sydney';
const MILLISECONDS_PER_DAY = 86_400_000;
const DATE_KEY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})(?:$|T)/;

function calendarDayNumber(dateKey: string): number | null {
  const match = DATE_KEY_PATTERN.exec(dateKey);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const value = Date.UTC(year, month - 1, day);
  const parsed = new Date(value);
  if (
    parsed.getUTCFullYear() !== year
    || parsed.getUTCMonth() !== month - 1
    || parsed.getUTCDate() !== day
  ) return null;
  return Math.trunc(value / MILLISECONDS_PER_DAY);
}

export function clinicalDateKey(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const match = DATE_KEY_PATTERN.exec(value.trim());
  if (!match) return null;
  const key = `${match[1]}-${match[2]}-${match[3]}`;
  return calendarDayNumber(key) === null ? null : key;
}

export function businessDateKey(
  value: Date,
  timeZone = STAGE1_BUSINESS_TIME_ZONE,
): string {
  const parts = new Intl.DateTimeFormat('en-AU', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(value);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((item) => item.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

export function shiftCalendarDate(dateKey: string, days: number): string {
  const dayNumber = calendarDayNumber(dateKey);
  if (dayNumber === null) throw new Error(`Invalid calendar date: ${dateKey}`);
  return new Date((dayNumber + days) * MILLISECONDS_PER_DAY)
    .toISOString()
    .slice(0, 10);
}

export function daysUntilBusinessDate(
  value: unknown,
  asOf = new Date(),
): number {
  const dueKey = clinicalDateKey(value);
  const dueDay = dueKey ? calendarDayNumber(dueKey) : null;
  const todayDay = calendarDayNumber(businessDateKey(asOf));
  if (dueDay === null || todayDay === null) return 9999;
  return dueDay - todayDay;
}

export function asStatus(value: unknown, fallback: OverallStatus = 'PENDING'): OverallStatus {
  return typeof value === 'string' && validStatuses.has(value as OverallStatus) ? value as OverallStatus : fallback;
}

export function formatDateTime(value: unknown, fallback = '—') {
  if (typeof value !== 'string' || !value) return fallback;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('en-AU', { timeZone: STAGE1_BUSINESS_TIME_ZONE, day: '2-digit', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(date);
}

export function formatDate(value: unknown, fallback = '—') {
  if (typeof value !== 'string' || !value) return fallback;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('en-AU', { timeZone: STAGE1_BUSINESS_TIME_ZONE, day: '2-digit', month: 'short', year: 'numeric' }).format(date);
}

function projectedValue(record: ApiSubject, ...keys: string[]) {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return String(value);
  }
  return '';
}

function domainStatuses(record: ApiSubject): Record<DomainKey, OverallStatus> {
  const canonical = record.domainStatuses ?? record.domainStatus;
  const pick = (key: DomainKey) => asStatus(canonical?.[key], 'PENDING');
  return {
    registration: pick('registration'),
    consent: pick('consent'),
    careTeam: pick('careTeam'),
    patientEvents: pick('patientEvents'),
    cohort: pick('cohort'),
    samples: pick('samples'),
    documents: pick('documents'),
    centralReview: pick('centralReview'),
  };
}

function centralReviewSent(record: ApiSubject) {
  if (typeof record.centralReviewSent === 'boolean') return record.centralReviewSent;
  const token = projectedValue(record, 'centralReviewStatus', 'central_review_status')
    .trim()
    .toLowerCase();
  return ['yes', 'true', 'complete', 'completed', 'verified', 'ok', 'sent', 'received', 'sent for central review'].includes(token);
}

export function subjectFromApi(record: ApiSubject): Subject {
  const overall = asStatus(record.overallStatus, 'PENDING');
  const complete = Number(record.completeCount ?? 0);
  const missing = Number(record.missingCount ?? 0);
  const pending = Number(record.pendingCount ?? 0);
  const overdue = Number(record.overdueCount ?? 0);
  const total = complete + missing + pending + overdue;
  const nsc = record.nsc ?? record.nscAssignment ?? null;
  const reviewSent = centralReviewSent(record);
  const rawCentralReviewStatus = projectedValue(record, 'centralReviewStatus', 'central_review_status');
  const centralReviewStatus = reviewSent ? 'Sent for central review' : rawCentralReviewStatus || 'Not sent';
  const cohort = projectedValue(
    record,
    'centralReviewCohort',
    'central_review_cohort',
    'confirmedCohort',
    'confirmed_cohort',
    'cohortAtRegistration',
    'cohort_at_registration',
  ) || 'Awaiting assignment';
  const dueDate = record.centralReviewDueDate ?? null;
  const registrationDateKey = clinicalDateKey(record.registrationDate);
  const registrationDay = registrationDateKey
    ? calendarDayNumber(registrationDateKey)
    : null;
  const todayDay = calendarDayNumber(businessDateKey(new Date()));
  const ageInDays = registrationDay === null || todayDay === null
    ? Number.NaN
    : todayDay - registrationDay;
  return {
    id: record.id,
    subjectNumber: record.subjectNumber ?? record.zeroId ?? record.id,
    clinicalOneId: record.c1SubjectId ?? 'Not linked',
    screeningNumber: record.screeningNumber ?? '—',
    siteCode: record.siteCode ?? record.site ?? '—',
    registrationDate: formatDate(record.registrationDate),
    registrationDateValue: typeof record.registrationDate === 'string' ? record.registrationDate : null,
    nsc,
    centralReviewDueDate: formatDate(dueDate),
    daysToDue: daysUntilBusinessDate(dueDate),
    overallStatus: overall,
    completionPercent: total ? Math.round((complete / total) * 100) : overall === 'COMPLETE' ? 100 : 0,
    lastSyncedAt: formatDateTime(record.lastSyncedAt),
    updatedAt: formatDateTime(record.updatedAt),
    cohort,
    centralReviewStatus,
    centralReviewSent: reviewSent,
    nextAction: overall === 'COMPLETE' ? 'No outstanding action' : !nsc ? 'Assign NSC and review missing data' : overdue > 0 ? 'Resolve overdue monitoring fields' : missing > 0 ? 'Complete missing monitoring fields' : 'Complete pending monitoring review',
    isNewThisWeek: Number.isFinite(ageInDays) && ageInDays >= 0 && ageInDays <= 7,
    domainStatus: domainStatuses(record),
  };
}

export function fieldsFromApi(detail: ApiSubjectDetail): ClinicalField[] {
  const subject = subjectFromApi(detail.subject);
  const fields = detail.fields?.length ? detail.fields : detail.monitoringValues ?? [];
  return fields.map((field: ApiEffectiveField) => {
    const key = field.key ?? field.fieldKey ?? 'unknown';
    const origin = String(field.origin ?? field.sourceType ?? 'C1').toUpperCase();
    const sourceOrigin: ClinicalField['origin'] = origin === 'MANUAL' || origin === 'DASHBOARD' ? 'Dashboard' : origin === 'DERIVED' || origin === 'CALCULATED' ? 'Calculated' : 'Clinical One';
    const value = field.value === null || field.value === undefined || field.value === ''
      ? 'Not recorded'
      : typeof field.value === 'boolean'
        ? field.value ? 'Yes' : 'No'
        : typeof field.value === 'object'
          ? JSON.stringify(field.value)
          : String(field.value);
    return {
      key,
      domain: domainForField(key),
      label: field.label ?? key.replaceAll('_', ' ').replace(/(^|\s)\S/g, (letter) => letter.toUpperCase()),
      value,
      origin: sourceOrigin,
      status: asStatus(field.status ?? field.fieldStatus, subject.overallStatus),
      sourcePath: sourceOrigin === 'Dashboard' ? 'ZERO2 dashboard' : sourceOrigin === 'Calculated' ? 'ZERO2 status projection' : 'Clinical One mapped field',
      sourceUpdatedAt: formatDateTime(field.sourceUpdatedAt ?? field.updatedAt ?? detail.subject.lastSyncedAt),
      rule: field.ruleVersion ? `Rule version ${field.ruleVersion}` : undefined,
      blinded: key.includes('postcode') || key.includes('oncologist') || key.includes('state_recorded'),
    };
  });
}

export function domainForField(key: string): DomainKey {
  if (['nsc', 'central_review_due_date', 'ncc_comments', 'sample_submission_status'].includes(key)) return 'centralReview';
  if (key.includes('consent')) return 'consent';
  if (key.includes('cohort') || key.includes('diagnosis')) return 'cohort';
  if (key.includes('sample') || key.includes('tumour') || key.includes('germline_collection')) return 'samples';
  if (key.includes('document') || key.includes('psychosocial') || key.startsWith('gps_')) return 'documents';
  if (key.includes('oncologist') || key.includes('postcode') || key.includes('state')) return 'careTeam';
  if (key.includes('patient_event')) return 'patientEvents';
  return 'registration';
}

export function savedFilterCriteria(filter: ApiSavedFilter) {
  const values = Object.fromEntries(filter.filters.map((criterion) => [criterion.key, Array.isArray(criterion.value) ? criterion.value.join(',') : String(criterion.value ?? '')]));
  return { profileKey: filter.profileKey, configuredValues: values };
}

export function savedFiltersFromSidebar(sidebar: ApiSavedFilterSidebar) {
  return [...sidebar.savedFilters.data].sort((left, right) => {
    if (left.isDefault !== right.isDefault) return left.isDefault ? -1 : 1;
    if (left.displayOrder !== right.displayOrder) return left.displayOrder - right.displayOrder;
    return left.name.localeCompare(right.name, 'en-AU');
  });
}

export function importBatchFromApi(batch: ApiImportBatch): ImportBatch {
  const status = batch.status as ImportBatch['status'];
  return {
    id: batch.id,
    fileName: batch.fileName,
    status: ['PENDING', 'RUNNING', 'SUCCESS', 'PARTIAL_SUCCESS', 'FAILED', 'CANCELLED'].includes(status) ? status : 'PENDING',
    totalRows: Number(batch.totalRows ?? 0),
    insertedRows: Number(batch.insertedRows ?? 0),
    updatedRows: Number(batch.updatedRows ?? 0),
    failedRows: Number(batch.failedRows ?? 0),
    processedRows: Number(batch.processedRows ?? (Number(batch.insertedRows ?? 0) + Number(batch.updatedRows ?? 0) + Number(batch.failedRows ?? 0))),
    startedAt: formatDateTime(batch.startedAt),
    finishedAt: batch.finishedAt ? formatDateTime(batch.finishedAt) : null,
    jobId: typeof batch.jobId === 'string' ? batch.jobId : undefined,
    errorSummary: typeof batch.errorSummary === 'string' ? batch.errorSummary : undefined,
  };
}

export function jobFromApi(job: ApiJob): BackgroundJob {
  const status = job.status as BackgroundJob['status'];
  const type = job.type as BackgroundJob['type'];
  return {
    id: job.id,
    label: job.importBatch?.fileName ?? (type === 'C1_INCREMENTAL_SYNC' ? 'Clinical One synchronisation' : type === 'RECALCULATE_STATUS' ? 'Clinical monitoring recalculation' : 'CSV import'),
    type: ['IMPORT_CSV', 'RECALCULATE_STATUS', 'C1_INCREMENTAL_SYNC'].includes(type) ? type : 'RECALCULATE_STATUS',
    status: ['PENDING', 'RUNNING', 'RETRY_WAIT', 'SUCCESS', 'PARTIAL_SUCCESS', 'FAILED', 'CANCELLED'].includes(status) ? status : 'PENDING',
    progressProcessed: Number(job.progressProcessed ?? job.processedCount ?? 0),
    progressTotal: Number(job.progressTotal ?? job.totalCount ?? 0),
    attemptCount: Number(job.attemptCount ?? job.attempts?.length ?? 0),
    maxAttempts: Number(job.maxAttempts ?? 3),
    createdAt: formatDateTime(job.createdAt),
    startedAt: job.startedAt ? formatDateTime(job.startedAt) : null,
    finishedAt: job.finishedAt ? formatDateTime(job.finishedAt) : null,
    heartbeatAt: job.heartbeatAt ? formatDateTime(job.heartbeatAt) : null,
    lastError: job.lastError ?? undefined,
    attempts: (job.attempts ?? []).map((attempt, index) => ({ number: Number(attempt.attemptNumber ?? attempt.number ?? index + 1), status: String(attempt.status ?? 'UNKNOWN'), worker: String(attempt.workerId ?? attempt.worker ?? '—'), startedAt: formatDateTime(attempt.startedAt), error: attempt.error ?? attempt.errorMessage ?? undefined })),
  };
}

function configurationFilterFromApi(filter: ApiConfigurationFilter): FilterDefinition {
  return {
    key: filter.key,
    label: filter.label,
    description: filter.description ?? '',
    sourceKind: filter.sourceKind,
    fieldKey: filter.fieldKey,
    operator: filter.operator as FilterDefinition['operator'],
    valueType: filter.valueType as FilterDefinition['valueType'],
    allowedValues: filter.allowedValues ?? [],
    isEnabled: filter.isEnabled,
    displayOrder: filter.displayOrder,
  };
}

function configurationVersionFromApi(version: ApiConfigurationVersion): FilterVersion {
  return {
    versionNumber: version.versionNumber,
    status: version.status as FilterVersionStatus,
    schemaVersion: version.schemaVersion ?? '1.0',
    checksum: version.checksum ?? 'pending',
    updatedAt: formatDateTime(version.updatedAt),
    filters: (version.filters ?? []).map(configurationFilterFromApi),
  };
}

export function configurationProfileFromApi(profile: ApiConfigurationProfile): FilterProfile {
  const rawVersions = profile.versions ? [...profile.versions] : [];
  if (profile.activeVersion) {
    const activeIndex = rawVersions.findIndex((version) => version.versionNumber === profile.activeVersion?.versionNumber);
    if (activeIndex >= 0) rawVersions[activeIndex] = { ...rawVersions[activeIndex], ...profile.activeVersion, filters: profile.activeVersion.filters ?? rawVersions[activeIndex].filters };
    else rawVersions.push(profile.activeVersion);
  }
  const versions = rawVersions.map(configurationVersionFromApi).sort((left, right) => right.versionNumber - left.versionNumber);
  return {
    key: profile.key,
    name: profile.name,
    description: profile.description ?? '',
    deletable: Boolean(profile.createdById),
    versions,
  };
}
