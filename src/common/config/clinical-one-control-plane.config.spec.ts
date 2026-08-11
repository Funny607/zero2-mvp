import { ClinicalOneSyncSource } from '@prisma/client';
import {
  getClinicalOneControlPlaneDefaults,
  getClinicalOneSchedulerPollMs,
} from './clinical-one-sync.config';

describe('Clinical One control-plane configuration', () => {
  it('uses a synthetic fixture profile outside production', () => {
    expect(
      getClinicalOneControlPlaneDefaults({ NODE_ENV: 'test' }),
    ).toMatchObject({
      studyId: '6CB2D67E502542918EEE047B62361193',
      mode: 'test',
      source: ClinicalOneSyncSource.FIXTURE,
      mappingVersion: 'fixture-v1',
      scheduleEnabled: false,
      intervalMinutes: 60,
      fullSyncStartUtc: new Date('2023-01-01T00:00:00.000Z'),
      fullSyncWindowMinutes: 44_640,
    });
  });

  it('defaults production to the disabled API profile and draft mapping', () => {
    expect(
      getClinicalOneControlPlaneDefaults({ NODE_ENV: 'production' }),
    ).toMatchObject({
      source: ClinicalOneSyncSource.API,
      mappingVersion: 'zero2-test-stage1-1.0.0.37-v1',
    });
  });

  it('validates the schedule ranges and scheduler poll interval', () => {
    expect(() =>
      getClinicalOneControlPlaneDefaults({
        C1_SYNC_INTERVAL_MINUTES: '0',
      }),
    ).toThrow('C1_SYNC_INTERVAL_MINUTES');
    expect(() =>
      getClinicalOneSchedulerPollMs({ C1_SYNC_SCHEDULER_POLL_MS: '999' }),
    ).toThrow('C1_SYNC_SCHEDULER_POLL_MS');
  });

  it.each([10, 30, 60])('accepts the approved %i-minute schedule interval', (interval) => {
    expect(
      getClinicalOneControlPlaneDefaults({
        NODE_ENV: 'test',
        C1_SYNC_INTERVAL_MINUTES: String(interval),
      }).intervalMinutes,
    ).toBe(interval);
  });

  it('rejects an in-range but unapproved schedule interval', () => {
    expect(() =>
      getClinicalOneControlPlaneDefaults({
        C1_SYNC_INTERVAL_MINUTES: '15',
      }),
    ).toThrow('must be 10, 30, or 60');
  });

  it('accepts an explicit full-sync start and validates full event windows', () => {
    expect(
      getClinicalOneControlPlaneDefaults({
        NODE_ENV: 'test',
        C1_SYNC_FULL_START_UTC: '2026-03-20T00:00:00.000Z',
        C1_SYNC_FULL_WINDOW_MINUTES: '1440',
      }),
    ).toMatchObject({
      fullSyncStartUtc: new Date('2026-03-20T00:00:00.000Z'),
      fullSyncWindowMinutes: 1440,
    });
    expect(() =>
      getClinicalOneControlPlaneDefaults({
        C1_SYNC_FULL_START_UTC: '2026-03-20',
      }),
    ).toThrow('C1_SYNC_FULL_START_UTC');
    expect(() =>
      getClinicalOneControlPlaneDefaults({
        C1_SYNC_FULL_WINDOW_MINUTES: '44641',
      }),
    ).toThrow('C1_SYNC_FULL_WINDOW_MINUTES');
  });
});
