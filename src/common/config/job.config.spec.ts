import {
  getImportConcurrency,
  getJobMaxAttempts,
  getJobStaleAfterSeconds,
  getWorkerHeartbeatMs,
  getWorkerHealthStaleAfterSeconds,
  getWorkerInstanceId,
  getWorkerPollMs,
  validateWorkerHealthTiming,
} from './job.config';

describe('background job configuration', () => {
  it('uses bounded defaults and accepts explicit values', () => {
    expect(getWorkerPollMs({} as NodeJS.ProcessEnv)).toBe(1000);
    expect(getJobMaxAttempts({ JOB_MAX_ATTEMPTS: '5' } as NodeJS.ProcessEnv)).toBe(5);
    expect(
      getJobStaleAfterSeconds({
        JOB_STALE_AFTER_SECONDS: '600',
      } as NodeJS.ProcessEnv),
    ).toBe(600);
    expect(
      getImportConcurrency({ IMPORT_CONCURRENCY: '12' } as NodeJS.ProcessEnv),
    ).toBe(12);
    expect(getWorkerHeartbeatMs({} as NodeJS.ProcessEnv)).toBe(5000);
    expect(getWorkerHealthStaleAfterSeconds({} as NodeJS.ProcessEnv)).toBe(20);
    expect(
      getWorkerInstanceId({ WORKER_INSTANCE_ID: 'worker-a' } as NodeJS.ProcessEnv),
    ).toBe('worker-a');
  });

  it('rejects values that would create unsafe polling or concurrency', () => {
    expect(() =>
      getWorkerPollMs({ WORKER_POLL_MS: '1' } as NodeJS.ProcessEnv),
    ).toThrow('WORKER_POLL_MS');
    expect(() =>
      getImportConcurrency({ IMPORT_CONCURRENCY: '1000' } as NodeJS.ProcessEnv),
    ).toThrow('IMPORT_CONCURRENCY');
    expect(() =>
      validateWorkerHealthTiming({
        WORKER_HEARTBEAT_MS: '10000',
        WORKER_HEALTH_STALE_AFTER_SECONDS: '10',
      } as NodeJS.ProcessEnv),
    ).toThrow('at least twice');
  });
});
