import { WorkerRuntimeStatus } from '@prisma/client';
import { workerHeartbeatIsFresh } from './worker-runtime';

describe('worker heartbeat freshness', () => {
  const now = new Date('2026-07-21T12:00:00.000Z');

  it('accepts a recent active heartbeat', () => {
    expect(
      workerHeartbeatIsFresh(
        {
          status: WorkerRuntimeStatus.IDLE,
          heartbeatAt: new Date('2026-07-21T11:59:50.000Z'),
          stoppedAt: null,
        },
        now,
        20,
      ),
    ).toBe(true);
  });

  it('rejects stale, stopped, and explicitly stopped workers', () => {
    expect(
      workerHeartbeatIsFresh(
        {
          status: WorkerRuntimeStatus.PROCESSING,
          heartbeatAt: new Date('2026-07-21T11:59:00.000Z'),
          stoppedAt: null,
        },
        now,
        20,
      ),
    ).toBe(false);
    expect(
      workerHeartbeatIsFresh(
        {
          status: WorkerRuntimeStatus.IDLE,
          heartbeatAt: now,
          stoppedAt: now,
        },
        now,
        20,
      ),
    ).toBe(false);
    expect(
      workerHeartbeatIsFresh(
        {
          status: WorkerRuntimeStatus.STOPPED,
          heartbeatAt: now,
          stoppedAt: null,
        },
        now,
        20,
      ),
    ).toBe(false);
  });
});
