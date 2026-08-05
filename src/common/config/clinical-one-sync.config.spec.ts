import {
  getClinicalOneSyncHeartbeatMs,
  getClinicalOneSyncLeaseSeconds,
} from './clinical-one-sync.config';

describe('Clinical One sync configuration', () => {
  it('uses a five-minute lease by default', () => {
    expect(getClinicalOneSyncLeaseSeconds({})).toBe(300);
  });

  it.each(['59', '3601', '1.5', 'invalid'])('rejects unsafe lease value %s', (value) => {
    expect(() =>
      getClinicalOneSyncLeaseSeconds({ C1_SYNC_LEASE_SECONDS: value }),
    ).toThrow('C1_SYNC_LEASE_SECONDS');
  });

  it('uses a heartbeat safely below both lease timeouts', () => {
    expect(getClinicalOneSyncHeartbeatMs({})).toBe(30_000);
    expect(
      getClinicalOneSyncHeartbeatMs({
        C1_SYNC_LEASE_SECONDS: '60',
        JOB_STALE_AFTER_SECONDS: '30',
      }),
    ).toBe(10_000);
  });

  it.each(['999', '60001', '15000', 'invalid'])(
    'rejects unsafe heartbeat value %s',
    (value) => {
      expect(() =>
        getClinicalOneSyncHeartbeatMs({
          C1_SYNC_LEASE_SECONDS: '60',
          JOB_STALE_AFTER_SECONDS: '30',
          C1_SYNC_HEARTBEAT_MS: value,
        }),
      ).toThrow('C1_SYNC_HEARTBEAT_MS');
    },
  );
});
