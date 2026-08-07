export type OverallStatus =
  | 'COMPLETE'
  | 'PENDING'
  | 'MISSING'
  | 'OVERDUE'
  | 'NOT_APPLICABLE';

export type DomainKey =
  | 'registration'
  | 'consent'
  | 'careTeam'
  | 'patientEvents'
  | 'cohort'
  | 'samples'
  | 'documents'
  | 'centralReview';

export type DomainDefinition = {
  key: DomainKey;
  shortLabel: string;
  label: string;
  description: string;
};

export const clinicalDomainDefinitions: DomainDefinition[] = [
  { key: 'registration', shortLabel: 'Registration', label: 'Registration', description: 'Registration date and remote-monitoring completion.' },
  { key: 'consent', shortLabel: 'Consent', label: 'Consent', description: 'Main and germline consent forms, monitoring and delegation.' },
  { key: 'careTeam', shortLabel: 'Care details', label: 'Care team and blinded location', description: 'Presence checks only; patient location values are never displayed.' },
  { key: 'patientEvents', shortLabel: 'Events', label: 'Patient events', description: 'Registration patient-event monitoring completion.' },
  { key: 'cohort', shortLabel: 'Cohort', label: 'Cohort assignment', description: 'Registration, confirmed and central-review cohort workflow.' },
  { key: 'samples', shortLabel: 'Samples', label: 'Samples', description: 'Tumour and germline collections, links and final receipt.' },
  { key: 'documents', shortLabel: 'Documents', label: 'Documents and supporting monitoring', description: 'Essential documents and germline/psychosocial monitoring.' },
  { key: 'centralReview', shortLabel: 'Central review', label: 'Central review', description: 'NSC assignment, due date, comments and sent status.' },
];

export type Subject = {
  id: string;
  subjectNumber: string;
  clinicalOneId: string;
  screeningNumber: string;
  siteCode: string;
  registrationDate: string;
  registrationDateValue?: string | null;
  nsc: string | null;
  centralReviewDueDate: string;
  daysToDue: number;
  overallStatus: OverallStatus;
  completionPercent: number;
  lastSyncedAt: string;
  updatedAt: string;
  cohort: string;
  centralReviewStatus: string;
  centralReviewSent?: boolean;
  nextAction: string;
  isNewThisWeek: boolean;
  domainStatus: Record<DomainKey, OverallStatus>;
};

function domains(
  registration: OverallStatus,
  consent: OverallStatus,
  careTeam: OverallStatus,
  patientEvents: OverallStatus,
  cohort: OverallStatus,
  samples: OverallStatus,
  documents: OverallStatus,
  centralReview: OverallStatus,
): Record<DomainKey, OverallStatus> {
  return { registration, consent, careTeam, patientEvents, cohort, samples, documents, centralReview };
}

const synced = '05 Aug 2026, 5:42 pm AEST';

