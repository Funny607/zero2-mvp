import {
  RATE_LIMIT_MAX_BUCKETS,
  RateLimitService,
} from './rate-limit.service';

describe('RateLimitService', () => {
  it('allows the configured window and rejects the next request with retry guidance', () => {
    const service = new RateLimitService();
    expect(service.consume('safe-key', 2, 1_000, 5_000)).toMatchObject({
      allowed: true,
      remaining: 1,
    });
    expect(service.consume('safe-key', 2, 1_000, 5_100)).toMatchObject({
      allowed: true,
      remaining: 0,
    });
    expect(service.consume('safe-key', 2, 1_000, 5_200)).toMatchObject({
      allowed: false,
      retryAfterSeconds: 1,
    });
    expect(service.consume('safe-key', 2, 1_000, 6_001)).toMatchObject({
      allowed: true,
      remaining: 1,
    });
  });

  it('keeps the in-memory bucket set bounded under attacker-controlled keys', () => {
    const service = new RateLimitService();
    for (let index = 0; index < RATE_LIMIT_MAX_BUCKETS + 25; index += 1) {
      expect(service.consume(`key-${index}`, 1, 60_000, 10_000).allowed).toBe(true);
    }
    expect((service as any).buckets.size).toBe(RATE_LIMIT_MAX_BUCKETS);
  });
});
