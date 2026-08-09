import { randomUUID } from 'node:crypto';

export const APPLICATION_OPERATIONS_CHECKS = Object.freeze([
  'ADMIN_OPERATIONAL_STATUS_AVAILABLE',
  'NON_ADMIN_OPERATIONAL_STATUS_DENIED',
  'LOGIN_RATE_LIMIT_ENFORCED',
  'SAFE_METRICS_AND_ALERTS',
  'REQUEST_CORRELATION_PRESENT',
]);

export const APPLICATION_OPERATIONS_ALERT_CODES = Object.freeze([
  'DATABASE_UNREACHABLE',
  'STORAGE_UNAVAILABLE',
  'WORKER_UNAVAILABLE',
  'HTTP_SERVER_ERROR_RATE',
  'HTTP_LATENCY_ELEVATED',
  'RATE_LIMIT_ACTIVITY',
]);

function invariant(condition, code) {
  if (!condition) {
    const error = new Error(code);
    error.code = code;
    throw error;
  }
}

export function normalizeOperationsApiBase(value = 'http://127.0.0.1:3000') {
  const parsed = new URL(value);
  invariant(parsed.protocol === 'http:', 'LOCAL_HTTP_REQUIRED');
  invariant(['127.0.0.1', 'localhost', '::1'].includes(parsed.hostname), 'REMOTE_TARGET_FORBIDDEN');
  invariant(!parsed.username && !parsed.password, 'URL_CREDENTIALS_FORBIDDEN');
  invariant(!parsed.search && !parsed.hash, 'URL_QUERY_OR_FRAGMENT_FORBIDDEN');
  const pathname = parsed.pathname.replace(/\/+$/, '');
  invariant(pathname === '' || pathname === '/api/v1', 'URL_PATH_FORBIDDEN');
  parsed.pathname = '/api/v1';
  return parsed.toString().replace(/\/$/, '');
}

