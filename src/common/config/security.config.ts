import { isIP } from 'node:net';

const INSECURE_JWT_SECRETS = new Set([
  'change-me',
  'change-me-in-real-env',
  'replace-this-with-a-random-secret-of-at-least-32-characters',
  'secret',
]);

export function getJwtSecret(environment = process.env): string {
  const secret = environment.JWT_SECRET?.trim();
  if (environment.NODE_ENV === 'test' && !secret) {
    return 'zero2-test-only-jwt-secret-at-least-32-characters';
  }
  if (!secret || secret.length < 32 || INSECURE_JWT_SECRETS.has(secret.toLowerCase())) {
    throw new Error(
      'JWT_SECRET must be set to a non-default value of at least 32 characters',
    );
  }
  return secret;
}

export function getCorsOrigins(environment = process.env): string[] {
  const raw = environment.CORS_ORIGIN?.trim();
  const origins = raw
    ? raw
        .split(',')
        .map((origin) => origin.trim())
        .filter(Boolean)
    : environment.NODE_ENV === 'production'
      ? []
      : ['http://localhost:3000'];

  if (origins.length === 0) {
    throw new Error('CORS_ORIGIN must contain at least one allowed origin');
  }
  if (origins.includes('*')) {
    throw new Error('CORS_ORIGIN cannot use * when credentialed requests are enabled');
  }
  return [...new Set(origins)];
}

export function getTrustedProxyCidrs(environment = process.env): string[] {
  const values = (environment.TRUSTED_PROXY_CIDRS ?? '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);

  for (const value of values) {
    const [address, prefix, extra] = value.split('/');
    const version = isIP(address);
    const maxPrefix = version === 4 ? 32 : version === 6 ? 128 : 0;
    const prefixNumber = prefix === undefined ? maxPrefix : Number(prefix);
    if (
      extra !== undefined ||
      version === 0 ||
      !Number.isInteger(prefixNumber) ||
      prefixNumber < 0 ||
      prefixNumber > maxPrefix
    ) {
      throw new Error(
        'TRUSTED_PROXY_CIDRS must contain comma-separated IP addresses or CIDR ranges',
      );
    }
  }

  return [...new Set(values)];
}

export function getJwtExpiresIn(environment = process.env): number {
  const raw = environment.JWT_EXPIRES_IN?.trim().toLowerCase() || '8h';
  const match = /^(\d+)(s|m|h|d)?$/.exec(raw);
  if (!match) {
    throw new Error('JWT_EXPIRES_IN must be seconds or a duration such as 30m, 8h, or 7d');
  }
  const units: Record<string, number> = {
    s: 1,
    m: 60,
    h: 60 * 60,
    d: 24 * 60 * 60,
  };
  const seconds = Number(match[1]) * units[match[2] || 's'];
  if (!Number.isSafeInteger(seconds) || seconds < 60 || seconds > 365 * 24 * 60 * 60) {
    throw new Error('JWT_EXPIRES_IN must be between 60 seconds and 365 days');
  }
  return seconds;
}
