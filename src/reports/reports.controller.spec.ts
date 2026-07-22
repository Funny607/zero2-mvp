import { BadRequestException } from '@nestjs/common';
import { SubjectReportsController } from './reports.controller';

describe('SubjectReportsController', () => {
  it('rejects a rebuild request that attempts to submit report values', () => {
    const reports = { rebuildSubject: jest.fn() };
    const controller = new SubjectReportsController(reports as any);

    expect(() =>
      controller.rebuild('00000000-0000-4000-8000-000000000001', {
        user: { id: 'user-1' },
        body: { fields: [{ key: 'issue_date', value: '2026-07-01' }] },
      }),
    ).toThrow(BadRequestException);
    expect(reports.rebuildSubject).not.toHaveBeenCalled();
  });

  it('rebuilds only from stored source data when the body is empty', () => {
    const reports = { rebuildSubject: jest.fn().mockReturnValue({ reportCount: 0 }) };
    const controller = new SubjectReportsController(reports as any);

    const result = controller.rebuild(
      '00000000-0000-4000-8000-000000000001',
      { user: { id: 'user-1' }, body: {} },
    );

    expect(result).toEqual({ reportCount: 0 });
    expect(reports.rebuildSubject).toHaveBeenCalledWith(
      '00000000-0000-4000-8000-000000000001',
      { id: 'user-1' },
    );
  });
});