// Synthetic records shaped like the ZERO2 tracker. No attached subject value is copied here.
export const subjects: Subject[] = [
  { id: 's-001', subjectNumber: 'Z08-00127', clinicalOneId: 'C1-DEID-127', screeningNumber: 'Z08-SCR-0142', siteCode: 'Z08', registrationDate: '17 Jul 2026', nsc: 'SB', centralReviewDueDate: '31 Jul 2026', daysToDue: -5, overallStatus: 'COMPLETE', completionPercent: 100, lastSyncedAt: synced, updatedAt: synced, cohort: 'Cohort 2', centralReviewStatus: 'Sent for central review', nextAction: 'No outstanding action', isNewThisWeek: false, domainStatus: domains('COMPLETE', 'COMPLETE', 'COMPLETE', 'COMPLETE', 'COMPLETE', 'COMPLETE', 'COMPLETE', 'COMPLETE') },
  { id: 's-002', subjectNumber: 'Z08-00128', clinicalOneId: 'C1-DEID-128', screeningNumber: 'Z08-SCR-0145', siteCode: 'Z08', registrationDate: '23 Jul 2026', nsc: 'MW', centralReviewDueDate: '06 Aug 2026', daysToDue: 1, overallStatus: 'PENDING', completionPercent: 78, lastSyncedAt: synced, updatedAt: '05 Aug 2026, 5:38 pm AEST', cohort: 'Cohort 4', centralReviewStatus: 'Not sent', nextAction: 'Record final sample receipt at CCI', isNewThisWeek: false, domainStatus: domains('COMPLETE', 'COMPLETE', 'COMPLETE', 'COMPLETE', 'PENDING', 'MISSING', 'PENDING', 'PENDING') },
  { id: 's-003', subjectNumber: 'Z04-00063', clinicalOneId: 'C1-DEID-063', screeningNumber: 'Z04-SCR-0071', siteCode: 'Z04', registrationDate: '08 Jul 2026', nsc: 'SB', centralReviewDueDate: '22 Jul 2026', daysToDue: -14, overallStatus: 'OVERDUE', completionPercent: 61, lastSyncedAt: synced, updatedAt: '05 Aug 2026, 5:31 pm AEST', cohort: 'Cohort 1', centralReviewStatus: 'Items outstanding', nextAction: 'Verify tumour-sample event link', isNewThisWeek: false, domainStatus: domains('COMPLETE', 'COMPLETE', 'COMPLETE', 'PENDING', 'MISSING', 'OVERDUE', 'MISSING', 'OVERDUE') },
  { id: 's-004', subjectNumber: 'Z11-00042', clinicalOneId: 'C1-DEID-042', screeningNumber: 'Z11-SCR-0048', siteCode: 'Z11', registrationDate: '29 Jul 2026', nsc: null, centralReviewDueDate: '12 Aug 2026', daysToDue: 7, overallStatus: 'MISSING', completionPercent: 43, lastSyncedAt: synced, updatedAt: '05 Aug 2026, 5:24 pm AEST', cohort: 'Awaiting assignment', centralReviewStatus: 'Not sent', nextAction: 'Assign NSC and review missing consent data', isNewThisWeek: true, domainStatus: domains('COMPLETE', 'MISSING', 'MISSING', 'PENDING', 'MISSING', 'MISSING', 'MISSING', 'MISSING') },
  { id: 's-005', subjectNumber: 'Z03-00091', clinicalOneId: 'C1-DEID-091', screeningNumber: 'Z03-SCR-0104', siteCode: 'Z03', registrationDate: '12 Jul 2026', nsc: 'KT', centralReviewDueDate: '26 Jul 2026', daysToDue: -10, overallStatus: 'COMPLETE', completionPercent: 100, lastSyncedAt: synced, updatedAt: '05 Aug 2026, 5:18 pm AEST', cohort: 'Cohort 3', centralReviewStatus: 'Sent for central review', nextAction: 'No outstanding action', isNewThisWeek: false, domainStatus: domains('COMPLETE', 'COMPLETE', 'COMPLETE', 'COMPLETE', 'COMPLETE', 'COMPLETE', 'COMPLETE', 'COMPLETE') },
  { id: 's-006', subjectNumber: 'Z11-00043', clinicalOneId: 'C1-DEID-043', screeningNumber: 'Z11-SCR-0049', siteCode: 'Z11', registrationDate: '25 Jul 2026', nsc: 'MW', centralReviewDueDate: '08 Aug 2026', daysToDue: 3, overallStatus: 'PENDING', completionPercent: 84, lastSyncedAt: synced, updatedAt: '05 Aug 2026, 4:57 pm AEST', cohort: 'Cohort 5', centralReviewStatus: 'Not sent', nextAction: 'Verify updated cohort assignment', isNewThisWeek: false, domainStatus: domains('COMPLETE', 'COMPLETE', 'COMPLETE', 'COMPLETE', 'PENDING', 'COMPLETE', 'PENDING', 'PENDING') },
  { id: 's-007', subjectNumber: 'Z06-00078', clinicalOneId: 'C1-DEID-078', screeningNumber: 'Z06-SCR-0084', siteCode: 'Z06', registrationDate: '03 Jul 2026', nsc: 'KT', centralReviewDueDate: '17 Jul 2026', daysToDue: -19, overallStatus: 'OVERDUE', completionPercent: 67, lastSyncedAt: synced, updatedAt: '05 Aug 2026, 4:41 pm AEST', cohort: 'Cohort 2', centralReviewStatus: 'Not sent', nextAction: 'Complete essential-document receipt', isNewThisWeek: false, domainStatus: domains('COMPLETE', 'COMPLETE', 'COMPLETE', 'COMPLETE', 'COMPLETE', 'PENDING', 'OVERDUE', 'OVERDUE') },
  { id: 's-008', subjectNumber: 'Z03-00092', clinicalOneId: 'C1-DEID-092', screeningNumber: 'Z03-SCR-0106', siteCode: 'Z03', registrationDate: '20 Jul 2026', nsc: 'SB', centralReviewDueDate: '03 Aug 2026', daysToDue: -2, overallStatus: 'COMPLETE', completionPercent: 100, lastSyncedAt: synced, updatedAt: '05 Aug 2026, 4:32 pm AEST', cohort: 'Cohort 1', centralReviewStatus: 'Sent for central review', nextAction: 'No outstanding action', isNewThisWeek: false, domainStatus: domains('COMPLETE', 'COMPLETE', 'COMPLETE', 'COMPLETE', 'COMPLETE', 'COMPLETE', 'COMPLETE', 'COMPLETE') },
  { id: 's-009', subjectNumber: 'Z04-00064', clinicalOneId: 'C1-DEID-064', screeningNumber: 'Z04-SCR-0074', siteCode: 'Z04', registrationDate: '31 Jul 2026', nsc: null, centralReviewDueDate: '14 Aug 2026', daysToDue: 9, overallStatus: 'MISSING', completionPercent: 38, lastSyncedAt: synced, updatedAt: '05 Aug 2026, 4:20 pm AEST', cohort: 'Awaiting assignment', centralReviewStatus: 'Not sent', nextAction: 'Assign NSC and complete care-team details', isNewThisWeek: true, domainStatus: domains('PENDING', 'PENDING', 'MISSING', 'MISSING', 'MISSING', 'MISSING', 'MISSING', 'MISSING') },
  { id: 's-010', subjectNumber: 'Z06-00079', clinicalOneId: 'C1-DEID-079', screeningNumber: 'Z06-SCR-0087', siteCode: 'Z06', registrationDate: '27 Jul 2026', nsc: 'MW', centralReviewDueDate: '10 Aug 2026', daysToDue: 5, overallStatus: 'PENDING', completionPercent: 88, lastSyncedAt: synced, updatedAt: '05 Aug 2026, 3:58 pm AEST', cohort: 'Cohort 4', centralReviewStatus: 'Not sent', nextAction: 'Complete germline and psychosocial monitoring', isNewThisWeek: false, domainStatus: domains('COMPLETE', 'COMPLETE', 'COMPLETE', 'COMPLETE', 'COMPLETE', 'COMPLETE', 'PENDING', 'PENDING') },
  { id: 's-011', subjectNumber: 'Z04-00065', clinicalOneId: 'C1-DEID-065', screeningNumber: 'Z04-SCR-0076', siteCode: 'Z04', registrationDate: '15 Jul 2026', nsc: 'KT', centralReviewDueDate: '29 Jul 2026', daysToDue: -7, overallStatus: 'COMPLETE', completionPercent: 100, lastSyncedAt: synced, updatedAt: '05 Aug 2026, 3:43 pm AEST', cohort: 'Cohort 5', centralReviewStatus: 'Sent for central review', nextAction: 'No outstanding action', isNewThisWeek: false, domainStatus: domains('COMPLETE', 'COMPLETE', 'COMPLETE', 'COMPLETE', 'COMPLETE', 'COMPLETE', 'COMPLETE', 'COMPLETE') },
  { id: 's-012', subjectNumber: 'Z11-00044', clinicalOneId: 'C1-DEID-044', screeningNumber: 'Z11-SCR-0051', siteCode: 'Z11', registrationDate: '02 Aug 2026', nsc: 'SB', centralReviewDueDate: '16 Aug 2026', daysToDue: 11, overallStatus: 'PENDING', completionPercent: 52, lastSyncedAt: synced, updatedAt: '05 Aug 2026, 3:30 pm AEST', cohort: 'Cohort 2', centralReviewStatus: 'Not sent', nextAction: 'Complete registration remote monitoring', isNewThisWeek: true, domainStatus: domains('PENDING', 'PENDING', 'COMPLETE', 'PENDING', 'PENDING', 'MISSING', 'PENDING', 'PENDING') },
];

