import { OverallStatus, SourceType, TrafficLight, ValueType } from '@prisma/client';
import { parseImportDateValue } from '../common/utils/value.util';
import { computeSourceRowHash, MappedMonitoringField } from './c1-import-mapping';

export type Stage1FieldDefinition = {
  key: string;
  label: string;
  valueType: ValueType;
  displayOrder: number;
  required: boolean;
  classification: 'STATUS' | 'POSITIVE_BOOLEAN' | 'INFORMATIONAL' | 'OPTIONAL';
};

export type Stage1MappedField = MappedMonitoringField & {
  displayOrder: number;
  sourceRowHash?: string;
  sourceUpdatedAt?: Date | null;
};

export type Stage1FieldStatus =
  | 'COMPLETE'
  | 'PENDING'
  | 'MISSING'
  | 'OVERDUE'
  | 'NOT_APPLICABLE';

export type Stage1StatusResult = {
  overallStatus: OverallStatus;
  trafficLight: TrafficLight;
  missingCount: number;
  pendingCount: number;
  completeCount: number;
  overdueCount: number;
  notApplicableCount: number;
  requiredCount: number;
  dueDate: Date | null;
  fieldStatuses: Record<string, Stage1FieldStatus>;
};

export type Stage1DomainKey =
  | 'registration'
  | 'consent'
  | 'careTeam'
  | 'patientEvents'
  | 'cohort'
  | 'samples'
  | 'documents'
  | 'centralReview';

export const STAGE1_DOMAIN_FIELD_KEYS: Record<Stage1DomainKey, readonly string[]> = {
  registration: ['registration_date', 'registration_monitoring_status'],
  consent: [
    'main_consent_type',
    'main_consent_monitoring_status',
    'main_consent_delegated',
    'germline_consent_type',
    'germline_consent_monitoring_status',
    'germline_consent_delegated',
  ],
  careTeam: [
    'current_oncologist_recorded',
    'oncologist_email_recorded',
    'patient_state_recorded',
    'patient_postcode_recorded',
  ],
  patientEvents: ['patient_events_monitoring_status'],
  cohort: [
    'cohort_at_registration',
    'cohort_at_registration_verification_status',
    'post_registration_cohort_status',
    'confirmed_cohort',
    'confirmed_cohort_verification_status',
    'central_review_cohort',
    'diagnosis_visit_visible',
  ],
  samples: [
    'tumour_collection_date',
    'tumour_link_verification_status',
    'germline_collection_date',
    'germline_link_verification_status',
    'final_sample_received_date',
  ],
  documents: ['essential_documents_status', 'gps_monitoring_status'],
  centralReview: ['nsc', 'sample_submission_status'],
};

export const STAGE1_BUSINESS_TIME_ZONE = 'Australia/Sydney';
export const STAGE1_DUE_DATE_OFFSET_DAYS = 14;
export const STAGE1_STATUS_PRIORITY = [
  OverallStatus.OVERDUE,
  OverallStatus.MISSING,
  OverallStatus.PENDING,
  OverallStatus.COMPLETE,
  OverallStatus.NOT_APPLICABLE,
] as const;
export const STAGE1_TRAFFIC_LIGHT_BY_STATUS: Record<OverallStatus, TrafficLight> = {
  [OverallStatus.OVERDUE]: TrafficLight.RED,
  [OverallStatus.MISSING]: TrafficLight.AMBER,
  [OverallStatus.PENDING]: TrafficLight.AMBER,
  [OverallStatus.COMPLETE]: TrafficLight.GREEN,
  [OverallStatus.NOT_APPLICABLE]: TrafficLight.GREY,
};

/**
 * Produces the canonical domain-level status consumed by dashboard clients.
 * Raw C1 values such as "Yes", "Pending" and "Verified" must never be
 * interpreted as aggregate statuses by the UI.
 */
