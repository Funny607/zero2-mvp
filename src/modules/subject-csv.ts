export const SUBJECT_CSV_HEADERS = [
  'registrationDate',
  'zeroId',
  'nscAssignment',
  'site',
  'registrationMonitoringStatus',
  'mainConsentType',
  'mainConsentMonitoringStatus',
  'mainConsentDelegated',
  'germlineConsentType',
  'germlineConsentMonitoringStatus',
  'germlineConsentDelegated',
  'currentOncologistRecorded',
  'oncologistEmailRecorded',
  'patientStateRecorded',
  'patientPostcodeRecorded',
  'patientEventsMonitoringStatus',
  'cohortAtRegistration',
  'cohortAtRegistrationVerificationStatus',
  'postRegistrationCohortStatus',
  'confirmedCohort',
  'confirmedCohortVerificationStatus',
  'centralReviewCohort',
  'tumourCollectionDate',
  'tumourLinkVerificationStatus',
  'germlineCollectionDate',
  'germlineLinkVerificationStatus',
  'finalSampleReceivedDate',
  'sampleComments',
  'essentialDocumentsStatus',
  'gpsMonitoringStatus',
  'diagnosisVisitVisible',
  'nccComments',
  'centralReviewDueDate',
  'centralReviewStatus',
  'overallStatus',
  'trafficLight',
  'missingCount',
  'pendingCount',
  'completeCount',
  'overdueCount',
  'isHidden',
  'statusCalculatedAt',
  'lastSyncedAt',
  'updatedAt',
] as const;

export function csvEscape(value: unknown): string {
  let text = value === undefined || value === null ? '' : String(value);
  // Quoting alone does not stop spreadsheet applications from evaluating a
  // user-controlled comment as a formula. Prefix risky cells with an
  // apostrophe, which Excel treats as literal text.
  if (/^\s*[=+\-@]/.test(text)) text = `'${text}`;
  if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

export function buildSubjectCsv(rows: Array<Record<string, unknown>>): string {
  const lines = [SUBJECT_CSV_HEADERS.join(',')];
  for (const row of rows) {
    lines.push(SUBJECT_CSV_HEADERS.map((header) => csvEscape(row[header])).join(','));
  }
  // A UTF-8 BOM keeps names and comments readable when opened in Excel.
  return `\uFEFF${lines.join('\r\n')}`;
}