export type FieldOrigin = 'Clinical One' | 'Dashboard' | 'Calculated';

export type ClinicalField = {
  key: string;
  domain: DomainKey;
  label: string;
  value: string;
  origin: FieldOrigin;
  status: OverallStatus;
  sourcePath: string;
  sourceUpdatedAt: string;
  rule?: string;
  blinded?: boolean;
};

function valueFor(status: OverallStatus, complete: string, pending = 'In progress', missing = 'Not recorded') {
  if (status === 'COMPLETE') return complete;
  if (status === 'PENDING') return pending;
  if (status === 'OVERDUE') return 'Outstanding — overdue';
  if (status === 'NOT_APPLICABLE') return 'Not applicable';
  return missing;
}

export function clinicalMonitoringFields(subject: Subject): ClinicalField[] {
  const d = subject.domainStatus;
  const sourceUpdatedAt = subject.lastSyncedAt;
  const mainConsent = subject.cohort === 'Cohort 3'
    ? 'ZERO2 Consent Form – Histiocytic Disorders'
    : subject.cohort === 'Cohort 5'
      ? 'ZERO2 Consent Form – Vascular Anomalies'
      : 'ZERO2 Consent Form';
  const consentTypeStatus: OverallStatus = d.consent === 'MISSING' ? 'MISSING' : 'COMPLETE';
  const cohortBaseStatus: OverallStatus = d.cohort === 'MISSING' ? 'MISSING' : 'COMPLETE';
  const sampleBaseStatus: OverallStatus = d.samples === 'MISSING' || d.samples === 'OVERDUE' ? 'MISSING' : 'COMPLETE';
  const changedCohort = subject.id === 's-006';
  const diagnosisTriggered = subject.id !== 's-001' && subject.id !== 's-005';

  const field = (
    key: string,
    domain: DomainKey,
    label: string,
    value: string,
    status: OverallStatus,
    sourcePath: string,
    origin: FieldOrigin = 'Clinical One',
    extra: Pick<ClinicalField, 'rule' | 'blinded'> = {},
  ): ClinicalField => ({ key, domain, label, value, status, sourcePath, origin, sourceUpdatedAt, ...extra });

  return [
    field('registration_date', 'registration', 'Registration date', subject.registrationDate, 'COMPLETE', 'Registration › Patient Demographics › Last name creation timestamp', 'Clinical One', { rule: 'Earliest CREATED transaction date and time.' }),
    field('registration_monitoring_status', 'registration', 'Registration visit remote monitoring complete?', valueFor(d.registration, 'Complete'), d.registration, 'Registration › Patient Demographics › Remote monitoring complete?'),

    field('main_consent_type', 'consent', 'Main consent form', valueFor(consentTypeStatus, mainConsent, mainConsent), consentTypeStatus, 'Consent › Consent › Consent form', 'Clinical One', { rule: 'First qualifying repeating consent row.' }),
    field('main_consent_monitoring_status', 'consent', 'Main consent remote monitoring complete?', valueFor(d.consent, 'Complete'), d.consent, 'Consent › Consent › Remote monitoring complete?'),
    field('main_consent_delegated', 'consent', 'Main consent discussion delegated?', valueFor(d.consent, 'Yes'), d.consent, 'Consent › Consent › Person conducting discussion delegated?'),
    field('germline_consent_type', 'consent', 'Germline consent form', valueFor(consentTypeStatus, 'Return of Genetic Cancer Risk Results Consent Form'), consentTypeStatus, 'Consent › Consent › Consent form', 'Clinical One', { rule: 'First matching germline-consent repeating row.' }),
    field('germline_consent_monitoring_status', 'consent', 'Germline consent remote monitoring complete?', valueFor(d.consent, 'Complete'), d.consent, 'Consent › Consent › Remote monitoring complete?'),
    field('germline_consent_delegated', 'consent', 'Germline consent discussion delegated?', valueFor(d.consent, 'Yes'), d.consent, 'Consent › Consent › Person conducting discussion delegated?'),

    field('current_oncologist_recorded', 'careTeam', 'Current treating oncologist recorded?', valueFor(d.careTeam, 'Recorded — value hidden'), d.careTeam, 'General Patient Information Log › Current hospital/clinician details › Current treating oncologist', 'Clinical One', { blinded: true }),
    field('oncologist_email_recorded', 'careTeam', 'Treating oncologist email recorded?', valueFor(d.careTeam, 'Recorded — value hidden'), d.careTeam, 'General Patient Information Log › Current hospital/clinician details › Oncologist email', 'Clinical One', { blinded: true }),
    field('patient_state_recorded', 'careTeam', 'State or country recorded?', valueFor(d.careTeam, 'Recorded — value hidden'), d.careTeam, 'General Patient Information Log › Patient Contact Details › State or country', 'Clinical One', { blinded: true }),
    field('patient_postcode_recorded', 'careTeam', 'Postcode recorded?', valueFor(d.careTeam, 'Recorded — value hidden'), d.careTeam, 'General Patient Information Log › Patient Contact Details › Postcode', 'Clinical One', { blinded: true }),

    field('patient_events_monitoring_status', 'patientEvents', 'Patient events at registration remote monitoring complete?', valueFor(d.patientEvents, 'Complete'), d.patientEvents, 'Patient Events › NCC Remote Monitoring Status Patient Events › Registration monitoring'),

    field('cohort_at_registration', 'cohort', 'Cohort at registration', valueFor(cohortBaseStatus, subject.cohort), cohortBaseStatus, 'Patient Events › Patient Events › ZERO2 cohort at registration', 'Clinical One', { rule: 'Uses the event row where a tumour sample is associated.' }),
    field('cohort_at_registration_verification_status', 'cohort', 'Registration cohort verification status', valueFor(d.cohort, 'Verified', 'Entered'), d.cohort, 'Patient Events › Patient Events › ZERO2 cohort item status'),
    field('post_registration_cohort_status', 'cohort', 'Post-registration cohort CRF status', valueFor(d.cohort, changedCohort ? 'Complete' : 'Not required', 'Required — not complete'), changedCohort ? d.cohort : d.cohort === 'COMPLETE' ? 'NOT_APPLICABLE' : d.cohort, 'Patient Events › Patient Events › Post-registration Diagnosis and Cohort Assignment completed?'),
    field('confirmed_cohort', 'cohort', 'Confirmed cohort', valueFor(d.cohort, changedCohort ? 'Cohort 4' : subject.cohort, 'Awaiting cohort confirmation'), d.cohort, 'Patient Events › Patient Events › Cohort still appropriate / Updated cohort', 'Calculated', { rule: 'If the registration cohort remains appropriate, reuse it; otherwise use the updated cohort.' }),
    field('confirmed_cohort_verification_status', 'cohort', 'Confirmed cohort verification status', d.cohort === 'COMPLETE' && !changedCohort ? 'Not required — same as registration' : valueFor(d.cohort, 'Verified', 'Entered'), d.cohort === 'COMPLETE' && !changedCohort ? 'NOT_APPLICABLE' : d.cohort, 'Patient Events › Patient Events › Confirmed cohort item status'),
    field('central_review_cohort', 'cohort', 'Cohort determined at central review', subject.centralReviewStatus === 'Sent for central review' ? (changedCohort ? 'Cohort 4' : subject.cohort) : 'Awaiting central review', subject.centralReviewStatus === 'Sent for central review' ? 'COMPLETE' : d.cohort, 'Confirmation of Diagnosis and Risk › Oncologist form › ZERO2 Cohort', 'Clinical One', { rule: 'First applicable form row.' }),
    field('diagnosis_visit_visible', 'cohort', 'Confirmation of Diagnosis and Risk visit', diagnosisTriggered ? 'Triggered and visible' : 'Not triggered', diagnosisTriggered ? (d.cohort === 'MISSING' ? 'MISSING' : 'COMPLETE') : 'NOT_APPLICABLE', 'Confirmation of Diagnosis and Risk event', 'Clinical One', { rule: 'Presence check; only shown when the event is triggered.' }),

    field('tumour_collection_date', 'samples', 'Tumour collection date', valueFor(sampleBaseStatus, '24 Jul 2026'), sampleBaseStatus, 'Sample Submission › Sample Submission › Collection date', 'Clinical One', { rule: 'First repeating row where specimen purpose is Tumour.' }),
    field('tumour_link_verification_status', 'samples', 'Tumour sample link verification status', valueFor(d.samples, 'Verified', 'Entered'), d.samples, 'Sample Submission › Sample Submission › Link appropriate event item status'),
    field('germline_collection_date', 'samples', 'Germline collection date', valueFor(d.samples, '25 Jul 2026', 'Awaiting collection date'), d.samples, 'Sample Submission › Sample Submission › Collection date', 'Clinical One', { rule: 'First repeating row where specimen purpose is Germline.' }),
    field('germline_link_verification_status', 'samples', 'Germline sample link verification status', valueFor(d.samples, 'Verified', 'Entered'), d.samples, 'Sample Submission › Sample Submission › Link appropriate event item status'),
    field('final_sample_received_date', 'samples', 'Date final sample received at CCI', valueFor(d.samples, '28 Jul 2026', 'Awaiting receipt'), d.samples, 'Sample Submission › NCC Enrolment Sample Tracking › Final sample received date'),
    field('sample_comments', 'samples', 'Sample comments', d.samples === 'COMPLETE' ? 'No outstanding sample actions' : 'Site clarification requested', d.samples === 'COMPLETE' ? 'COMPLETE' : d.samples, 'Sample Submission › NCC Enrolment Sample Tracking › Sample Comments'),

    field('essential_documents_status', 'documents', 'Essential documents received', valueFor(d.documents, 'Complete', 'Partially received'), d.documents, 'Sample Submission › NCC Enrolment Sample Tracking › Essential documents received'),
    field('gps_monitoring_status', 'documents', 'Germline and psychosocial remote monitoring complete?', valueFor(d.documents, 'Complete'), d.documents, 'Germline and Psychosocial › Germline and Psychosocial Notes › G&PS remote monitoring complete?'),

    field('nsc', 'centralReview', 'NSC assignment', subject.nsc ?? 'Not assigned', subject.nsc ? 'COMPLETE' : 'MISSING', 'ZERO2 dashboard', 'Dashboard', { rule: 'The only clinical monitoring value maintained in this dashboard.' }),
    field('central_review_due_date', 'centralReview', 'Central review due date', subject.centralReviewDueDate, subject.overallStatus === 'OVERDUE' ? 'OVERDUE' : 'COMPLETE', 'Registration date + 14 calendar days', 'Calculated', { rule: 'Calculated automatically. No manual override.' }),
    field('ncc_comments', 'centralReview', 'Central review comments', subject.centralReviewStatus === 'Sent for central review' ? 'Central review submission recorded' : 'Outstanding items remain in Clinical One', d.centralReview, 'Sample Submission › NCC Enrolment Sample Tracking › Central review comments'),
    field('sample_submission_status', 'centralReview', 'Sent for central review', subject.centralReviewStatus, d.centralReview, 'Sample Submission › NCC Enrolment Sample Tracking › Sent for central review'),
  ];
}

