import assert from 'node:assert/strict';
import test from 'node:test';
import { validateApplicationOperations } from './verify-application-operations.mjs';
import {
  probes,
  verifyAuthorizationProbeCoverage,
} from './verify-backend-rc-runtime.mjs';

test('accepts the complete Batch 8G contract and implementation', async () => {
  const result = await validateApplicationOperations();
  assert.equal(result.ok, true, result.errors.join('\n'));
  assert.equal(result.capabilityCount, 9);
  assert.equal(result.alertCount, 6);
});

test('covers every frozen runtime authorization shape, including direct source access', () => {
  const coverage = verifyAuthorizationProbeCoverage();
  assert.ok(coverage.probeSignatures.includes('user:manage'));
  assert.ok(coverage.probeSignatures.includes('operations:read'));
  assert.ok(coverage.probeSignatures.includes('subject:sensitive:read'));

  for (const requiredPath of [
    '/api/v1/users',
    '/api/v1/health/operations',
    '/api/v1/subjects/{id}/sensitive-source-fields',
  ]) {
    const incompleteProbes = probes.filter(
      (probe) => probe.policy[1] !== requiredPath,
    );
    assert.throws(
      () => verifyAuthorizationProbeCoverage(undefined, incompleteProbes),
      /Runtime probes do not cover every frozen authorization policy shape/,
    );
  }
});

test('rejects central-platform claims, SSO, Clinical One activation, or identifier metrics', async () => {
  const current = await validateApplicationOperations();
  const documents = structuredClone(current.documents);
  documents.contract.safety.centralMonitoringClaimed = true;
  documents.contract.safety.productionPlatformClaimed = true;
  documents.contract.safety.clinicalOneActivated = true;
  documents.contract.safety.sso = 'INCLUDED';
  documents.contract.metrics.forbiddenDimensions = [];
  const result = await validateApplicationOperations({ documents, sources: current.sources });
  assert.equal(result.ok, false);
  assert.match(result.errors.join('\n'), /Central monitoring/);
  assert.match(result.errors.join('\n'), /Production platform/);
  assert.match(result.errors.join('\n'), /Clinical One/);
  assert.match(result.errors.join('\n'), /SSO/);
});

test('rejects operations permission leakage and undocumented mutation throttling', async () => {
  const current = await validateApplicationOperations();
  const documents = structuredClone(current.documents);
  documents.authorization.rolePermissions.READ_ONLY.push('operations:read');
  const mutation = Object.values(documents.openApi.paths)
    .flatMap((item) => ['post', 'put', 'patch', 'delete'].map((method) => item[method]).filter(Boolean))[0];
  delete mutation.responses['429'];
  const result = await validateApplicationOperations({ documents, sources: current.sources });
  assert.equal(result.ok, false);
  assert.match(result.errors.join('\n'), /READ_ONLY must not receive/);
  assert.match(result.errors.join('\n'), /must document 429/);
});

test('rejects sensitive access logging, unbounded sources, or missing CI/runtime wiring', async () => {
  const current = await validateApplicationOperations();
  const sources = structuredClone(current.sources);
  sources.middleware += '\nrequest.originalUrl; request.body;';
  sources.telemetry = 'unbounded';
  sources.workflow = 'incomplete';
  sources.windows = 'incomplete';
  const result = await validateApplicationOperations({ documents: current.documents, sources });
  assert.equal(result.ok, false);
  assert.match(result.errors.join('\n'), /must not access paths/);
  assert.match(result.errors.join('\n'), /TELEMETRY_WINDOW_SECONDS/);
  assert.match(result.errors.join('\n'), /CI must execute/);
  assert.match(result.errors.join('\n'), /Windows Batch 8G/);
});
