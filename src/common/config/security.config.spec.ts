import { getCorsOrigins, getJwtExpiresIn, getJwtSecret } from './security.config';

describe('security configuration', () => {
  it('rejects missing, short, and known default JWT secrets', () => {
    expect(() => getJwtSecret({ NODE_ENV: 'production' } as NodeJS.ProcessEnv)).toThrow(
      'JWT_SECRET',
    );
    expect(() =>
      getJwtSecret({ NODE_ENV: 'production', JWT_SECRET: 'too-short' } as NodeJS.ProcessEnv),
    ).toThrow('JWT_SECRET');
    expect(() =>
      getJwtSecret({
        NODE_ENV: 'production',
        JWT_SECRET: 'change-me-in-real-env',
      } as NodeJS.ProcessEnv),
    ).toThrow('JWT_SECRET');
  });

  it('accepts a strong JWT secret and exact CORS allow-list', () => {
    expect(
      getJwtSecret({
        NODE_ENV: 'production',
        JWT_SECRET: 'a-strong-random-secret-with-more-than-32-characters',
      } as NodeJS.ProcessEnv),
    ).toBe('a-strong-random-secret-with-more-than-32-characters');
    expect(
      getCorsOrigins({
        NODE_ENV: 'production',
        CORS_ORIGIN: 'https://dashboard.example, https://admin.example',
      } as NodeJS.ProcessEnv),
    ).toEqual(['https://dashboard.example', 'https://admin.example']);
  });

  it('rejects wildcard credentialed CORS', () => {
    expect(() =>
      getCorsOrigins({ NODE_ENV: 'production', CORS_ORIGIN: '*' } as NodeJS.ProcessEnv),
    ).toThrow('cannot use *');
  });

  it('normalizes and bounds the JWT lifetime', () => {
    expect(getJwtExpiresIn({ JWT_EXPIRES_IN: '8h' } as NodeJS.ProcessEnv)).toBe(28_800);
    expect(getJwtExpiresIn({ JWT_EXPIRES_IN: '900' } as NodeJS.ProcessEnv)).toBe(900);
    expect(() =>
      getJwtExpiresIn({ JWT_EXPIRES_IN: 'forever' } as NodeJS.ProcessEnv),
    ).toThrow('JWT_EXPIRES_IN');
    expect(() =>
      getJwtExpiresIn({ JWT_EXPIRES_IN: '10s' } as NodeJS.ProcessEnv),
    ).toThrow('between 60 seconds');
  });
});
