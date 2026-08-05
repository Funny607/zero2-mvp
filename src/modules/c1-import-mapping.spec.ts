import { FileType } from '@prisma/client';
import {
  parseDateOnlyValue,
  parseDateValue,
  parseImportDateValue,
} from '../common/utils/value.util';
import {
  computeSourceRowHash,
  extractNscAssignment,
  extractRegistrationDateValue,
  extractSiteIdentity,
  extractSubjectIdentity,
  mapC1MonitoringFields,
} from './c1-import-mapping';
import { parseImportRows } from './import-file.parser';

describe('C1 import mapping', () => {
  it('maps only the approved central review comments field', () => {
    const valid = mapC1MonitoringFields({
      'Visit/Event Title': 'Sample Submission',
      'Form Title': 'NCC Enrolment Sample Tracking',
      'Question Label': 'Central review comments',
      Value: 'Approved comment',
    });
    expect(valid).toEqual([
      expect.objectContaining({ key: 'ncc_comments', value: 'Approved comment' }),
    ]);

    for (const label of [
      'Notes',
      'Histological subtype, immunophenotype, molecular subtype or comments if applicable',
      'If the patient has derived a clinical benefit, provide additional comments',
    ]) {
      expect(mapC1MonitoringFields({ 'Question Label': label, Value: 'Wrong value' })).toEqual([]);
    }

    expect(mapC1MonitoringFields({ 'NCC Comments': 'Backup CSV comment' })).toEqual([
      expect.objectContaining({ key: 'ncc_comments', value: 'Backup CSV comment' }),
    ]);
  });

  it('maps the approved sample central review status', () => {
    const mapped = mapC1MonitoringFields({
      'Visit/Event Title': 'Sample Submission',
      'Form Title': 'NCC Enrolment Sample Tracking',
      'Question Label': 'Sent for central review',
      Value: 'Pending',
    });
    expect(mapped).toEqual([
      expect.objectContaining({ key: 'sample_submission_status', value: 'Pending' }),
    ]);
  });

  it('extracts C1 identifiers and derives the site code from the subject number', () => {
    const identity = extractSubjectIdentity({
      'Subject ID': 'C1-GUID',
      'Screening Number': 'Z08-0001',
      'Subject Number': 'Z08-0001',
      Site: "Women and Children's Hospital Adelaide Site",
    });
    expect(identity).toEqual({
      subjectNumber: 'Z08-0001',
      c1SubjectId: 'C1-GUID',
      screeningNumber: 'Z08-0001',
    });
    expect(extractSiteIdentity({ Site: 'Adelaide Site' }, identity)).toEqual({
      code: 'Z08',
      name: 'Adelaide Site',
    });
  });

  it('uses only the approved C1 event for registration date', () => {
    const base = {
      'Visit/Event Title': 'Registration',
      'Form Title': 'Patient Demographics',
      'Date & Time': '20-Mar-2026 03:28',
      'Type of Change': 'CREATED',
    };
    expect(extractRegistrationDateValue({ ...base, 'Question Label': 'Last name' })).toBe(
      '20-Mar-2026 03:28',
    );
    expect(extractRegistrationDateValue({ ...base, 'Question Label': 'Date of birth' })).toBeNull();
    expect(
      extractRegistrationDateValue({
        ...base,
        'Question Label': 'Last name',
        'Type of Change': 'UPDATED',
      }),
    ).toBeNull();
    expect(extractRegistrationDateValue({ 'Registration Date': '2026-03-20' })).toBe(
      '2026-03-20',
    );
  });

  it('extracts NSC assignment only from explicit baseline columns', () => {
    expect(extractNscAssignment({ NSC: 'MW' })).toBe('MW');
    expect(extractNscAssignment({ 'NSC Assignment': 'QA' })).toBe('QA');
    expect(extractNscAssignment({ 'NSC Comments': 'not an assignment' })).toBeNull();
  });

  it('creates a stable hash independent of object key order', () => {
    expect(computeSourceRowHash({ a: 1, b: 2 })).toBe(
      computeSourceRowHash({ b: 2, a: 1, __sourceRowHash: 'ignored' }),
    );
  });
});

describe('import file parsing', () => {
  it('finds the real C1 header after report metadata', () => {
    const csv = Buffer.from(
      [
        'Subject Data Report',
        'Study Name,ZERO2.0',
        '',
        'Study Version,Site,Subject ID,Screening Number,Subject Number,Date & Time,Visit/Event Title,Form Title,Question Label,Type of Change',
        '1.0,Z08 Site,C1-1,Z08-0001,Z08-0001,20-Mar-2026 03:28,Registration,Patient Demographics,Last name,CREATED',
      ].join('\n'),
    );
    const rows = parseImportRows(csv, FileType.CSV);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toEqual(
      expect.objectContaining({
        subjectNumber: 'Z08-0001',
        c1SubjectId: 'C1-1',
        screeningNumber: 'Z08-0001',
        __sourceRowNumber: 5,
      }),
    );
    expect(extractRegistrationDateValue(rows[0])).toBe('20-Mar-2026 03:28');
  });

  it('rejects out-of-scope Excel input instead of invoking an unsafe parser', () => {
    expect(() => parseImportRows(Buffer.from('not an xlsx'), FileType.EXCEL)).toThrow(
      'Only Clinical One CSV exports are supported in Sprint 1',
    );
  });

  it('converts a raw Excel date serial instead of treating it as a year', () => {
    expect(parseImportDateValue(46_197).toISOString()).toBe('2026-06-24T00:00:00.000Z');
  });

  it('parses C1 dates deterministically and rejects impossible calendar dates', () => {
    expect(parseImportDateValue('20-Mar-2026 03:28').toISOString()).toBe(
      '2026-03-20T03:28:00.000Z',
    );
    expect(parseImportDateValue('24/06/2026').toISOString()).toBe(
      '2026-06-24T00:00:00.000Z',
    );
    expect(() => parseImportDateValue('31-Feb-2026 03:28')).toThrow('Invalid import date');
    expect(parseDateValue('2026-07-30').toISOString()).toBe('2026-07-30T00:00:00.000Z');
    expect(() => parseDateValue('2026-02-31')).toThrow('Invalid date');
    expect(() => parseDateValue('2026-02-31T00:00:00Z')).toThrow(
      'Invalid timestamp',
    );
    expect(() => parseDateValue('01/02/2026')).toThrow('Invalid date');
    expect(parseDateOnlyValue('2026-08-15').toISOString()).toBe(
      '2026-08-15T00:00:00.000Z',
    );
    expect(() => parseDateOnlyValue('2026-08-15T00:00:00Z')).toThrow(
      'Date must use YYYY-MM-DD format',
    );
  });
});
