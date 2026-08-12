import { ExecutionContext, HttpException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RateLimitGuard } from './rate-limit.guard';
import { RateLimitPolicy } from './rate-limit.decorator';
import {
  AUTHENTICATED_WRITE_LIMIT,
  LOGIN_PRINCIPAL_LIMIT,
  LOGIN_SOURCE_LIMIT,
  RateLimitService,
} from './rate-limit.service';

function context(input: {
  method: string;
  email?: string;
  userId?: string;
  policy?: RateLimitPolicy;
  ip?: string;
}) {
  const headers = new Map<string, string>();
  const request = {
    method: input.method,
    body: input.email === undefined ? {} : { email: input.email },
    user: input.userId ? { id: input.userId, role: 'ADMIN' } : undefined,
    socket: { remoteAddress: '127.0.0.1' },
    ip: input.ip,
  };
  const response = {
    setHeader: jest.fn((name: string, value: string) => headers.set(name, value)),
  };
  const reflector = {
    getAllAndOverride: jest.fn().mockReturnValue(input.policy),
  } as unknown as Reflector;
  const execution = {
    getHandler: () => function handler() {},
    getClass: () => class Controller {},
    switchToHttp: () => ({
      getRequest: () => request,
      getResponse: () => response,
    }),
  } as unknown as ExecutionContext;
  return { execution, reflector, response, headers };
}

describe('RateLimitGuard', () => {
  it('uses a dual login policy without retaining raw email or source values', () => {
    const rateLimits = new RateLimitService();
    const telemetry = { recordRateLimitRejection: jest.fn() };
    const fixture = context({
      method: 'POST',
      email: 'person@example.test',
      policy: RateLimitPolicy.AUTH_LOGIN,
    });
    const guard = new RateLimitGuard(
      fixture.reflector,
      rateLimits,
      telemetry as any,
    );

    for (let index = 0; index < LOGIN_PRINCIPAL_LIMIT; index += 1) {
      expect(guard.canActivate(fixture.execution)).toBe(true);
    }
    expect(() => guard.canActivate(fixture.execution)).toThrow(HttpException);
    expect(fixture.headers.get('Retry-After')).toBeTruthy();
    expect(telemetry.recordRateLimitRejection).toHaveBeenCalledTimes(1);
    const serializedKeys = JSON.stringify([
      ...(rateLimits as any).buckets.keys(),
    ]);
    expect(serializedKeys).not.toContain('person@example.test');
    expect(serializedKeys).not.toContain('127.0.0.1');
  });

  it('limits authenticated mutation traffic while leaving reads untouched', () => {
    const rateLimits = new RateLimitService();
    const telemetry = { recordRateLimitRejection: jest.fn() };
    const write = context({ method: 'PATCH', userId: 'user-safe-id' });
    const guard = new RateLimitGuard(write.reflector, rateLimits, telemetry as any);
    for (let index = 0; index < AUTHENTICATED_WRITE_LIMIT; index += 1) {
      expect(guard.canActivate(write.execution)).toBe(true);
    }
    expect(() => guard.canActivate(write.execution)).toThrow(HttpException);

    const read = context({ method: 'GET', userId: 'user-safe-id' });
    expect(new RateLimitGuard(read.reflector, rateLimits, telemetry as any)
      .canActivate(read.execution)).toBe(true);
  });

  it('uses the framework-resolved client IP so proxied clients do not share one global login bucket', () => {
    const rateLimits = new RateLimitService();
    const telemetry = { recordRateLimitRejection: jest.fn() };
    const second = context({
      method: 'POST',
      email: 'second@example.test',
      policy: RateLimitPolicy.AUTH_LOGIN,
      ip: '198.51.100.11',
    });
    const secondGuard = new RateLimitGuard(second.reflector, rateLimits, telemetry as any);

    for (let index = 0; index < LOGIN_SOURCE_LIMIT; index += 1) {
      const first = context({
        method: 'POST',
        email: `first-${index}@example.test`,
        policy: RateLimitPolicy.AUTH_LOGIN,
        ip: '198.51.100.10',
      });
      expect(new RateLimitGuard(first.reflector, rateLimits, telemetry as any)
        .canActivate(first.execution)).toBe(true);
    }
    expect(secondGuard.canActivate(second.execution)).toBe(true);
  });
});
