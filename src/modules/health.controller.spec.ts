import { ServiceUnavailableException } from '@nestjs/common';
import { HealthController } from './health.controller';

describe('HealthController', () => {
  it('reports process liveness without requiring the database', () => {
    const controller = new HealthController({} as any);
    expect(controller.live()).toEqual({ status: 'ok' });
  });

  it('reports readiness only when the database responds', async () => {
    const ready = new HealthController({
      $queryRaw: jest.fn().mockResolvedValue([{ '?column?': 1 }]),
    } as any);
    await expect(ready.ready()).resolves.toEqual({
      status: 'ready',
      database: 'reachable',
    });

    const unavailable = new HealthController({
      $queryRaw: jest.fn().mockRejectedValue(new Error('offline')),
    } as any);
    await expect(unavailable.ready()).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });
});
