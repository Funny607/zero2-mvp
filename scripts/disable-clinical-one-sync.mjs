#!/usr/bin/env node

const ACKNOWLEDGEMENT = 'DISABLE_ZERO2_CLINICAL_ONE_SYNC';
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '::1']);

function required(name) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name}_REQUIRED`);
  return value;
}

function port() {
  const value = Number(process.env.API_PORT?.trim() || '3000');
  if (!Number.isSafeInteger(value) || value < 1 || value > 65_535) {
    throw new Error('API_PORT_INVALID');
  }
  return value;
}

async function request(baseUrl, path, options = {}) {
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
  if (!response.ok) throw new Error(`SYNC_DISABLE_HTTP_${response.status}`);
  return body;
}

async function main() {
  if (process.env.C1_SYNC_DISABLE_ACKNOWLEDGE !== ACKNOWLEDGEMENT) {
    throw new Error('SYNC_DISABLE_ACKNOWLEDGEMENT_REQUIRED');
  }
  const bindAddress = process.env.BIND_ADDRESS?.trim() || '127.0.0.1';
  if (!LOOPBACK.has(bindAddress)) throw new Error('LOOPBACK_BIND_REQUIRED');
  const baseUrl = `http://127.0.0.1:${port()}/api/v1`;
  const login = await request(baseUrl, '/auth/login', {
    method: 'POST',
    body: JSON.stringify({
      email: 'admin@zero2.local',
      password: required('DEMO_USER_PASSWORD'),
    }),
  });
  const token = login?.accessToken;
  if (
    typeof token !== 'string' ||
    !new Set(login?.user?.permissions ?? []).has('sync:manage')
  ) {
    throw new Error('SYNC_DISABLE_ADMIN_SESSION_INVALID');
  }
  const headers = { Authorization: `Bearer ${token}` };
  const result = await request(baseUrl, '/sync/clinical-one/schedule', {
    method: 'PATCH',
    headers,
    body: JSON.stringify({
      enabled: false,
      intervalMinutes: 60,
      overlapSeconds: 60,
      initialLookbackMinutes: 60,
    }),
  });
  if (result?.configuration?.schedule?.enabled !== false) {
    throw new Error('SYNC_SCHEDULE_DISABLE_NOT_VERIFIED');
  }
  const status = await request(baseUrl, '/sync/clinical-one/status', {
    headers,
  });
  if (
    status?.readiness?.apiGateEnabled !== false ||
    status?.configuration?.schedule?.enabled !== false
  ) {
    throw new Error('SYNC_FAIL_CLOSED_STATE_NOT_VERIFIED');
  }
  process.stdout.write(`${JSON.stringify({
    outcome: 'CLINICAL_ONE_SYNC_DISABLED',
    apiGateEnabled: false,
    automaticScheduleEnabled: false,
    credentialsRemoved: false,
    subjectDataDeleted: false,
  })}\n`);
}

void main().catch((error) => {
  const code = error instanceof Error
    ? error.message.replace(/[^A-Za-z0-9_ (),.-]/g, '').slice(0, 200)
    : 'CLINICAL_ONE_SYNC_DISABLE_FAILED';
  process.stderr.write(`${JSON.stringify({ outcome: 'FAILED', code })}\n`);
  process.exitCode = 2;
});
