import { BadRequestException } from '@nestjs/common';
import { parseBooleanValue, parseSubjectListQuery } from './subject-query';

describe('subject list query parsing', () => {
  it('parses false without JavaScript truthiness errors', () => {
    expect(parseBooleanValue(false, 'isHidden')).toBe(false);
    expect(parseBooleanValue('false', 'isHidden')).toBe(false);
    expect(parseBooleanValue('0', 'isHidden')).toBe(false);
    expect(parseBooleanValue('true', 'isHidden')).toBe(true);
    expect(() => parseBooleanValue('not-false', 'isHidden')).toThrow(BadRequestException);
  });

  it('builds whitelisted site, status, traffic-light and NSC filters', () => {
    const parsed = parseSubjectListQuery({
      site: 'z08,Z09',
      status: 'pending,overdue',
      trafficLight: 'amber',
      nsc: 'MW',
      showHidden: 'true',
      sort: 'registrationDate:desc',
    });

    expect(parsed.where.isHidden).toBeUndefined();
    expect(parsed.where.overallStatus).toEqual({ in: ['PENDING', 'OVERDUE'] });
    expect(parsed.where.trafficLight).toEqual({ in: ['AMBER'] });
    expect(parsed.where.site.is.OR).toHaveLength(2);
    expect(parsed.where.manualValues.some.field.key).toBe('nsc');
    expect(parsed.orderBy).toEqual([
      { registrationDate: 'desc' },
      { subjectNumber: 'asc' },
    ]);
  });

  it('rejects invalid enums and unsafe sort fields', () => {
    expect(() => parseSubjectListQuery({ status: 'wrong' })).toThrow(BadRequestException);
    expect(() => parseSubjectListQuery({ sort: 'subjectNumber;DROP TABLE users:asc' })).toThrow(
      BadRequestException,
    );
  });

  it('rejects malformed or out-of-range pagination instead of silently clamping it', () => {
    expect(() => parseSubjectListQuery({ page: 'abc' })).toThrow(BadRequestException);
    expect(() => parseSubjectListQuery({ page: 0 })).toThrow(BadRequestException);
    expect(() => parseSubjectListQuery({ pageSize: 101 })).toThrow(BadRequestException);
    expect(() => parseSubjectListQuery({ pageSize: 1.5 })).toThrow(BadRequestException);
  });

  it('builds the Central Review work-queue filters and due-date sort', () => {
    const parsed = parseSubjectListQuery({
      assignmentState: 'unassigned',
      centralReviewStatus: ['Pending', 'Sent'],
      registrationDateFrom: '2026-07-01',
      registrationDateTo: '2026-07-31',
      dueDateFrom: '2026-07-15',
      dueDateTo: '2026-08-15',
      sort: 'centralReviewDueDate:asc',
    });

    expect(parsed.where.registrationDate).toEqual({
      gte: new Date('2026-07-01T00:00:00.000Z'),
      lt: new Date('2026-08-01T00:00:00.000Z'),
    });
    expect(parsed.where.stage1DueDate).toEqual({
      gte: new Date('2026-07-15T00:00:00.000Z'),
      lt: new Date('2026-08-16T00:00:00.000Z'),
    });
    expect(parsed.where.AND).toEqual(
      expect.arrayContaining([
        { manualValues: { none: { field: { key: 'nsc' } } } },
        expect.objectContaining({ monitoringValues: expect.any(Object) }),
      ]),
    );
    expect(parsed.orderBy).toEqual([
      { stage1DueDate: 'asc' },
      { subjectNumber: 'asc' },
    ]);
  });

  it('rejects invalid work-queue states and reversed calendar ranges', () => {
    expect(() =>
      parseSubjectListQuery({ assignmentState: 'somebody' }),
    ).toThrow(BadRequestException);
    expect(() =>
      parseSubjectListQuery({ dueDateFrom: '2026-08-16', dueDateTo: '2026-08-15' }),
    ).toThrow(BadRequestException);
    expect(() =>
      parseSubjectListQuery({ registrationDateFrom: '15/08/2026' }),
    ).toThrow(BadRequestException);
  });
});