export const clinicalSections = [
  { key: 'registration', label: 'Registration', description: 'Registration date and visit monitoring.', fieldKeys: ['registration_date', 'registration_monitoring_status'] },
  { key: 'consent', label: 'Consent', description: 'Main and germline consent repeats are evaluated separately.', fieldKeys: ['main_consent_type', 'main_consent_monitoring_status', 'main_consent_delegated', 'germline_consent_type', 'germline_consent_monitoring_status', 'germline_consent_delegated'] },
  { key: 'care', label: 'Care team and blinded location', description: 'Presence is monitored without displaying personal location or contact values.', fieldKeys: ['current_oncologist_recorded', 'oncologist_email_recorded', 'patient_state_recorded', 'patient_postcode_recorded'] },
  { key: 'cohort', label: 'Patient events and cohort', description: 'Registration, confirmed and central-review cohort logic.', fieldKeys: ['patient_events_monitoring_status', 'cohort_at_registration', 'cohort_at_registration_verification_status', 'post_registration_cohort_status', 'confirmed_cohort', 'confirmed_cohort_verification_status', 'central_review_cohort', 'diagnosis_visit_visible'] },
  { key: 'samples', label: 'Samples and documents', description: 'Sample collection, linking, receipt and supporting monitoring.', fieldKeys: ['tumour_collection_date', 'tumour_link_verification_status', 'germline_collection_date', 'germline_link_verification_status', 'final_sample_received_date', 'sample_comments', 'essential_documents_status', 'gps_monitoring_status'] },
  { key: 'review', label: 'Central review', description: 'Assignment, due date and Clinical One review state.', fieldKeys: ['nsc', 'central_review_due_date', 'ncc_comments', 'sample_submission_status'] },
] as const;

