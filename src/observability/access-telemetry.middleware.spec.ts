import { EventEmitter } from 'events';
import { Logger } from '@nestjs/common';
import { AccessTelemetryMiddleware } from './access-telemetry.middleware';

describe('AccessTelemetryMiddleware', () => {
  it('emits one structured privacy-minimized access event', () => {
    const telemetry = {
      beginRequest: jest.fn(),
      completeRequest: jest.fn(),
    };
    const middleware = new AccessTelemetryMiddleware(telemetry as any);
    const log = jest.spyOn(Logger.prototype, 'log').mockImplementation();
    const response = new EventEmitter() as any;
    response.statusCode = 200;
    response.writableEnded = true;
    const next = jest.fn();

    middleware.use({
      method: 'GET',
      originalUrl: '/api/v1/subjects/forbidden-identifier?email=hidden',
      requestId: 'safe-request-reference',
      user: { role: 'ADMIN', id: 'forbidden-user-id' },
    } as any, response, next);
    response.emit('finish');
    response.emit('close');

    expect(next).toHaveBeenCalledTimes(1);
    expect(telemetry.beginRequest).toHaveBeenCalledTimes(1);
    expect(telemetry.completeRequest).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledTimes(1);
    const payload = String(log.mock.calls[0][0]);
    expect(JSON.parse(payload)).toMatchObject({
      event: 'http_request',
      requestId: 'safe-request-reference',
      method: 'GET',
      statusCode: 200,
      actorRole: 'ADMIN',
    });
    expect(payload).not.toMatch(/subjects|email=hidden|forbidden-user-id/);
  });
});
