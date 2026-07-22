import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { ReportListQueryDto } from './reports.dto';

describe('report DTO contracts', () => {
  const pipe = new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
    forbidUnknownValues: true,
  });

  it('applies pagination defaults and parses an explicit boolean filter', async () => {
    const defaults = await pipe.transform(
      {},
      { type: 'query', metatype: ReportListQueryDto },
    );
    expect(defaults).toEqual(expect.objectContaining({ page: 1, pageSize: 25 }));

    const filtered = await pipe.transform(
      { pendingFollowUp: 'false', page: '2', pageSize: '10' },
      { type: 'query', metatype: ReportListQueryDto },
    );
    expect(filtered).toEqual(
      expect.objectContaining({ pendingFollowUp: false, page: 2, pageSize: 10 }),
    );
  });

  it('rejects invalid booleans, statuses, pagination, and unknown keys', async () => {
    for (const value of [
      { pendingFollowUp: 'sometimes' },
      { status: 'DRAFT' },
      { pageSize: '1000' },
      { reportType: '   ' },
      { rawWhere: '{}' },
    ]) {
      await expect(
        pipe.transform(value, { type: 'query', metatype: ReportListQueryDto }),
      ).rejects.toBeInstanceOf(BadRequestException);
    }
  });
});