export const auditEvents = [
  { id: 'a-001', action: 'Clinical monitoring data refreshed', actor: 'Clinical One sync', entity: 'Z08-00127', createdAt: synced, detail: 'Three mapped monitoring values changed.' },
  { id: 'a-002', action: 'NSC assignment updated', actor: 'Dashboard administrator', entity: 'Z11-00042', createdAt: '05 Aug 2026, 4:58 pm AEST', detail: 'Assignment changed from not assigned to SB.' },
  { id: 'a-003', action: 'Monitoring status recalculated', actor: 'System', entity: '12 subjects', createdAt: '05 Aug 2026, 4:45 pm AEST', detail: 'Due dates and attention queues were recalculated.' },
  { id: 'a-004', action: 'Sample status refreshed', actor: 'Clinical One sync', entity: 'Z04-00063', createdAt: '05 Aug 2026, 3:42 pm AEST', detail: 'Sample-link verification state changed.' },
  { id: 'a-005', action: 'Scheduled synchronisation completed', actor: 'Clinical One sync', entity: 'ZERO2', createdAt: '05 Aug 2026, 2:42 pm AEST', detail: 'Twelve subject records were processed successfully.' },
] as const;

export const systemChecks = [
  { name: 'Application', detail: 'Monitoring workspace available', status: 'Operational', checked: 'Just now' },
  { name: 'Clinical One connection', detail: 'Last approved request completed', status: 'Operational', checked: '4 minutes ago' },
  { name: 'Data freshness', detail: 'Latest mapped values within expected interval', status: 'Operational', checked: '4 minutes ago' },
  { name: 'Mapping contract', detail: '30 mapped Clinical One outputs available', status: 'Operational', checked: '4 minutes ago' },
  { name: 'Audit recording', detail: 'Recent activity recorded', status: 'Operational', checked: '1 minute ago' },
  { name: 'Background processing', detail: 'Import, sync and calculation workers available', status: 'Operational', checked: 'Just now' },
] as const;