export function aggregateStage1DomainStatuses(
  fieldStatuses: Record<string, Stage1FieldStatus>,
): Record<Stage1DomainKey, Stage1FieldStatus> {
  return Object.fromEntries(
    Object.entries(STAGE1_DOMAIN_FIELD_KEYS).map(([domain, keys]) => {
      const statuses = keys
        .map((key) => fieldStatuses[key])
        .filter((status): status is Stage1FieldStatus => Boolean(status));
      const aggregate = STAGE1_STATUS_PRIORITY.find((status) =>
        statuses.includes(status),
      ) ?? 'NOT_APPLICABLE';
      return [domain, aggregate];
    }),
  ) as Record<Stage1DomainKey, Stage1FieldStatus>;
}

export const STAGE1_FIELD_DEFINITIONS: Stage1FieldDefinition[] = [
  { key: 'registration_monitoring_status', label: 'Registration Visit Monitoring Status', valueType: ValueType.STATUS, displayOrder: 20, required: true, classification: 'STATUS' },
  { key: 'main_consent_type', label: 'Main Consent Type', valueType: ValueType.TEXT, displayOrder: 30, required: true, classification: 'INFORMATIONAL' },
  { key: 'main_consent_monitoring_status', label: 'Main Consent Monitoring Status', valueType: ValueType.STATUS, displayOrder: 40, required: true, classification: 'STATUS' },
  { key: 'main_consent_delegated', label: 'Main Consent Discussion Delegated', valueType: ValueType.BOOLEAN, displayOrder: 50, required: true, classification: 'INFORMATIONAL' },
  { key: 'germline_consent_type', label: 'Germline Consent Type', valueType: ValueType.TEXT, displayOrder: 60, required: true, classification: 'INFORMATIONAL' },
  { key: 'germline_consent_monitoring_status', label: 'Germline Consent Monitoring Status', valueType: ValueType.STATUS, displayOrder: 70, required: true, classification: 'STATUS' },
  { key: 'germline_consent_delegated', label: 'Germline Consent Discussion Delegated', valueType: ValueType.BOOLEAN, displayOrder: 80, required: true, classification: 'INFORMATIONAL' },
  { key: 'current_oncologist_recorded', label: 'Current Treating Oncologist Recorded', valueType: ValueType.BOOLEAN, displayOrder: 90, required: true, classification: 'POSITIVE_BOOLEAN' },
  { key: 'oncologist_email_recorded', label: 'Treating Oncologist Email Recorded', valueType: ValueType.BOOLEAN, displayOrder: 100, required: true, classification: 'POSITIVE_BOOLEAN' },
  { key: 'patient_state_recorded', label: 'Patient State/Country Recorded (Value Blinded)', valueType: ValueType.BOOLEAN, displayOrder: 110, required: true, classification: 'POSITIVE_BOOLEAN' },
  { key: 'patient_postcode_recorded', label: 'Patient Postcode Recorded (Value Blinded)', valueType: ValueType.BOOLEAN, displayOrder: 120, required: true, classification: 'POSITIVE_BOOLEAN' },
  { key: 'patient_events_monitoring_status', label: 'Patient Events Monitoring Status', valueType: ValueType.STATUS, displayOrder: 130, required: true, classification: 'STATUS' },
  { key: 'cohort_at_registration', label: 'Cohort at Registration', valueType: ValueType.TEXT, displayOrder: 140, required: true, classification: 'INFORMATIONAL' },
  { key: 'cohort_at_registration_verification_status', label: 'Cohort at Registration Verification Status', valueType: ValueType.STATUS, displayOrder: 150, required: true, classification: 'STATUS' },
  { key: 'post_registration_cohort_status', label: 'Post-registration Cohort CRF Status', valueType: ValueType.STATUS, displayOrder: 160, required: true, classification: 'STATUS' },
  { key: 'confirmed_cohort', label: 'Confirmed Cohort', valueType: ValueType.TEXT, displayOrder: 170, required: true, classification: 'INFORMATIONAL' },
  { key: 'confirmed_cohort_verification_status', label: 'Confirmed Cohort Verification Status', valueType: ValueType.STATUS, displayOrder: 180, required: true, classification: 'STATUS' },
  { key: 'central_review_cohort', label: 'Cohort Determined at Central Review', valueType: ValueType.TEXT, displayOrder: 190, required: true, classification: 'INFORMATIONAL' },
  { key: 'tumour_collection_date', label: 'Tumour Collection Date', valueType: ValueType.DATE, displayOrder: 200, required: true, classification: 'INFORMATIONAL' },
  { key: 'tumour_link_verification_status', label: 'Tumour Sample Link Verification Status', valueType: ValueType.STATUS, displayOrder: 210, required: true, classification: 'STATUS' },
  { key: 'germline_collection_date', label: 'Germline Collection Date', valueType: ValueType.DATE, displayOrder: 220, required: true, classification: 'INFORMATIONAL' },
  { key: 'germline_link_verification_status', label: 'Germline Sample Link Verification Status', valueType: ValueType.STATUS, displayOrder: 230, required: true, classification: 'STATUS' },
  { key: 'final_sample_received_date', label: 'Final Sample Received at CCI', valueType: ValueType.DATE, displayOrder: 240, required: true, classification: 'INFORMATIONAL' },
  { key: 'sample_comments', label: 'Sample Comments', valueType: ValueType.TEXT, displayOrder: 250, required: false, classification: 'OPTIONAL' },
  { key: 'essential_documents_status', label: 'Essential Documents Status', valueType: ValueType.STATUS, displayOrder: 260, required: true, classification: 'STATUS' },
  { key: 'gps_monitoring_status', label: 'Germline and Psychosocial Monitoring Status', valueType: ValueType.STATUS, displayOrder: 270, required: true, classification: 'STATUS' },
  { key: 'diagnosis_visit_visible', label: 'Confirmation of Diagnosis and Risk Visit Visible', valueType: ValueType.BOOLEAN, displayOrder: 280, required: true, classification: 'POSITIVE_BOOLEAN' },
  { key: 'ncc_comments', label: 'NSC Comments from C1/EDC', valueType: ValueType.TEXT, displayOrder: 290, required: false, classification: 'OPTIONAL' },
  { key: 'sample_submission_status', label: 'Central Review Status', valueType: ValueType.STATUS, displayOrder: 310, required: true, classification: 'STATUS' },
];