function safeInteger(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

function fixedAlerts(value) {
  return Array.isArray(value)
    && value.every((alert) => (
      alert
      && APPLICATION_OPERATIONS_ALERT_CODES.includes(alert.code)
      && ['CRITICAL', 'WARNING', 'INFO'].includes(alert.severity)
      && Object.keys(alert).every((key) => ['code', 'severity'].includes(key))
    ));
}

export function validateOperationalPayload(value) {
  invariant(value && typeof value === 'object' && !Array.isArray(value), 'OPERATIONS_PAYLOAD');
  invariant(['operational', 'degraded'].includes(value.status), 'OPERATIONS_STATUS');
  invariant(Number.isFinite(Date.parse(value.generatedAt)), 'OPERATIONS_GENERATED_AT');
  invariant(value.dependencies?.database === 'reachable', 'DATABASE_NOT_REACHABLE');
  invariant(value.dependencies?.storage === 'writable', 'STORAGE_NOT_WRITABLE');
  invariant(value.dependencies?.worker === 'reachable', 'WORKER_NOT_REACHABLE');
  invariant(safeInteger(value.dependencies?.activeWorkers) && value.dependencies.activeWorkers >= 1, 'WORKER_COUNT');
  invariant(safeInteger(value.telemetry?.totals?.requests), 'TOTAL_REQUESTS');
  invariant(safeInteger(value.telemetry?.totals?.writes), 'TOTAL_WRITES');
  invariant(safeInteger(value.telemetry?.totals?.rateLimitRejections), 'TOTAL_LIMITS');
  invariant(value.telemetry?.rollingWindow?.durationSeconds === 300, 'ROLLING_WINDOW');
  invariant(safeInteger(value.telemetry?.rollingWindow?.requests), 'WINDOW_REQUESTS');
  invariant(safeInteger(value.telemetry?.rollingWindow?.p95LatencyMs), 'WINDOW_LATENCY');
  invariant(fixedAlerts(value.alerts), 'ALERT_CONTRACT');
  invariant(
    value.privacy?.pathsIncluded === false
      && value.privacy?.queriesIncluded === false
      && value.privacy?.bodiesIncluded === false
      && value.privacy?.identifiersIncluded === false
      && value.privacy?.credentialsIncluded === false,
    'PRIVACY_CONTRACT',
  );
  const serialized = JSON.stringify(value);
  invariant(!/@/.test(serialized), 'EMAIL_EXPOSURE');
  invariant(!/Bearer\s+/i.test(serialized), 'TOKEN_EXPOSURE');
  return value;
}

function credentials(environment) {
  return {
    admin: {
      email: environment.ZERO2_UAT_ADMIN_EMAIL?.trim() || 'admin@zero2.local',
      password: environment.ZERO2_UAT_ADMIN_PASSWORD || 'Password123!',
    },
    readOnly: {
      email: environment.ZERO2_UAT_READ_ONLY_EMAIL?.trim() || 'viewer@zero2.local',
      password: environment.ZERO2_UAT_READ_ONLY_PASSWORD || 'Password123!',
    },
  };
}

async function request(base, path, options = {}) {
  const headers = new Headers(options.headers);
  if (options.body !== undefined) headers.set('Content-Type', 'application/json');
  const response = await fetch(`${base}${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    signal: AbortSignal.timeout(15_000),
  });
  let body = null;
  const text = await response.text();
  if (text) {
    try { body = JSON.parse(text); } catch { body = null; }
  }
  return { status: response.status, headers: response.headers, body };
}

async function login(base, account) {
  const response = await request(base, '/auth/login', {
    method: 'POST',
    body: account,
  });
  invariant(response.status === 201, 'LOGIN_FAILED');
  invariant(typeof response.body?.accessToken === 'string', 'LOGIN_TOKEN_MISSING');
  return response.body.accessToken;
}

function bearer(token) {
  return { Authorization: `Bearer ${token}` };
}

export async function runApplicationOperationsUat(options = {}) {
  const base = normalizeOperationsApiBase(
    options.apiBase ?? process.env.ZERO2_OPERATIONS_API_BASE_URL,
  );
  const accounts = options.accounts ?? credentials(process.env);
  const results = [];
  const execute = async (id, work) => {
    const startedAt = Date.now();
    await work();
    results.push({ id, outcome: 'PASS', durationMs: Date.now() - startedAt });
  };

  let adminToken;
  let initial;
  await execute('ADMIN_OPERATIONAL_STATUS_AVAILABLE', async () => {
    adminToken = await login(base, accounts.admin);
    const response = await request(base, '/health/operations', {
      headers: bearer(adminToken),
    });
    invariant(response.status === 200, 'ADMIN_OPERATIONS_DENIED');
    initial = validateOperationalPayload(response.body);
  });

  await execute('NON_ADMIN_OPERATIONAL_STATUS_DENIED', async () => {
    const token = await login(base, accounts.readOnly);
    const response = await request(base, '/health/operations', {
      headers: bearer(token),
    });
    invariant(response.status === 403, 'NON_ADMIN_OPERATIONS_ALLOWED');
  });

  await execute('LOGIN_RATE_LIMIT_ENFORCED', async () => {
    const invalidPrincipal = `batch8g-${randomUUID()}-invalid`;
    for (let index = 0; index < 15; index += 1) {
      const response = await request(base, '/auth/login', {
        method: 'POST',
        body: { email: invalidPrincipal, password: 'x' },
      });
      invariant(response.status === 400, 'LOGIN_LIMIT_EARLY_OR_VALIDATION_DRIFT');
    }
    const rejected = await request(base, '/auth/login', {
      method: 'POST',
      body: { email: invalidPrincipal, password: 'x' },
    });
    invariant(rejected.status === 429, 'LOGIN_LIMIT_NOT_ENFORCED');
    invariant(Number(rejected.headers.get('retry-after')) >= 1, 'RETRY_AFTER_MISSING');
  });

  let finalStatus;
  await execute('SAFE_METRICS_AND_ALERTS', async () => {
    const response = await request(base, '/health/operations', {
      headers: bearer(adminToken),
    });
    invariant(response.status === 200, 'OPERATIONS_REFRESH_FAILED');
    finalStatus = validateOperationalPayload(response.body);
    invariant(
      finalStatus.telemetry.totals.rateLimitRejections
        > initial.telemetry.totals.rateLimitRejections,
      'RATE_LIMIT_METRIC_NOT_ADVANCED',
    );
    invariant(
      finalStatus.alerts.some((alert) => alert.code === 'RATE_LIMIT_ACTIVITY'),
      'RATE_LIMIT_ALERT_MISSING',
    );
  });

  await execute('REQUEST_CORRELATION_PRESENT', async () => {
    const response = await request(base, '/health/operations', {
      headers: bearer(adminToken),
    });
    invariant(
      /^[A-Za-z0-9._:-]{1,128}$/.test(response.headers.get('x-request-id') ?? ''),
      'REQUEST_REFERENCE_MISSING',
    );
  });

  return {
    reportVersion: 1,
    generatedAt: new Date().toISOString(),
    acceptanceId: 'zero2-application-operations-acceptance-2026-08-10',
    scopeId: 'zero2-stage1-mvp-2026-08-09',
    purpose: 'APPLICATION_SECURITY_AND_OBSERVABILITY_ACCEPTANCE',
    persistence: 'IN_MEMORY_AGGREGATES_AND_LOCAL_SERVICE_LOGS',
    sensitiveDataIncluded: false,
    identifiersIncluded: false,
    credentialsIncluded: false,
    pathsQueriesOrBodiesIncluded: false,
    runtime: {
      apiTarget: 'LOOPBACK',
      clinicalOneCredentialsLoaded: false,
      clinicalOneEndpointsCalled: false,
    },
    checks: results,
    overall: 'PASS',
  };
}