export type ImportBatch = {
  id: string;
  fileName: string;
  status: 'PENDING' | 'RUNNING' | 'SUCCESS' | 'PARTIAL_SUCCESS' | 'FAILED' | 'CANCELLED';
  totalRows: number;
  insertedRows: number;
  updatedRows: number;
  failedRows: number;
  processedRows: number;
  startedAt: string;
  finishedAt: string | null;
  jobId?: string;
  errorSummary?: string;
};

export const importBatches: ImportBatch[] = [
  { id: 'IMP-20260805-017', fileName: 'ZERO2_Subject_Data_20260805_1700.csv', status: 'SUCCESS', totalRows: 428, insertedRows: 2, updatedRows: 37, failedRows: 0, processedRows: 428, startedAt: '05 Aug 2026, 5:03 pm AEST', finishedAt: '05 Aug 2026, 5:05 pm AEST' },
  { id: 'IMP-20260805-016', fileName: 'ZERO2_Subject_Data_20260805_1300.csv', status: 'PARTIAL_SUCCESS', totalRows: 426, insertedRows: 1, updatedRows: 18, failedRows: 2, processedRows: 426, startedAt: '05 Aug 2026, 1:02 pm AEST', finishedAt: '05 Aug 2026, 1:05 pm AEST', errorSummary: 'Two rows were not imported because Subject Number was missing.' },
  { id: 'IMP-20260805-015', fileName: 'ZERO2_Subject_Data_20260805_0900.csv', status: 'SUCCESS', totalRows: 425, insertedRows: 0, updatedRows: 11, failedRows: 0, processedRows: 425, startedAt: '05 Aug 2026, 9:02 am AEST', finishedAt: '05 Aug 2026, 9:04 am AEST' },
  { id: 'IMP-20260804-014', fileName: 'ZERO2_Subject_Data_20260804_1700.csv', status: 'FAILED', totalRows: 0, insertedRows: 0, updatedRows: 0, failedRows: 1, processedRows: 0, startedAt: '04 Aug 2026, 5:01 pm AEST', finishedAt: '04 Aug 2026, 5:01 pm AEST', errorSummary: 'The required Subject Number header could not be identified.' },
];