const DEFINITION_BY_KEY = new Map(
  STAGE1_FIELD_DEFINITIONS.map((definition) => [definition.key, definition]),
);

export const STAGE1_C1_FIELD_KEYS = STAGE1_FIELD_DEFINITIONS.map(
  (definition) => definition.key,
);

const DERIVED_FIELD_KEYS = new Set([
  'confirmed_cohort',
  'confirmed_cohort_verification_status',
  'diagnosis_visit_visible',
]);

export function stage1FieldSourceType(key: string): SourceType {
  return DERIVED_FIELD_KEYS.has(key) ? SourceType.DERIVED : SourceType.C1;
}

const MAIN_CONSENT_FORMS = new Set([
  'zero2 consent form',
  'zero2 consent form - histiocytic disorders',
  'zero2 consent form - vascular anomalies',
]);

const GERMLINE_CONSENT_FORM = 'return of genetic cancer risk results consent form';

function text(value: unknown): string {
  return value === undefined || value === null ? '' : String(value).trim();
}

function normalized(value: unknown): string {
  return text(value).replace(/\s+/g, ' ').toLowerCase();
}

function rowOrder(row: any): number {
  const sourceRow = Number(row?.__sourceRowNumber);
  return Number.isFinite(sourceRow) ? sourceRow : 0;
}

function sectionOrder(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : Number.MAX_SAFE_INTEGER;
}

function currentRowKey(row: any): string {
  return [
    normalized(row?.['Visit/Event Title']),
    normalized(row?.['Visit/Event Instance']),
    normalized(row?.['Form Title']),
    normalized(row?.['Repeating Section Number']),
    normalized(row?.['Question Label']),
  ].join('|');
}

/** Replays C1 CREATED/UPDATED/REMOVED rows into the current active snapshot. */
export function reduceToActiveC1Rows(rows: any[]): any[] {
  const current = new Map<string, any>();
  for (const row of [...rows].sort((left, right) => rowOrder(left) - rowOrder(right))) {
    const key = currentRowKey(row);
    if (!text(row?.['Question Label'])) continue;
    const change = normalized(row?.['Type of Change']);
    if (change === 'removed' || change === 'cleared') current.delete(key);
    else current.set(key, row);
  }
  return [...current.values()];
}

