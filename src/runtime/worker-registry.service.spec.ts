import { WorkerRuntimeStatus } from '@prisma/client';
import { WorkerRegistryService } from './worker-registry.service';

describe('WorkerRegistryService', () => {
  const registration = {
    instanceId: 'worker-a',
    workerId: 'worker-a:123:abcd',
    hostName: 'worker-a',
    processId: 123,
    applicationVersion: 'test-version',
    startedAt: new Date('2026-07-21T12:00:00.000Z'),
  };

  it('does not let an old process overwrite a replacement heartbeat', async () => {
    const prisma = {
      workerHeartbeat: {
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
    };
    const service = new WorkerRegistryService(prisma as any);

    await expect(
      service.heartbeat(registration, WorkerRuntimeStatus.IDLE, null),
    ).resolves.toBe(false);
    expect(prisma.workerHeartbeat.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          instanceId: 'worker-a',
          workerId: 'worker-a:123:abcd',
          stoppedAt: null,
        }),
      }),
    );
  });

  it('summarizes only recent active workers', async () => {
    const heartbeatAt = new Date('2026-07-21T11:59:55.000Z');
    const prisma = {
      workerHeartbeat: {
        count: jest.fn().mockResolvedValue(1),
        findFirst: jest.fn().mockResolvedValue({ heartbeatAt }),
      },
    };
    const service = new WorkerRegistryService(prisma as any);

    await expect(
      service.activeSummary(new Date('2026-07-21T12:00:00.000Z')),
    ).resolves.toEqual({
      healthy: true,
      activeInstances: 1,
      lastHeartbeatAt: heartbeatAt,
    });
  });
});
