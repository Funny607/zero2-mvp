#!/usr/bin/env node

const ACKNOWLEDGEMENT = 'DISABLE_ZERO2_LIVE_DEMO_SYNC';
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '::1']);

function required(name) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name}_REQUIRED`);
  return value;
}

async function main() {
  if (process.env.C1_LIVE_DEMO_ACKNOWLEDGE !== ACKNOWLEDGEMENT) {
    throw new Error('LIVE_DEMO_DISABLE_ACKNOWLEDGEMENT_REQUIRED');
  }
  const bindAddress = process.env.BIND_ADDRESS?.trim() || '127.0.0.1';
  if (!LOOPBACK.has(bindAddress)) throw new Error('LOOPBACK_BIND_REQUIRED');
  const port = Number(process.env.API_PORT?.trim() || '3000');
  if (!Number.isSafeInteger(port) || port < 1 || port > 65_535) {
    throw new Error('API_PORT_INVALID');
  }
  const baseUrl = `http://127.0.0.1:${port}/api/v1`;
  const call = async (path, options = {}) => {
    const response = await fetch(`${baseUrl}${path}`, {
      signal: AbortSignal.timeout(30_000),
      ...options,
      headers: {
        Accept: 'application/json',
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...(options.headers ?? {}),
      },
    });
    const body = await response.json().catch(() => null);
    if (!response.ok) throw new Error(`LIVE_DEMO_DISABLE_HTTP_${response.status}`);
    return body;
  };
  const login = await call('/auth/login', {
    method: 'POST',
    body: JSON.stringify({
      email: 'admin@zero2.local',
      password: required('DEMO_USER_PASSWORD'),
    }),
  });
  if (typeof login?.accessToken !== 'string') {
    throw new Error('LIVE_DEMO_ADMIN_SESSION_INVALID');
  }
  const schedule = await call('/sync/clinical-one/schedule', {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${login.accessToken}` },
    body: JSON.stringify({
      enabled: false,
      intervalMinutes: 60,
      overlapSeconds: 60,
      initialLookbackMinutes: 60,
    }),
  });
  if (schedule?.configuration?.schedule?.enabled !== false) {
    throw new Error('LIVE_DEMO_SCHEDULE_DISABLE_NOT_VERIFIED');
  }
  process.stdout.write(`${JSON.stringify({
    outcome: 'LIVE_DEMO_SCHEDULE_DISABLED',
    sensitiveValuesPrinted: false,
  })}\n`);
}

void main().catch((error) => {
  const code = error instanceof Error
    ? error.message.replace(/[^A-Za-z0-9_ (),.-]/g, '').slice(0, 200)
    : 'LIVE_DEMO_DISABLE_FAILED';
  process.stderr.write(`${JSON.stringify({ outcome: 'FAILED', code })}\n`);
  process.exitCode = 2;
});