export type BackgroundJob = {
  id: string;
  label: string;
  type: 'IMPORT_CSV' | 'RECALCULATE_STATUS' | 'C1_INCREMENTAL_SYNC';
  status: 'PENDING' | 'RUNNING' | 'RETRY_WAIT' | 'SUCCESS' | 'PARTIAL_SUCCESS' | 'FAILED' | 'CANCELLED';
  progressProcessed: number;
  progressTotal: number;
  attemptCount: number;
  maxAttempts: number;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  heartbeatAt: string | null;
  lastError?: string;
  attempts: Array<{ number: number; status: string; worker: string; startedAt: string; error?: string }>;
};

export const backgroundJobs: BackgroundJob[] = [
  { id: 'JOB-9C217B40', label: 'Clinical One scheduled refresh', type: 'C1_INCREMENTAL_SYNC', status: 'SUCCESS', progressProcessed: 12, progressTotal: 12, attemptCount: 1, maxAttempts: 3, createdAt: '05 Aug 2026, 4:41 pm AEST', startedAt: '05 Aug 2026, 4:41 pm AEST', finishedAt: '05 Aug 2026, 4:42 pm AEST', heartbeatAt: '05 Aug 2026, 4:42 pm AEST', attempts: [{ number: 1, status: 'SUCCESS', worker: 'worker-01', startedAt: '05 Aug 2026, 4:41 pm AEST' }] },
  { id: 'JOB-4F16A8D2', label: 'ZERO2_Subject_Data_20260805_1700.csv', type: 'IMPORT_CSV', status: 'SUCCESS', progressProcessed: 428, progressTotal: 428, attemptCount: 1, maxAttempts: 3, createdAt: '05 Aug 2026, 5:03 pm AEST', startedAt: '05 Aug 2026, 5:03 pm AEST', finishedAt: '05 Aug 2026, 5:05 pm AEST', heartbeatAt: '05 Aug 2026, 5:05 pm AEST', attempts: [{ number: 1, status: 'SUCCESS', worker: 'worker-01', startedAt: '05 Aug 2026, 5:03 pm AEST' }] },
  { id: 'JOB-B328E1F7', label: 'Clinical monitoring recalculation', type: 'RECALCULATE_STATUS', status: 'SUCCESS', progressProcessed: 428, progressTotal: 428, attemptCount: 1, maxAttempts: 3, createdAt: '05 Aug 2026, 5:05 pm AEST', startedAt: '05 Aug 2026, 5:05 pm AEST', finishedAt: '05 Aug 2026, 5:06 pm AEST', heartbeatAt: '05 Aug 2026, 5:06 pm AEST', attempts: [{ number: 1, status: 'SUCCESS', worker: 'worker-02', startedAt: '05 Aug 2026, 5:05 pm AEST' }] },
  { id: 'JOB-E18F6C93', label: 'ZERO2_Subject_Data_20260804_1700.csv', type: 'IMPORT_CSV', status: 'FAILED', progressProcessed: 0, progressTotal: 1, attemptCount: 3, maxAttempts: 3, createdAt: '04 Aug 2026, 5:01 pm AEST', startedAt: '04 Aug 2026, 5:01 pm AEST', finishedAt: '04 Aug 2026, 5:04 pm AEST', heartbeatAt: '04 Aug 2026, 5:04 pm AEST', lastError: 'Required Subject Number header not found.', attempts: [{ number: 1, status: 'FAILED', worker: 'worker-01', startedAt: '04 Aug 2026, 5:01 pm AEST', error: 'Header validation failed.' }, { number: 2, status: 'FAILED', worker: 'worker-02', startedAt: '04 Aug 2026, 5:02 pm AEST', error: 'Header validation failed.' }, { number: 3, status: 'FAILED', worker: 'worker-01', startedAt: '04 Aug 2026, 5:03 pm AEST', error: 'Header validation failed.' }] },
];
