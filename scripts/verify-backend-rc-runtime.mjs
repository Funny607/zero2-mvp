import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { performance } from 'node:perf_hooks';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = join(SCRIPT_DIR, '..');
const authorization = JSON.parse(
  await readFile(join(PROJECT_ROOT, 'contracts/authorization.v1.json'), 'utf8'),
);
const baseUrl = (process.env.ZERO2_RC_BASE_URL || 'http://127.0.0.1:3000/api/v1').replace(
  /\/$/,
  '',
);
const password =
  process.env.ZERO2_RC_PASSWORD ||
  process.env.DEMO_USER_PASSWORD ||
  'Password123!';
const requestTimeoutMs = boundedInteger(
  'ZERO2_RC_REQUEST_TIMEOUT_MS',
  30_000,
  1_000,
  120_000,
);
const performanceRequests = boundedInteger(
  'ZERO2_RC_PERFORMANCE_REQUESTS',
  160,
  20,
  5_000,
);
const performanceConcurrency = boundedInteger(
  'ZERO2_RC_PERFORMANCE_CONCURRENCY',
  8,
  1,
  100,
);
const performanceP95BudgetMs = boundedInteger(
  'ZERO2_RC_PERFORMANCE_P95_MS',
  1_000,
  50,
  30_000,
);
const performanceMinimumRps = boundedNumber(
  'ZERO2_RC_PERFORMANCE_MIN_RPS',
  10,
  0.1,
  10_000,
);
const missingId = '00000000-0000-4000-8000-000000000001';

const users = [
  { role: 'ADMIN', email: process.env.ZERO2_RC_ADMIN_EMAIL || 'admin@zero2.local' },
  {
    role: 'DATA_MANAGER',
    email: process.env.ZERO2_RC_DATA_MANAGER_EMAIL || 'data.manager@zero2.local',
  },
  {
    role: 'NCC_MONITOR',
    email: process.env.ZERO2_RC_MONITOR_EMAIL || 'monitor@zero2.local',
  },
  { role: 'AUDITOR', email: process.env.ZERO2_RC_AUDITOR_EMAIL || 'auditor@zero2.local' },
  { role: 'READ_ONLY', email: process.env.ZERO2_RC_VIEWER_EMAIL || 'viewer@zero2.local' },
];

function boundedInteger(name, fallback, minimum, maximum) {
  const value = Number(process.env[name] || fallback);
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) {
    throw new Error(`${name} must be an integer from ${minimum} to ${maximum}`);
  }
  return value;
}

function boundedNumber(name, fallback, minimum, maximum) {
  const value = Number(process.env[name] || fallback);
  if (!Number.isFinite(value) || value < minimum || value > maximum) {
    throw new Error(`${name} must be a number from ${minimum} to ${maximum}`);
  }
  return value;
}

async function call(path, options = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), requestTimeoutMs);
  const headers = new Headers(options.headers);
  headers.set('Accept', options.accept || 'application/json');
  if (options.token) headers.set('Authorization', `Bearer ${options.token}`);
  let body;
  if (options.body !== undefined) {
    headers.set('Content-Type', 'application/json');
    body = JSON.stringify(options.body);
  }
  const startedAt = performance.now();
  try {
    const response = await fetch(`${baseUrl}${path}`, {
      method: options.method || 'GET',
      headers,
      body,
      signal: controller.signal,
    });
    const contentType = response.headers.get('content-type') || '';
    const raw = await response.text();
    let payload = raw;
    if (contentType.includes('json') && raw) {
      try {
        payload = JSON.parse(raw);
      } catch {
        throw new Error(`${options.method || 'GET'} ${path} returned invalid JSON`);
      }
    }
    return {
      status: response.status,
      headers: response.headers,
      payload,
      durationMs: performance.now() - startedAt,
    };
  } finally {
    clearTimeout(timeout);
  }
}

