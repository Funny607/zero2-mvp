import { HttpStatus } from '@nestjs/common';
import { HealthController } from './health.controller';

describe('HealthController', () => {
  const telemetry = {
    snapshot: jest.fn().mockReturnValue({
      process: { uptimeSeconds: 60, inFlightRequests: 0 },
      totals: {
        requests: 20,
        writes: 3,
        successfulResponses: 19,
        clientErrorResponses: 1,
        serverErrorResponses: 0,
        rateLimitRejections: 1,
      },
      rollingWindow: {
        durationSeconds: 300,
        requests: 20,
        writes: 3,
        clientErrors: 1,
        serverErrors: 0,
        serverErrorPercent: 0,
        averageLatencyMs: 12,
        p95LatencyMs: 30,
        rateLimitRejections: 1,
      },
      lastRequestAt: '2026-08-10T00:00:00.000Z',
      alerts: [{ code: 'RATE_LIMIT_ACTIVITY', severity: 'INFO' }],
    }),
  };

  it('reports process liveness without requiring the database', () => {
    const controller = new HealthController(
      {} as any,
      {} as any,
      {} as any,
      telemetry as any,
    );
    expect(controller.live()).toEqual({ status: 'ok' });
  });

  it('reports readiness only when the database and upload storage respond', async () => {
    const ready = new HealthController({
      $queryRaw: jest.fn().mockResolvedValue([{ '?column?': 1 }]),
    } as any, {
      assertReady: jest.fn().mockResolvedValue(undefined),
    } as any, {} as any, telemetry as any);
    await expect(ready.ready({ status: jest.fn() } as any)).resolves.toEqual({
      status: 'ready',
      database: 'reachable',
      storage: 'writable',
    });

    const unavailable = new HealthController({
      $queryRaw: jest.fn().mockRejectedValue(new Error('offline')),
    } as any, {
      assertReady: jest.fn().mockResolvedValue(undefined),
    } as any, {} as any, telemetry as any);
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
    } as any, telemetry as any);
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
    } as any, telemetry as any);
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

  it('returns only sanitized administrator operations metrics and fixed alerts', async () => {
    const controller = new HealthController({
      $queryRaw: jest.fn().mockResolvedValue([{ '?column?': 1 }]),
    } as any, {
      assertReady: jest.fn().mockResolvedValue(undefined),
    } as any, {
      activeSummary: jest.fn().mockResolvedValue({
        healthy: true,
        activeInstances: 1,
      }),
    } as any, telemetry as any);

    const result = await controller.operations();
    expect(result).toMatchObject({
      status: 'operational',
      dependencies: {
        database: 'reachable',
        storage: 'writable',
        worker: 'reachable',
        activeWorkers: 1,
      },
      alerts: [{ code: 'RATE_LIMIT_ACTIVITY', severity: 'INFO' }],
      privacy: {
        pathsIncluded: false,
        queriesIncluded: false,
        bodiesIncluded: false,
        identifiersIncluded: false,
        credentialsIncluded: false,
      },
    });
    expect(JSON.stringify(result)).not.toMatch(/email|subject|password|token/i);
  });
});
