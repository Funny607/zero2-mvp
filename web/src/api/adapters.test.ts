import { describe, expect, it } from 'vitest';
import { domainForField, savedFiltersFromSidebar, subjectFromApi } from './adapters';

describe('subject API adapter', () => {
  it('uses canonical backend domain statuses and normalises central review sent', () => {
    const subject = subjectFromApi({
      id: 'subject-1',
      subjectNumber: 'Z08-0140',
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
