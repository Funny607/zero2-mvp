import { SetMetadata } from '@nestjs/common';

export const RATE_LIMIT_POLICY_KEY = 'zero2-rate-limit-policy';

export enum RateLimitPolicy {
  AUTH_LOGIN = 'AUTH_LOGIN',
}

export const RateLimit = (policy: RateLimitPolicy) =>
  SetMetadata(RATE_LIMIT_POLICY_KEY, policy);
