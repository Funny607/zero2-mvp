import {
  getStatusRecalculationBatchSize,
  getStatusRecalculationTimeZone,
  statusRecalculationEnabled,
  statusRecalculationSlot,
} from './status-recalculation.config';

describe('status recalculation configuration', () => {
  it('uses safe daily defaults', () => {
    expect(statusRecalculationEnabled({} as NodeJS.ProcessEnv)).toBe(true);
    expect(getStatusRecalculationBatchSize({} as NodeJS.ProcessEnv)).toBe(100);
    expect(getStatusRecalculationTimeZone({} as NodeJS.ProcessEnv)).toBe(
      'Australia/Sydney',
    );
  });

  it('builds one Sydney calendar slot after the configured hour', () => {
    const environment = {
      STATUS_RECALC_TIME_ZONE: 'Australia/Sydney',
      STATUS_RECALC_LOCAL_HOUR: '2',
    } as NodeJS.ProcessEnv;
    expect(
      statusRecalculationSlot(
        new Date('2026-07-20T17:00:00.000Z'),
        environment,
      ),
    ).toEqual({ due: true, dateKey: '2026-07-21' });
  });

  it('rejects invalid values', () => {
    expect(() =>
      statusRecalculationEnabled({ STATUS_RECALC_ENABLED: 'yes' } as any),
    ).toThrow('STATUS_RECALC_ENABLED');
    expect(() =>
      getStatusRecalculationBatchSize({ STATUS_RECALC_BATCH_SIZE: '0' } as any),
    ).toThrow('STATUS_RECALC_BATCH_SIZE');
    expect(() =>
      getStatusRecalculationTimeZone({ STATUS_RECALC_TIME_ZONE: 'Invalid/Zone' } as any),
    ).toThrow('STATUS_RECALC_TIME_ZONE');
  });
});