function context(row: any, visit: string, form: string): boolean {
  return (
    normalized(row?.['Visit/Event Title']) === normalized(visit) &&
    normalized(row?.['Form Title']) === normalized(form)
  );
}

function question(row: any, label: string): boolean {
  return normalized(row?.['Question Label']) === normalized(label);
}

function valueOf(row: any): unknown {
  return row?.Value ?? row?.value;
}

function hasValue(row: any): boolean {
  return text(valueOf(row)) !== '';
}

function safeDate(value: unknown): Date | null {
  if (!text(value)) return null;
  try {
    return parseImportDateValue(value);
  } catch {
    return null;
  }
}

function questionStatus(row: any): string | null {
  const status = text(
    row?.['Question Status'] ??
      row?.['Verification Status'] ??
      row?.questionStatus ??
      row?.verificationStatus ??
      row?.itemState,
  );
  return status || null;
}

function mappedField(
  key: string,
  value: unknown,
  row?: any,
  sourceType: SourceType = SourceType.C1,
): Stage1MappedField | null {
  const definition = DEFINITION_BY_KEY.get(key);
  if (!definition) throw new Error(`Unknown Stage 1 field: ${key}`);
  if ((value === undefined || value === null || value === '') && value !== false) return null;
  const sourceUpdatedAt = row ? safeDate(row?.['Date & Time']) : null;
  return {
    key,
    label: definition.label,
    sourceType,
    valueType: definition.valueType,
    value,
    displayOrder: definition.displayOrder,
    sourceRowHash: row
      ? row.__sourceRowHash ?? computeSourceRowHash(row)
      : undefined,
    sourceUpdatedAt,
  };
}

function rowsBySection(rows: any[], visit: string, form: string): any[][] {
  const sections = new Map<string, any[]>();
  for (const row of rows.filter((item) => context(item, visit, form))) {
    const key = `${normalized(row?.['Visit/Event Instance'])}|${normalized(row?.['Repeating Section Number'])}`;
    const section = sections.get(key) ?? [];
    section.push(row);
    sections.set(key, section);
  }
  return [...sections.values()].sort((left, right) => {
    const sectionDifference =
      sectionOrder(left[0]?.['Repeating Section Number']) -
      sectionOrder(right[0]?.['Repeating Section Number']);
    if (sectionDifference !== 0) return sectionDifference;
    return rowOrder(left[0]) - rowOrder(right[0]);
  });
}

function rowInSection(section: any[], label: string): any | undefined {
  return section.find((row) => question(row, label));
}

function addField(target: Map<string, Stage1MappedField>, field: Stage1MappedField | null) {
  if (field) target.set(field.key, field);
}

function addDirectField(
  target: Map<string, Stage1MappedField>,
  rows: any[],
  key: string,
  visit: string,
  form: string,
  label: string,
  transform: (row: any) => unknown = valueOf,
) {
  const row = rows
    .filter((item) => context(item, visit, form) && question(item, label))
    .sort((left, right) => rowOrder(left) - rowOrder(right))
    .at(-1);
  if (row && hasValue(row)) addField(target, mappedField(key, transform(row), row));
}