function assertSecurityHeaders(response, label) {
  assert.equal(response.headers.get('cache-control'), 'no-store', `${label}: cache-control`);
  assert.equal(response.headers.get('pragma'), 'no-cache', `${label}: pragma`);
  assert.equal(
    response.headers.get('x-content-type-options'),
    'nosniff',
    `${label}: x-content-type-options`,
  );
  assert.equal(response.headers.get('referrer-policy'), 'no-referrer', `${label}: referrer-policy`);
}

function assertProblem(response, status, label) {
  assert.equal(response.status, status, `${label}: ${JSON.stringify(response.payload)}`);
  assert.match(response.headers.get('content-type') || '', /application\/problem\+json/);
  assert.equal(response.payload.status, status);
  for (const key of ['type', 'title', 'detail', 'instance', 'requestId', 'timestamp']) {
    assert.ok(response.payload[key], `${label}: missing ${key}`);
  }
}

function sortedJson(value) {
  return JSON.stringify([...value].sort());
}

function routePolicy(method, path, document = authorization) {
  const policy = document.routes.find(
    (route) => route.method === method && route.path === path,
  );
  assert.ok(policy, `Frozen authorization policy missing for ${method} ${path}`);
  return policy;
}

function policySignature(policy) {
  if (policy.public) return 'public';
  if (policy.authenticatedOnly) return 'authenticated-only';
  return policy.permissions.join(',');
}

export const probes = [
  {
    policy: ['GET', '/api/v1/auth/me'],
    request: { method: 'GET', path: '/auth/me' },
  },
  {
    policy: ['GET', '/api/v1/health/operations'],
    request: { method: 'GET', path: '/health/operations' },
  },
  {
    policy: ['GET', '/api/v1/audit'],
    request: { method: 'GET', path: '/audit?take=1' },
  },
  {
    policy: ['POST', '/api/v1/configurations/profiles'],
    request: { method: 'POST', path: '/configurations/profiles', body: {} },
  },
  {
    policy: ['GET', '/api/v1/configurations'],
    request: { method: 'GET', path: '/configurations' },
  },
  {
    policy: ['POST', '/api/v1/configurations/{profileKey}/query/subjects'],
    request: {
      method: 'POST',
      path: '/configurations/subject-dashboard/query/subjects',
      body: { filters: [], page: 1, pageSize: 1 },
    },
  },
  {
    policy: ['GET', '/api/v1/export/subjects'],
    request: { method: 'GET', path: '/export/subjects?page=1&pageSize=1', accept: 'text/csv' },
  },
  {
    policy: ['GET', '/api/v1/import/batches'],
    request: { method: 'GET', path: '/import/batches' },
  },
  {
    policy: ['POST', '/api/v1/subjects/{subjectId}/reports/rebuild'],
    request: { method: 'POST', path: `/subjects/${missingId}/reports/rebuild` },
  },
  {
    policy: ['GET', '/api/v1/subjects/{subjectId}/reports'],
    request: { method: 'GET', path: `/subjects/${missingId}/reports` },
  },
  {
    policy: ['POST', '/api/v1/saved-filters'],
    request: { method: 'POST', path: '/saved-filters', body: {} },
  },
  {
    policy: ['GET', '/api/v1/saved-filters'],
    request: { method: 'GET', path: '/saved-filters?profileKey=subject-dashboard' },
  },
  {
    policy: ['GET', '/api/v1/saved-filters/{id}/export/subjects'],
    request: { method: 'GET', path: `/saved-filters/${missingId}/export/subjects` },
  },
  {
    policy: ['POST', '/api/v1/jobs/recalculate-status'],
    request: { method: 'POST', path: '/jobs/recalculate-status', body: { unexpected: true } },
  },
  {
    policy: ['GET', '/api/v1/subjects/{id}/history'],
    request: { method: 'GET', path: `/subjects/${missingId}/history?page=1&pageSize=1` },
  },
  {
    policy: ['GET', '/api/v1/subjects'],
    request: { method: 'GET', path: '/subjects?page=1&pageSize=1' },
  },
  {
    policy: ['GET', '/api/v1/subjects/{id}/sensitive-source-fields'],
    request: {
      method: 'GET',
      path: `/subjects/${missingId}/sensitive-source-fields`,
    },
  },
  {
    policy: ['PATCH', '/api/v1/subjects/{id}/manual-fields'],
    request: {
      method: 'PATCH',
      path: `/subjects/${missingId}/manual-fields`,
      body: {
        fields: [{ key: 'nsc', value: 'RC-PROBE' }],
        reason: 'Phase 6 authorization probe against a nonexistent subject',
      },
    },
  },
  {
    policy: ['PATCH', '/api/v1/sync/clinical-one/schedule'],
    request: {
      method: 'PATCH',
      path: '/sync/clinical-one/schedule',
      body: {
        enabled: true,
        intervalMinutes: 0,
        overlapSeconds: 0,
        initialLookbackMinutes: 0,
      },
    },
  },
  {
    policy: ['GET', '/api/v1/sync/clinical-one/status'],
    request: { method: 'GET', path: '/sync/clinical-one/status' },
  },
  {
    policy: ['POST', '/api/v1/sync/clinical-one/runs'],
    request: {
      method: 'POST',
      path: '/sync/clinical-one/runs',
      body: { execution: 'NOT_A_REAL_EXECUTION' },
    },
  },
  {
    policy: ['GET', '/api/v1/users'],
    request: { method: 'GET', path: '/users?page=1&pageSize=1' },
  },
];

