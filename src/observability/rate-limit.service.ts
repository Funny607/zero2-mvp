import { Injectable } from '@nestjs/common';

export const RATE_LIMIT_WINDOW_MS = 60_000;
export const LOGIN_PRINCIPAL_LIMIT = 15;
export const LOGIN_SOURCE_LIMIT = 100;
export const AUTHENTICATED_WRITE_LIMIT = 120;
export const RATE_LIMIT_MAX_BUCKETS = 5_000;

type Bucket = {
  count: number;
  resetAt: number;
};

export type RateLimitDecision = {
  allowed: boolean;
  limit: number;
  remaining: number;
  retryAfterSeconds: number;
};

@Injectable()
export class RateLimitService {
  private readonly buckets = new Map<string, Bucket>();

  consume(
    key: string,
    limit: number,
    windowMs = RATE_LIMIT_WINDOW_MS,
    now = Date.now(),
  ): RateLimitDecision {
    this.removeExpired(now);
    const current = this.buckets.get(key);
    const bucket = !current || current.resetAt <= now
      ? { count: 0, resetAt: now + windowMs }
      : current;
    bucket.count += 1;
    this.buckets.delete(key);
    this.buckets.set(key, bucket);
    this.enforceBound();

    return {
      allowed: bucket.count <= limit,
      limit,
      remaining: Math.max(0, limit - bucket.count),
      retryAfterSeconds: Math.max(
        1,
        Math.ceil((bucket.resetAt - now) / 1_000),
      ),
    };
  }

  private removeExpired(now: number) {
    for (const [key, bucket] of this.buckets) {
      if (bucket.resetAt <= now) this.buckets.delete(key);
    }
  }

  private enforceBound() {
    while (this.buckets.size > RATE_LIMIT_MAX_BUCKETS) {
      const oldest = this.buckets.keys().next().value as string | undefined;
      if (!oldest) return;
      this.buckets.delete(oldest);
    }
  }
}
