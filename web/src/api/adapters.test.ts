import { describe, expect, it } from 'vitest';
import {
  businessDateKey,
  daysUntilBusinessDate,
  domainForField,
  fieldsFromApi,
  savedFiltersFromSidebar,
  shiftCalendarDate,
  subjectFromApi,
} from './adapters';

describe('Stage 1 Sydney business dates', () => {
  it('uses the Sydney calendar day across the UTC midnight boundary', () => {
    const dueDate = '2026-08-10T00:00:00.000Z';

    expect(daysUntilBusinessDate(
      dueDate,
      new Date('2026-08-09T14:30:00.000Z'),
    )).toBe(0);
    expect(daysUntilBusinessDate(
      dueDate,
      new Date('2026-08-10T14:30:00.000Z'),
    )).toBe(-1);
  });

  it('produces stable business-date keys and calendar shifts', () => {
    expect(businessDateKey(new Date('2026-08-09T14:30:00.000Z'))).toBe('2026-08-10');
    expect(shiftCalendarDate('2028-02-28', 1)).toBe('2028-02-29');
    expect(shiftCalendarDate('2028-03-01', -1)).toBe('2028-02-29');
  });
});

describe('subject API adapter', () => {
  it('uses canonical backend domain statuses and normalises central review sent', () => {
    const subject = subjectFromApi({
      id: 'subject-1',
      subjectNumber: 'TEST-SUBJECT-140',
      overallStatus: 'OVERDUE',
      centralReviewStatus: 'Yes',
      centralReviewSent: true,
      domainStatuses: {
        registration: 'COMPLETE',
        consent: 'PENDING',
        careTeam: 'MISSING',
        patientEvents: 'COMPLETE',
        cohort: 'PENDING',
        samples: 'OVERDUE',
        documents: 'COMPLETE',
        centralReview: 'COMPLETE',
      },
    });

    expect(subject.centralReviewSent).toBe(true);
    expect(subject.centralReviewStatus).toBe('Sent for central review');
    expect(subject.domainStatus).toEqual({
      registration: 'COMPLETE',
      consent: 'PENDING',
      careTeam: 'MISSING',
      patientEvents: 'COMPLETE',
      cohort: 'PENDING',
      samples: 'OVERDUE',
      documents: 'COMPLETE',
      centralReview: 'COMPLETE',
    });
  });

  it('retains the raw registration timestamp for chronological sorting', () => {
    const subject = subjectFromApi({
      id: 'subject-date',
      registrationDate: '2026-01-31T00:00:00.000Z',
    });

    expect(subject.registrationDate).toBe('31 Jan 2026');
    expect(subject.registrationDateValue).toBe('2026-01-31T00:00:00.000Z');
  });

  it('uses the central-review cohort as the current authoritative cohort', () => {
    const subject = subjectFromApi({
      id: 'subject-cohort',
      cohortAtRegistration: 'Cohort 1',
      confirmedCohort: 'Cohort 2',
      centralReviewCohort: 'Cohort 3: Primary CNS tumours',
    });

    expect(subject.cohort).toBe('Cohort 3: Primary CNS tumours');
  });

  it('falls back through confirmed and registration cohorts', () => {
    expect(subjectFromApi({
      id: 'subject-confirmed-cohort',
      cohortAtRegistration: 'Cohort 1',
      confirmedCohort: 'Cohort 2',
    }).cohort).toBe('Cohort 2');
    expect(subjectFromApi({
      id: 'subject-registration-cohort',
      cohortAtRegistration: 'Cohort 1',
    }).cohort).toBe('Cohort 1');
  });

  it('does not treat raw C1 field values or overall status as domain statuses', () => {
    const subject = subjectFromApi({
      id: 'subject-2',
      overallStatus: 'OVERDUE',
      registrationMonitoringStatus: 'Yes',
      mainConsentMonitoringStatus: 'Verified',
    });

    expect(Object.values(subject.domainStatus)).toEqual(Array(8).fill('PENDING'));
  });

  it('assigns central-review and supporting-document fields to the right domain', () => {
    expect(domainForField('sample_submission_status')).toBe('centralReview');
    expect(domainForField('ncc_comments')).toBe('centralReview');
    expect(domainForField('gps_monitoring_status')).toBe('documents');
  });

  it('renders typed boolean monitoring values as readable Yes and No labels', () => {
    const baseDetail = {
      subject: { id: 'subject-boolean' },
      fields: [
        {
          key: 'diagnosis_visit_visible',
          label: 'Confirmation of Diagnosis and Risk Visit Visible',
          valueType: 'BOOLEAN',
          value: true,
        },
        {
          key: 'current_oncologist_recorded',
          label: 'Current Oncologist Recorded',
          valueType: 'BOOLEAN',
          value: false,
        },
      ],
    };

    expect(fieldsFromApi(baseDetail).map((field) => field.value)).toEqual([
      'Yes',
      'No',
    ]);
  });
});

describe('personal saved-filter sidebar adapter', () => {
  it('reads the nested backend sidebar contract and orders default then display order', () => {
    const filters = savedFiltersFromSidebar({
      contract: {} as never,
      savedFilters: {
        profileKey: 'subject-dashboard',
        activeConfiguration: null,
        limits: { maxSavedFilters: 20 },
        data: [
          { id: 'b', profileKey: 'subject-dashboard', name: 'Later', filters: [], sortBy: 'subjectNumber', sortOrder: 'asc', isDefault: false, displayOrder: 20, revision: 1, configuration: { versionNumber: 1, checksum: 'x', isCurrent: true } },
          { id: 'a', profileKey: 'subject-dashboard', name: 'Default', filters: [], sortBy: 'subjectNumber', sortOrder: 'asc', isDefault: true, displayOrder: 90, revision: 1, configuration: { versionNumber: 1, checksum: 'x', isCurrent: true } },
          { id: 'c', profileKey: 'subject-dashboard', name: 'Earlier', filters: [], sortBy: 'subjectNumber', sortOrder: 'asc', isDefault: false, displayOrder: 10, revision: 1, configuration: { versionNumber: 1, checksum: 'x', isCurrent: true } },
        ],
      },
    });

    expect(filters.map((filter) => filter.id)).toEqual(['a', 'c', 'b']);
  });
});