export function verifyAuthorizationProbeCoverage(
  document = authorization,
  runtimeProbes = probes,
) {
  const frozenSignatures = new Set(
    document.routes
      .filter((route) => !route.public)
      .map(policySignature),
  );
  const probeSignatures = new Set(
    runtimeProbes.map((probe) => {
      const [method, path] = probe.policy;
      return policySignature(routePolicy(method, path, document));
    }),
  );
  const sortedFrozenSignatures = [...frozenSignatures].sort();
  const sortedProbeSignatures = [...probeSignatures].sort();
  assert.deepEqual(
    sortedProbeSignatures,
    sortedFrozenSignatures,
    'Runtime probes do not cover every frozen authorization policy shape',
  );
  return {
    frozenSignatures: sortedFrozenSignatures,
    probeSignatures: sortedProbeSignatures,
  };
}

async function loginUsers() {
  const sessions = new Map();
  for (const user of users) {
    const response = await call('/auth/login', {
      method: 'POST',
      body: { email: user.email, password },
    });
    assert.ok([200, 201].includes(response.status), `${user.role} login failed`);
    assertSecurityHeaders(response, `${user.role} login`);
    assert.ok(response.payload.accessToken, `${user.role} login returned no token`);
    assert.equal(response.payload.user.role, user.role);
    assert.equal(
      sortedJson(response.payload.user.permissions),
      sortedJson(authorization.rolePermissions[user.role]),
      `${user.role} login permission list drifted`,
    );
    assert.equal('password' in response.payload.user, false);
    sessions.set(user.role, response.payload.accessToken);
  }
  return sessions;
}

