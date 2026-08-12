import { OverallStatus, TrafficLight } from '@prisma/client';
import {
  aggregateStage1DomainStatuses,
  aggregateStage1Rows,
  calculateStage1Status,
  deriveStage1DueDate,
  reduceToActiveC1Rows,
  STAGE1_FIELD_DEFINITIONS,
} from './stage1-monitoring';

let sourceRow = 1;

function row(
  visit: string,
  form: string,
  question: string,
  value: unknown,
  section: string | number = 'N/A',
  extra: Record<string, unknown> = {},
) {
  return {
    subjectNumber: 'Z08-0001',
    'Visit/Event Title': visit,
    'Visit/Event Instance': 'N/A',
    'Form Title': form,
    'Repeating Section Number': String(section),
    'Question Label': question,
    'Type of Change': 'CREATED',
    'Date & Time': '20-Mar-2026 03:28',
    Value: value,
    __sourceRowNumber: sourceRow++,
    ...extra,
  };
}

describe('Stage 1 C1 aggregation', () => {
  beforeEach(() => {
    sourceRow = 1;
  });

  it('replays removed rows instead of treating deleted sections as current', () => {
    const created = row('Patient Events', 'Patient Events', 'Example', 'old', 1);
    const removed = row('Patient Events', 'Patient Events', 'Example', 'old', 1, {
      'Type of Change': 'REMOVED',
    });
    const current = row('Patient Events', 'Patient Events', 'Example', 'new', 2);
    expect(reduceToActiveC1Rows([created, removed, current])).toEqual([current]);
  });

  it('treats the Clinical One DELETED event as a current-state removal', () => {
    const created = row('Patient Events', 'Patient Events', 'Example', 'old', 1);
    const deleted = row('Patient Events', 'Patient Events', 'Example', 'old', 1, {
      'Type of Change': 'DELETED',
    });
    expect(reduceToActiveC1Rows([created, deleted])).toEqual([]);
  });

  it('links consent monitoring fields within the selected repeating sections', () => {
    const fields = aggregateStage1Rows([
      row('Consent', 'Consent', 'Consent form', 'Withdrawal of Participation', 1),
      row('Consent', 'Consent', 'Consent form', 'ZERO2 Consent Form', 2),
      row('Consent', 'Consent', 'Remote monitoring complete?', 'Yes', 2),
      row(
        'Consent',
        'Consent',
        'Is the person who conducted the consent discussion delegated?',
        'No',
        2,
      ),
      row(
        'Consent',
        'Consent',
        'Consent form',
        'Return of Genetic Cancer Risk Results Consent Form',
        3,
      ),
      row('Consent', 'Consent', 'Remote monitoring complete?', 'Pending', 3),
      row(
        'Consent',
        'Consent',
        'Is the person who conducted the consent discussion delegated?',
        'Yes',
        3,
      ),
    ]);
    const values = Object.fromEntries(fields.map((field) => [field.key, field.value]));
    expect(values).toEqual(
      expect.objectContaining({
        main_consent_type: 'ZERO2 Consent Form',
        main_consent_monitoring_status: 'Yes',
        main_consent_delegated: 'No',
        germline_consent_type: 'Return of Genetic Cancer Risk Results Consent Form',
        germline_consent_monitoring_status: 'Pending',
        germline_consent_delegated: 'Yes',
      }),
    );
  });

  it('does not expose oncologist email, patient state, or postcode values', () => {
    const fields = aggregateStage1Rows([
      row(
        'General Patient Information Log',
        'Current hospital/clinician details',
        'Current treating oncologist',
        'Sensitive Name',
      ),
      row(
        'General Patient Information Log',
        'Current hospital/clinician details',
        'Current treating oncologist email address',
        'sensitive@example.test',
      ),
      row(
        'General Patient Information Log',
        'Patient Contact Details',
        "Patient's address at registration: State or country",
        'Sensitive State',
      ),
      row(
        'General Patient Information Log',
        'Patient Contact Details',
        "Patient's address at registration: Postcode",
        '0000',
      ),
    ]);
    const values = Object.fromEntries(fields.map((field) => [field.key, field.value]));
    expect(values.current_oncologist_recorded).toBe(true);
    expect(values.oncologist_email_recorded).toBe(true);
    expect(values.patient_state_recorded).toBe(true);
    expect(values.patient_postcode_recorded).toBe(true);
    expect(JSON.stringify(values)).not.toContain('Sensitive');
    expect(JSON.stringify(values)).not.toContain('example.test');
    expect(JSON.stringify(values)).not.toContain('0000');
  });

  it('selects the first tumour-linked event and applies confirmed cohort logic', () => {
    const fields = aggregateStage1Rows([
      row(
        'Patient Events',
        'Patient Events',
        'Is there a tumour sample associated with this event?',
        'No',
        1,
      ),
      row(
        'Patient Events',
        'Patient Events',
        'Select ZERO2 cohort at time of registration',
        'Wrong cohort',
        1,
      ),
      row(
        'Patient Events',
        'Patient Events',
        'Is there a tumour sample associated with this event?',
        'Yes',
        2,
      ),
      row(
        'Patient Events',
        'Patient Events',
        'Select ZERO2 cohort at time of registration',
        'Cohort A',
        2,
        { 'Question Status': 'Verified' },
      ),
      row(
        'Patient Events',
        'Patient Events',
        "Has the post-registration 'Diagnosis and Cohort Assignment' CRF been completed?",
        'Yes',
        2,
      ),
      row(
        'Patient Events',
        'Patient Events',
        'Is the above ZERO2 cohort assignment still appropriate?',
        'No',
        2,
      ),
      row(
        'Patient Events',
        'Patient Events',
        'Select updated ZERO2 cohort',
        'Cohort B',
        2,
        { 'Question Status': 'Entered' },
      ),
    ]);
    const values = Object.fromEntries(fields.map((field) => [field.key, field.value]));
    expect(values.cohort_at_registration).toBe('Cohort A');
    expect(values.cohort_at_registration_verification_status).toBe('Verified');
    expect(values.confirmed_cohort).toBe('Cohort B');
    expect(values.confirmed_cohort_verification_status).toBe('Entered');
  });

  it('links collection and verification status within the first specimen section', () => {
    const fields = aggregateStage1Rows([
      row('Sample Submission', 'Sample Submission', 'Specimen purpose', 'Tumour', 1),
      row('Sample Submission', 'Sample Submission', 'Collection date', '20-Mar-2026', 1),
      row('Sample Submission', 'Sample Submission', 'Link appropriate event', 'OK', 1, {
        'Question Status': 'Verified',
      }),
      row('Sample Submission', 'Sample Submission', 'Specimen purpose', 'Germline', 2),
      row('Sample Submission', 'Sample Submission', 'Collection date', '21-Mar-2026', 2),
      row('Sample Submission', 'Sample Submission', 'Link appropriate event', 'OK', 2, {
        'Question Status': 'Entered',
      }),
    ]);
    const values = Object.fromEntries(fields.map((field) => [field.key, field.value]));
    expect(values.tumour_collection_date).toBe('20-Mar-2026');
    expect(values.tumour_link_verification_status).toBe('Verified');
    expect(values.germline_collection_date).toBe('21-Mar-2026');
    expect(values.germline_link_verification_status).toBe('Entered');
  });
});