export function aggregateStage1Rows(rows: any[]): Stage1MappedField[] {
  const activeRows = reduceToActiveC1Rows(rows);
  const fields = new Map<string, Stage1MappedField>();

  addDirectField(
    fields,
    activeRows,
    'registration_monitoring_status',
    'Registration',
    'Patient Demographics',
    'Remote monitoring complete?',
  );

  const consentSections = rowsBySection(activeRows, 'Consent', 'Consent');
  const mainConsent = consentSections.find((section) => {
    const form = rowInSection(section, 'Consent form');
    return form && MAIN_CONSENT_FORMS.has(normalized(valueOf(form)));
  });
  const germlineConsent = consentSections.find((section) => {
    const form = rowInSection(section, 'Consent form');
    return form && normalized(valueOf(form)) === GERMLINE_CONSENT_FORM;
  });

  for (const [prefix, section] of [
    ['main', mainConsent],
    ['germline', germlineConsent],
  ] as const) {
    if (!section) continue;
    const form = rowInSection(section, 'Consent form');
    const monitoring = rowInSection(section, 'Remote monitoring complete?');
    const delegated = rowInSection(
      section,
      'Is the person who conducted the consent discussion delegated?',
    );
    if (form) addField(fields, mappedField(`${prefix}_consent_type`, valueOf(form), form));
    if (monitoring) {
      addField(
        fields,
        mappedField(`${prefix}_consent_monitoring_status`, valueOf(monitoring), monitoring),
      );
    }
    if (delegated) {
      addField(
        fields,
        mappedField(`${prefix}_consent_delegated`, valueOf(delegated), delegated),
      );
    }
  }

  for (const rule of [
    ['current_oncologist_recorded', 'General Patient Information Log', 'Current hospital/clinician details', 'Current treating oncologist'],
    ['oncologist_email_recorded', 'General Patient Information Log', 'Current hospital/clinician details', 'Current treating oncologist email address'],
    ['patient_state_recorded', 'General Patient Information Log', 'Patient Contact Details', "Patient's address at registration: State or country"],
    ['patient_postcode_recorded', 'General Patient Information Log', 'Patient Contact Details', "Patient's address at registration: Postcode"],
  ] as const) {
    addDirectField(fields, activeRows, rule[0], rule[1], rule[2], rule[3], () => true);
  }

  addDirectField(
    fields,
    activeRows,
    'patient_events_monitoring_status',
    'Patient Events',
    'NCC Remote Monitoring Status Patient Events',
    'Patient events at registration remote monitoring complete?',
  );

  const patientEventSections = rowsBySection(activeRows, 'Patient Events', 'Patient Events');
  const registrationEvent = patientEventSections.find((section) => {
    const tumour = rowInSection(section, 'Is there a tumour sample associated with this event?');
    return tumour && normalized(valueOf(tumour)) === 'yes';
  });
  if (registrationEvent) {
    const cohort = rowInSection(registrationEvent, 'Select ZERO2 cohort at time of registration');
    const postRegistration = rowInSection(
      registrationEvent,
      "Has the post-registration 'Diagnosis and Cohort Assignment' CRF been completed?",
    );
    const appropriate = rowInSection(
      registrationEvent,
      'Is the above ZERO2 cohort assignment still appropriate?',
    );
    const updatedCohort = rowInSection(registrationEvent, 'Select updated ZERO2 cohort');

    if (cohort) {
      addField(fields, mappedField('cohort_at_registration', valueOf(cohort), cohort));
      addField(
        fields,
        mappedField(
          'cohort_at_registration_verification_status',
          questionStatus(cohort),
          cohort,
        ),
      );
    }
    if (postRegistration) {
      addField(
        fields,
        mappedField('post_registration_cohort_status', valueOf(postRegistration), postRegistration),
      );
    }
    if (appropriate && normalized(valueOf(appropriate)) === 'yes' && cohort) {
      addField(
        fields,
        mappedField('confirmed_cohort', valueOf(cohort), appropriate, SourceType.DERIVED),
      );
      addField(
        fields,
        mappedField(
          'confirmed_cohort_verification_status',
          'NOT_APPLICABLE',
          appropriate,
          SourceType.DERIVED,
        ),
      );
    } else if (appropriate && normalized(valueOf(appropriate)) === 'no' && updatedCohort) {
      addField(
        fields,
        mappedField(
          'confirmed_cohort',
          valueOf(updatedCohort),
          updatedCohort,
          SourceType.DERIVED,
        ),
      );
      addField(
        fields,
        mappedField(
          'confirmed_cohort_verification_status',
          questionStatus(updatedCohort),
          updatedCohort,
          SourceType.DERIVED,
        ),
      );
    }
  }

  const centralReviewSections = rowsBySection(
    activeRows,
    'Confirmation of Diagnosis and Risk - Entered by Oncologist',
    'Confirmation of Diagnosis and Risk - entered by Oncologist',
  );
  const centralReviewCohort = centralReviewSections
    .map((section) => rowInSection(section, 'ZERO2 Cohort'))
    .find(Boolean);
  if (centralReviewCohort) {
    addField(
      fields,
      mappedField('central_review_cohort', valueOf(centralReviewCohort), centralReviewCohort),
    );
  }

  const diagnosisVisitRow = activeRows.find((row) =>
    normalized(row?.['Visit/Event Title']).startsWith('confirmation of diagnosis and risk'),
  );
  const diagnosisVisitVisible = Boolean(diagnosisVisitRow);
  addField(
    fields,
    mappedField(
      'diagnosis_visit_visible',
      diagnosisVisitVisible,
      diagnosisVisitRow,
      SourceType.DERIVED,
    ),
  );

  const sampleSections = rowsBySection(activeRows, 'Sample Submission', 'Sample Submission');
  for (const [purpose, dateKey, verificationKey] of [
    ['tumour', 'tumour_collection_date', 'tumour_link_verification_status'],
    ['germline', 'germline_collection_date', 'germline_link_verification_status'],
  ] as const) {
    const section = sampleSections.find((candidate) => {
      const purposeRow = rowInSection(candidate, 'Specimen purpose');
      return purposeRow && normalized(valueOf(purposeRow)) === purpose;
    });
    if (!section) continue;
    const collectionDate = rowInSection(section, 'Collection date');
    const link = rowInSection(section, 'Link appropriate event');
    if (collectionDate) {
      addField(fields, mappedField(dateKey, valueOf(collectionDate), collectionDate));
    }
    if (link) {
      addField(fields, mappedField(verificationKey, questionStatus(link), link));
    }
  }

  addDirectField(
    fields,
    activeRows,
    'final_sample_received_date',
    'Sample Submission',
    'NCC Enrolment Sample Tracking',
    'Date final sample received for sequencing at CCI',
  );
  addDirectField(
    fields,
    activeRows,
    'sample_comments',
    'Sample Submission',
    'NCC Enrolment Sample Tracking',
    'Sample Comments',
  );
  addDirectField(
    fields,
    activeRows,
    'essential_documents_status',
    'Sample Submission',
    'NCC Enrolment Sample Tracking',
    'Essential documents received',
  );
  addDirectField(
    fields,
    activeRows,
    'gps_monitoring_status',
    'Germline and Psychosocial',
    'Germline and Psychosocial Notes',
    'G&PS remote monitoring complete?',
  );
  addDirectField(
    fields,
    activeRows,
    'ncc_comments',
    'Sample Submission',
    'NCC Enrolment Sample Tracking',
    'Central review comments',
  );
  addDirectField(
    fields,
    activeRows,
    'sample_submission_status',
    'Sample Submission',
    'NCC Enrolment Sample Tracking',
    'Sent for central review',
  );

  return [...fields.values()].sort(
    (left, right) => left.displayOrder - right.displayOrder || left.key.localeCompare(right.key),
  );
}

