import assert from 'node:assert/strict';
import test from 'node:test';
import {
  APPLICATION_OPERATIONS_CHECKS,
  normalizeOperationsApiBase,
  validateOperationalPayload,
} from './application-operations-uat.mjs';
import { validateApplicationOperationsReport } from './verify-application-operations-report.mjs';

function operationalPayload() {
  return {
    status: 'operational',
    generatedAt: '2026-08-10T00:00:00.000Z',
    dependencies: {
      database: 'reachable',
      storage: 'writable',
      worker: 'reachable',
      activeWorkers: 1,
    },
    telemetry: {
      process: { uptimeSeconds: 30, inFlightRequests: 1 },
      totals: { requests: 20, writes: 4, successfulResponses: 18, clientErrorResponses: 2, serverErrorResponses: 0, rateLimitRejections: 1 },
      rollingWindow: { durationSeconds: 300, requests: 20, writes: 4, clientErrors: 2, serverErrors: 0, serverErrorPercent: 0, averageLatencyMs: 12, p95LatencyMs: 30, rateLimitRejections: 1 },
      lastRequestAt: '2026-08-10T00:00:00.000Z',
    },
    alerts: [{ code: 'RATE_LIMIT_ACTIVITY', severity: 'INFO' }],
    privacy: { pathsIncluded: false, queriesIncluded: false, bodiesIncluded: false, identifiersIncluded: false, credentialsIncluded: false },
  };
}

function report() {
  return {
    reportVersion: 1,
    generatedAt: '2026-08-10T00:00:00.000Z',
    acceptanceId: 'zero2-application-operations-acceptance-2026-08-10',
    scopeId: 'zero2-stage1-mvp-2026-08-09',
    purpose: 'APPLICATION_SECURITY_AND_OBSERVABILITY_ACCEPTANCE',
    persistence: 'IN_MEMORY_AGGREGATES_AND_LOCAL_SERVICE_LOGS',
    sensitiveDataIncluded: false,
    identifiersIncluded: false,
    credentialsIncluded: false,
    pathsQueriesOrBodiesIncluded: false,
    runtime: { apiTarget: 'LOOPBACK', clinicalOneCredentialsLoaded: false, clinicalOneEndpointsCalled: false },
    checks: APPLICATION_OPERATIONS_CHECKS.map((id) => ({ id, outcome: 'PASS', durationMs: 1 })),
    overall: 'PASS',
  };
}

test('normalizes only credential-free loopback API targets', () => {
  assert.equal(normalizeOperationsApiBase('http://127.0.0.1:3000'), 'http://127.0.0.1:3000/api/v1');
  assert.equal(normalizeOperationsApiBase('http://localhost:3000/api/v1/'), 'http://localhost:3000/api/v1');
  assert.throws(() => normalizeOperationsApiBase('https://127.0.0.1:3000'), /LOCAL_HTTP/);
  assert.throws(() => normalizeOperationsApiBase('http://example.test:3000'), /REMOTE_TARGET/);
  assert.throws(() => normalizeOperationsApiBase('http://user:secret@127.0.0.1:3000'), /URL_CREDENTIALS/);
  assert.throws(() => normalizeOperationsApiBase('http://127.0.0.1:3000/private'), /URL_PATH/);
});

test('accepts only privacy-minimized fixed operational payloads', () => {
  assert.equal(validateOperationalPayload(operationalPayload()).status, 'operational');
  const exposed = operationalPayload();
  exposed.email = 'forbidden@example.test';
  assert.throws(() => validateOperationalPayload(exposed), /EMAIL_EXPOSURE/);
  const badAlert = operationalPayload();
  badAlert.alerts = [{ code: 'SUBJECT_SPECIFIC_ALERT', severity: 'INFO' }];
  assert.throws(() => validateOperationalPayload(badAlert), /ALERT_CONTRACT/);
});

test('accepts a complete sanitized Batch 8G PASS report', () => {
  const result = validateApplicationOperationsReport(report());
  assert.equal(result.ok, true, result.errors.join('\n'));
  assert.equal(result.checkCount, 5);
});

test('rejects failed, reordered, or sensitive Batch 8G evidence', () => {
  const changed = report();
  changed.checks.reverse();
  changed.checks[0].outcome = 'FAIL';
  changed.checks[0].email = 'forbidden@example.test';
  changed.overall = 'FAILED';
  const result = validateApplicationOperationsReport(changed);
  assert.equal(result.ok, false);
  assert.match(result.errors.join('\n'), /Check order/);
  assert.match(result.errors.join('\n'), /Every fixed check/);
  assert.match(result.errors.join('\n'), /forbidden key: email/);
  assert.match(result.errors.join('\n'), /email address/);
});