async function verifyPublicAndSecurityContracts() {
  const live = await call('/health/live');
  assert.equal(live.status, 200);
  assert.deepEqual(live.payload, { status: 'ok' });
  assertSecurityHeaders(live, 'public liveness');

  const ready = await call('/health/ready');
  assert.equal(ready.status, 200);
  assert.deepEqual(ready.payload, {
    status: 'ready',
    database: 'reachable',
    storage: 'writable',
  });

  const system = await call('/health/system');
  assert.equal(system.status, 200);
  assert.equal(system.payload.status, 'operational');
  assert.equal(system.payload.database, 'reachable');
  assert.equal(system.payload.storage, 'writable');
  assert.equal(system.payload.worker, 'reachable');

  const missingToken = await call('/subjects?page=1&pageSize=1');
  assertProblem(missingToken, 401, 'missing token');
  assertSecurityHeaders(missingToken, 'missing token');

  const badToken = await call('/subjects?page=1&pageSize=1', { token: 'bad.token.value' });
  assertProblem(badToken, 401, 'invalid token');

  const invalidLogin = await call('/auth/login', {
    method: 'POST',
    body: { email: 'not-an-email', password: 'x', unexpected: true },
  });
  assertProblem(invalidLogin, 400, 'invalid login DTO');

  const hostileCors = await call('/subjects?page=1&pageSize=1', {
    method: 'OPTIONS',
    headers: {
      Origin: 'https://untrusted.invalid',
      'Access-Control-Request-Method': 'GET',
    },
  });
  assert.equal(
    hostileCors.headers.get('access-control-allow-origin'),
    null,
    'Untrusted CORS origin was reflected',
  );
}

function assertNoSensitiveKeys(value, location = 'response') {
  if (Array.isArray(value)) {
    value.forEach((entry, index) => assertNoSensitiveKeys(entry, `${location}[${index}]`));
    return;
  }
  if (!value || typeof value !== 'object') return;
  for (const [key, entry] of Object.entries(value)) {
    assert.doesNotMatch(
      key,
      /^(?:password|passwordHash|secret|clientSecret|accessToken|authorization)$/i,
      `${location}.${key} is sensitive`,
    );
    assertNoSensitiveKeys(entry, `${location}.${key}`);
  }
}

async function verifyResponseContracts(adminToken) {
  const me = await call('/auth/me', { token: adminToken });
  assert.equal(me.status, 200);
  assert.deepEqual(Object.keys(me.payload), ['user']);
  for (const key of ['id', 'email', 'name', 'role', 'permissions']) {
    assert.ok(key in me.payload.user, `auth/me is missing ${key}`);
  }

  const subjects = await call('/subjects?page=1&pageSize=10&showHidden=true', {
    token: adminToken,
  });
  assert.equal(subjects.status, 200);
  assert.ok(Array.isArray(subjects.payload.data));
  assert.ok(subjects.payload.pagination);
  for (const key of ['page', 'pageSize', 'total', 'totalPages']) {
    assert.ok(key in subjects.payload.pagination, `subject pagination is missing ${key}`);
  }
  if (subjects.payload.data.length > 0) {
    for (const key of [
      'id',
      'subjectNumber',
      'siteCode',
      'overallStatus',
      'trafficLight',
      'isHidden',
      'updatedAt',
    ]) {
      assert.ok(key in subjects.payload.data[0], `subject row is missing ${key}`);
    }
  }

  const dashboard = await call('/dashboard/summary', { token: adminToken });
  assert.equal(dashboard.status, 200);
  for (const key of [
    'totalSubjects',
    'complete',
    'pending',
    'missing',
    'overdue',
    'notApplicable',
    'lastSyncAt',
  ]) {
    assert.ok(key in dashboard.payload, `dashboard summary is missing ${key}`);
  }

  const configurations = await call('/configurations', { token: adminToken });
  assert.equal(configurations.status, 200);
  assert.ok(Array.isArray(configurations.payload));

  const sidebar = await call('/saved-filters/sidebar?profileKey=subject-dashboard', {
    token: adminToken,
  });
  assert.equal(sidebar.status, 200);
  assert.ok(sidebar.payload.contract);
  assert.ok(sidebar.payload.savedFilters);

  const sync = await call('/sync/clinical-one/status', { token: adminToken });
  assert.equal(sync.status, 200);
  for (const key of ['configuration', 'readiness']) {
    assert.ok(key in sync.payload, `sync status is missing ${key}`);
  }
  assertNoSensitiveKeys(sync.payload, 'sync status');
}

