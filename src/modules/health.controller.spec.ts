import { HttpStatus } from '@nestjs/common';
import { HealthController } from './health.controller';

describe('HealthController', () => {
  it('reports process liveness without requiring the database', () => {
    const controller = new HealthController({} as any, {} as any, {} as any);
    expect(controller.live()).toEqual({ status: 'ok' });
  });

  it('reports readiness only when the database and upload storage respond', async () => {
    const ready = new HealthController({
      $queryRaw: jest.fn().mockResolvedValue([{ '?column?': 1 }]),
    } as any, {
      assertReady: jest.fn().mockResolvedValue(undefined),
    } as any, {} as any);
    await expect(ready.ready({ status: jest.fn() } as any)).resolves.toEqual({
      status: 'ready',
      database: 'reachable',
      storage: 'writable',
    });

    const unavailable = new HealthController({
      $queryRaw: jest.fn().mockRejectedValue(new Error('offline')),
    } as any, {
      assertReady: jest.fn().mockResolvedValue(undefined),
    } as any, {} as any);
    const unavailableResponse = { status: jest.fn() } as any;
    await expect(unavailable.ready(unavailableResponse)).resolves.toEqual({
      status: 'not_ready',
      database: 'unreachable',
      storage: 'writable',
    });
    expect(unavailableResponse.status).toHaveBeenCalledWith(
      HttpStatus.SERVICE_UNAVAILABLE,
    );
  });

  it('reports the full stack operational only with a fresh worker heartbeat', async () => {
    const controller = new HealthController({
      $queryRaw: jest.fn().mockResolvedValue([{ '?column?': 1 }]),
    } as any, {
      assertReady: jest.fn().mockResolvedValue(undefined),
    } as any, {
      activeSummary: jest.fn().mockResolvedValue({
        healthy: true,
        activeInstances: 2,
        lastHeartbeatAt: new Date(),
      }),
    } as any);
    await expect(controller.system({ status: jest.fn() } as any)).resolves.toEqual({
      status: 'operational',
      database: 'reachable',
      storage: 'writable',
      worker: 'reachable',
      activeWorkers: 2,
    });

    const noWorker = new HealthController({
      $queryRaw: jest.fn().mockResolvedValue([{ '?column?': 1 }]),
    } as any, {
      assertReady: jest.fn().mockResolvedValue(undefined),
    } as any, {
      activeSummary: jest.fn().mockResolvedValue({
        healthy: false,
        activeInstances: 0,
        lastHeartbeatAt: null,
      }),
    } as any);
    const degradedResponse = { status: jest.fn() } as any;
    await expect(noWorker.system(degradedResponse)).resolves.toEqual({
      status: 'degraded',
      database: 'reachable',
      storage: 'writable',
      worker: 'unreachable',
      activeWorkers: 0,
    });
    expect(degradedResponse.status).toHaveBeenCalledWith(
      HttpStatus.SERVICE_UNAVAILABLE,
    );
  });
});