describe('Stage 1 status calculation', () => {
  it('aggregates canonical domain statuses from calculated field outcomes', () => {
    const result = aggregateStage1DomainStatuses({
      registration_date: 'COMPLETE',
      registration_monitoring_status: 'COMPLETE',
      main_consent_type: 'COMPLETE',
      main_consent_monitoring_status: 'PENDING',
      current_oncologist_recorded: 'MISSING',
      sample_submission_status: 'COMPLETE',
      nsc: 'COMPLETE',
    });

    expect(result).toEqual(expect.objectContaining({
      registration: 'COMPLETE',
      consent: 'PENDING',
      careTeam: 'MISSING',
      centralReview: 'COMPLETE',
    }));
    expect(result.documents).toBe('NOT_APPLICABLE');
  });

  it('derives the due date by UTC calendar days, including leap-day boundaries', () => {
    expect(
      deriveStage1DueDate(new Date('2028-02-20T00:00:00.000Z'))?.toISOString(),
    ).toBe('2028-03-05T00:00:00.000Z');
  });

  it('uses missing and pending states before the due date', () => {
    const result = calculateStage1Status({
      registrationDate: new Date('2026-03-20T00:00:00.000Z'),
      nscAssignment: 'MW',
      fieldValues: {
        registration_monitoring_status: 'Pending',
        diagnosis_visit_visible: false,
      },
      asOf: new Date('2026-03-21T00:00:00.000Z'),
    });
    expect(result.overallStatus).toBe(OverallStatus.MISSING);
    expect(result.trafficLight).toBe(TrafficLight.AMBER);
    expect(result.pendingCount).toBeGreaterThan(0);
    expect(result.missingCount).toBeGreaterThan(0);
    expect(result.overdueCount).toBe(0);
    expect(result.fieldStatuses.central_review_cohort).toBe('NOT_APPLICABLE');
  });

  it('turns unfinished required fields overdue after the two-week deadline', () => {
    const result = calculateStage1Status({
      registrationDate: new Date('2026-03-20T00:00:00.000Z'),
      nscAssignment: null,
      fieldValues: { diagnosis_visit_visible: false },
      asOf: new Date('2026-04-10T00:00:00.000Z'),
    });
    expect(result.overallStatus).toBe(OverallStatus.OVERDUE);
    expect(result.trafficLight).toBe(TrafficLight.RED);
    expect(result.overdueCount).toBeGreaterThan(0);
    expect(result.missingCount).toBe(0);
    expect(result.pendingCount).toBe(0);
  });

  it('keeps work due through the full Sydney due date', () => {
    const input = {
      registrationDate: new Date('2026-03-18T00:00:00.000Z'),
      centralReviewDueDate: new Date('2026-04-01T00:00:00.000Z'),
      nscAssignment: null,
      fieldValues: { diagnosis_visit_visible: false },
    };

    const duringDueDate = calculateStage1Status({
      ...input,
      asOf: new Date('2026-04-01T12:59:00.000Z'),
    });
    expect(duringDueDate.overdueCount).toBe(0);
    expect(duringDueDate.overallStatus).toBe(OverallStatus.MISSING);

    const afterDueDate = calculateStage1Status({
      ...input,
      asOf: new Date('2026-04-01T13:01:00.000Z'),
    });
    expect(afterDueDate.overdueCount).toBeGreaterThan(0);
    expect(afterDueDate.overallStatus).toBe(OverallStatus.OVERDUE);
  });

  it('returns green only when every applicable required field is complete', () => {
    const fieldValues = Object.fromEntries(
      STAGE1_FIELD_DEFINITIONS.filter((definition) => definition.required).map(
        (definition) => [
          definition.key,
          definition.classification === 'POSITIVE_BOOLEAN'
            ? true
            : definition.classification === 'STATUS'
              ? 'Verified'
              : 'Recorded value',
        ],
      ),
    );
    const result = calculateStage1Status({
      registrationDate: new Date('2026-03-20T00:00:00.000Z'),
      nscAssignment: 'MW',
      fieldValues,
      asOf: new Date('2026-03-21T00:00:00.000Z'),
    });

    expect(result.overallStatus).toBe(OverallStatus.COMPLETE);
    expect(result.trafficLight).toBe(TrafficLight.GREEN);
    expect(result.missingCount).toBe(0);
    expect(result.pendingCount).toBe(0);
    expect(result.overdueCount).toBe(0);
    expect(result.completeCount).toBe(result.requiredCount);
  });

  it('uses the projected calculated due date when deciding whether work is overdue', () => {
    const result = calculateStage1Status({
      registrationDate: new Date('2026-03-01T00:00:00.000Z'),
      centralReviewDueDate: new Date('2026-04-01T00:00:00.000Z'),
      nscAssignment: 'MW',
      fieldValues: { diagnosis_visit_visible: false },
      asOf: new Date('2026-03-20T00:00:00.000Z'),
    });

    expect(result.dueDate).toEqual(new Date('2026-04-01T00:00:00.000Z'));
    expect(result.overallStatus).toBe(OverallStatus.MISSING);
    expect(result.overdueCount).toBe(0);
  });
});