async function verifyAuthorizationMatrix(sessions) {
  verifyAuthorizationProbeCoverage();

  let decisions = 0;
  for (const user of users) {
    const token = sessions.get(user.role);
    for (const probe of probes) {
      const policy = routePolicy(...probe.policy);
      const response = await call(probe.request.path, {
        ...probe.request,
        token,
      });
      const shouldAllow = policy.allowedRoles.includes(user.role);
      if (shouldAllow) {
        assert.notEqual(response.status, 401, `${user.role} unexpectedly unauthenticated`);
        assert.notEqual(
          response.status,
          403,
          `${user.role} unexpectedly forbidden for ${policy.method} ${policy.path}`,
        );
        assert.ok(
          response.status < 500,
          `${user.role} received ${response.status} for ${policy.method} ${policy.path}`,
        );
      } else {
        assertProblem(
          response,
          403,
          `${user.role} denial for ${policy.method} ${policy.path}`,
        );
      }
      decisions += 1;
    }
  }
  console.log(`Role authorization verified: ${decisions} runtime decisions across 5 roles.`);
}

function percentile(values, fraction) {
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.max(0, Math.ceil(sorted.length * fraction) - 1)];
}

async function verifyPerformance(adminToken) {
  const endpoints = [
    '/health/live',
    '/subjects?page=1&pageSize=20',
    '/dashboard/summary',
    '/configurations',
  ];
  for (const endpoint of endpoints) {
    const warmup = await call(endpoint, { token: adminToken });
    assert.equal(warmup.status, 200, `Performance warm-up failed for ${endpoint}`);
  }

  const durations = [];
  const failures = [];
  let nextIndex = 0;
  const startedAt = performance.now();
  async function worker() {
    while (true) {
      const index = nextIndex;
      nextIndex += 1;
      if (index >= performanceRequests) return;
      const endpoint = endpoints[index % endpoints.length];
      const response = await call(endpoint, { token: adminToken });
      durations.push(response.durationMs);
      if (response.status !== 200) failures.push(`${endpoint}: ${response.status}`);
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(performanceConcurrency, performanceRequests) }, worker),
  );
  const elapsedMs = performance.now() - startedAt;
  const p50 = percentile(durations, 0.5);
  const p95 = percentile(durations, 0.95);
  const p99 = percentile(durations, 0.99);
  const requestsPerSecond = performanceRequests / (elapsedMs / 1_000);
  assert.deepEqual(failures, [], `Performance requests failed: ${failures.slice(0, 5).join(', ')}`);
  assert.ok(
    p95 <= performanceP95BudgetMs,
    `Performance p95 ${p95.toFixed(1)}ms exceeds ${performanceP95BudgetMs}ms`,
  );
  assert.ok(
    requestsPerSecond >= performanceMinimumRps,
    `Throughput ${requestsPerSecond.toFixed(1)} req/s is below ${performanceMinimumRps}`,
  );
  console.log(
    `Performance baseline passed: ${performanceRequests} requests, ` +
      `${requestsPerSecond.toFixed(1)} req/s, p50=${p50.toFixed(1)}ms, ` +
      `p95=${p95.toFixed(1)}ms, p99=${p99.toFixed(1)}ms.`,
  );
}

async function main() {
  console.log('[1/5] Verifying public, authentication, header, DTO, and CORS contracts');
  await verifyPublicAndSecurityContracts();
  console.log('[2/5] Authenticating all five frozen roles without printing tokens');
  const sessions = await loginUsers();
  console.log('[3/5] Verifying fixed high-value response signatures');
  await verifyResponseContracts(sessions.get('ADMIN'));
  console.log('[4/5] Verifying every distinct authorization policy across all roles');
  await verifyAuthorizationMatrix(sessions);
  console.log('[5/5] Running bounded read-only performance baseline');
  await verifyPerformance(sessions.get('ADMIN'));
  console.log('ZERO2 backend Release Candidate runtime verification passed.');
}

const isMain = Boolean(
  process.argv[1]
  && pathToFileURL(resolve(process.argv[1])).href === import.meta.url,
);

if (isMain) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.stack || error.message : error);
    process.exitCode = 1;
  });
}
