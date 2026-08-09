import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { ClinicalOneSyncExecution } from '@prisma/client';
import {
  TriggerClinicalOneSyncDto,
  UpdateClinicalOneScheduleDto,
} from './sync.dto';

describe('Clinical One sync DTO contracts', () => {
  const pipe = new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
    forbidUnknownValues: true,
  });

  it('defaults to a server-window incremental execution', async () => {
    await expect(
      pipe.transform({}, { type: 'body', metatype: TriggerClinicalOneSyncDto }),
    ).resolves.toEqual({ execution: ClinicalOneSyncExecution.INCREMENTAL });
  });

  it('requires both ISO timestamps for a reprocess execution', async () => {
    await expect(
      pipe.transform(
        { execution: 'REPROCESS', windowStart: '2026-08-04T00:00:00.000Z' },
        { type: 'body', metatype: TriggerClinicalOneSyncDto },
      ),
    ).rejects.toBeInstanceOf(BadRequestException);

    await expect(
      pipe.transform(
        {
          execution: 'REPROCESS',
          windowStart: '2026-08-04T00:00:00.000Z',
          windowEnd: '2026-08-04T01:00:00.000Z',
        },
        { type: 'body', metatype: TriggerClinicalOneSyncDto },
      ),
    ).resolves.toMatchObject({ execution: 'REPROCESS' });
  });

  it.each([
    '2026-08-04',
    '2026-08-04T00:00:00',
    '2026-02-31T00:00:00Z',
  ])('rejects an unsafe reprocess timestamp: %s', async (windowStart) => {
    await expect(
      pipe.transform(
        {
          execution: 'REPROCESS',
          windowStart,
          windowEnd: '2026-08-04T01:00:00.000Z',
        },
        { type: 'body', metatype: TriggerClinicalOneSyncDto },
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects unsafe schedule values and unknown properties', async () => {
    for (const value of [
      {
        enabled: true,
        intervalMinutes: 15,
        overlapSeconds: 60,
        initialLookbackMinutes: 60,
      },
      {
        enabled: false,
        intervalMinutes: 15,
        overlapSeconds: 601,
        initialLookbackMinutes: 60,
      },
      {
        enabled: false,
        intervalMinutes: 15,
        overlapSeconds: 60,
        initialLookbackMinutes: 60,
        clientSecret: 'must-not-be-accepted',
      },
    ]) {
      await expect(
        pipe.transform(value, {
          type: 'body',
          metatype: UpdateClinicalOneScheduleDto,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    }
  });

  it.each([10, 30, 60])('accepts the approved %i-minute schedule interval', async (intervalMinutes) => {
    await expect(
      pipe.transform(
        {
          enabled: false,
          intervalMinutes,
          overlapSeconds: 60,
          initialLookbackMinutes: 60,
        },
        { type: 'body', metatype: UpdateClinicalOneScheduleDto },
      ),
    ).resolves.toMatchObject({ intervalMinutes });
  });
});