function statusToken(value: unknown): string {
  if (value === true) return 'true';
  if (value === false) return 'false';
  return normalized(value);
}

function sydneyDateKey(value: Date): string {
  const parts = new Intl.DateTimeFormat('en-AU', {
    timeZone: STAGE1_BUSINESS_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(value);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((item) => item.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

export function deriveStage1DueDate(registrationDate?: Date | null): Date | null {
  if (!registrationDate || Number.isNaN(registrationDate.getTime())) return null;
  return new Date(
    Date.UTC(
      registrationDate.getUTCFullYear(),
      registrationDate.getUTCMonth(),
      registrationDate.getUTCDate() + STAGE1_DUE_DATE_OFFSET_DAYS,
    ),
  );
}

function classifyValue(
  definition: Stage1FieldDefinition,
  value: unknown,
): Stage1FieldStatus {
  if (value === undefined || value === null || value === '') return 'MISSING';
  const token = statusToken(value);
  if (
    ['n/a', 'na', 'not applicable', 'not_applicable', 'flag: not applicable'].includes(token)
  ) {
    return 'NOT_APPLICABLE';
  }
  if (definition.classification === 'INFORMATIONAL') return 'COMPLETE';
  if (definition.classification === 'POSITIVE_BOOLEAN') {
    return ['true', 'yes', 'y', '1'].includes(token) ? 'COMPLETE' : 'PENDING';
  }
  if (definition.classification === 'OPTIONAL') return 'COMPLETE';

  if (
    ['yes', 'true', 'complete', 'completed', 'verified', 'ok', 'sent', 'received'].includes(
      token,
    )
  ) {
    return 'COMPLETE';
  }
  if (
    ['no', 'false', 'pending', 'entered', 'in progress', 'incomplete', 'not started'].includes(
      token,
    )
  ) {
    return 'PENDING';
  }
  // Unknown workflow tokens are kept visible but conservatively remain pending.
  return 'PENDING';
}

export function calculateStage1Status(input: {
  registrationDate?: Date | null;
  centralReviewDueDate?: Date | null;
  nscAssignment?: unknown;
  fieldValues: Record<string, unknown>;
  asOf?: Date;
}): Stage1StatusResult {
  const asOf = input.asOf ?? new Date();
  const registrationDate = input.registrationDate ?? null;
  const dueDate = input.centralReviewDueDate ?? deriveStage1DueDate(registrationDate);
  // Due dates are date-only clinical values. Work remains due throughout the
  // nominated day and becomes overdue on the next Sydney calendar day.
  const dueDateKey = dueDate?.toISOString().slice(0, 10) ?? null;
  const isOverdue = Boolean(dueDateKey && sydneyDateKey(asOf) > dueDateKey);
  const fieldStatuses: Record<string, Stage1FieldStatus> = {};

  const registrationState: Stage1FieldStatus = registrationDate ? 'COMPLETE' : 'MISSING';
  fieldStatuses.registration_date = registrationState;
  fieldStatuses.nsc = input.nscAssignment === undefined || input.nscAssignment === null || input.nscAssignment === ''
    ? 'MISSING'
    : 'COMPLETE';

  for (const definition of STAGE1_FIELD_DEFINITIONS.filter((item) => item.required)) {
    if (
      definition.key === 'central_review_cohort' &&
      !['true', 'yes', '1'].includes(statusToken(input.fieldValues.diagnosis_visit_visible))
    ) {
      fieldStatuses[definition.key] = 'NOT_APPLICABLE';
      continue;
    }
    fieldStatuses[definition.key] = classifyValue(
      definition,
      input.fieldValues[definition.key],
    );
  }

  if (isOverdue) {
    for (const [key, status] of Object.entries(fieldStatuses)) {
      if (status === 'MISSING' || status === 'PENDING') fieldStatuses[key] = 'OVERDUE';
    }
  }

  const statuses = Object.values(fieldStatuses);
  const missingCount = statuses.filter((status) => status === 'MISSING').length;
  const pendingCount = statuses.filter((status) => status === 'PENDING').length;
  const completeCount = statuses.filter((status) => status === 'COMPLETE').length;
  const overdueCount = statuses.filter((status) => status === 'OVERDUE').length;
  const notApplicableCount = statuses.filter(
    (status) => status === 'NOT_APPLICABLE',
  ).length;

  const statusCounts: Record<OverallStatus, number> = {
    [OverallStatus.OVERDUE]: overdueCount,
    [OverallStatus.MISSING]: missingCount,
    [OverallStatus.PENDING]: pendingCount,
    [OverallStatus.COMPLETE]: completeCount,
    [OverallStatus.NOT_APPLICABLE]: notApplicableCount,
  };
  const overallStatus = STAGE1_STATUS_PRIORITY.find(
    (candidate) => statusCounts[candidate] > 0,
  ) ?? OverallStatus.NOT_APPLICABLE;
  const trafficLight = STAGE1_TRAFFIC_LIGHT_BY_STATUS[overallStatus];

  return {
    overallStatus,
    trafficLight,
    missingCount,
    pendingCount,
    completeCount,
    overdueCount,
    notApplicableCount,
    requiredCount: statuses.length,
    dueDate,
    fieldStatuses,
  };
}
