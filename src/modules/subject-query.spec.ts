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
});
