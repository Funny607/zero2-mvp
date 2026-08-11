import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import {
  PROJECT_ROOT,
  validateProductScope,
} from './verify-product-scope.mjs';

async function json(relativePath) {
  return JSON.parse(await readFile(path.join(PROJECT_ROOT, relativePath), 'utf8'));
}

async function documents() {
  return {
    scope: await json('contracts/product-scope.v1.json'),
    traceability: await json('contracts/requirements-traceability.v1.json'),
    openApi: await json('contracts/openapi.v1.json'),
    authorization: await json('contracts/authorization.v1.json'),
    package: await json('package.json'),
  };
}

function clone(value) {
  return structuredClone(value);
}

test('accepts the approved current Stage 1 scope and complete evidence map', async () => {
  const report = await validateProductScope();
  assert.equal(report.ok, true, report.errors.join('\n'));
  assert.equal(report.requirementCount, 27);
  assert.ok(report.tracedApiOperationCount > 20);
});

test('rejects SSO, Stage 3, or additional local subject writes entering current scope', async () => {
  const current = await documents();
  const changed = clone(current);
  changed.scope.authentication.sso = 'CURRENT_DELIVERY';
  changed.scope.stages.stage3 = 'CURRENT_DELIVERY';
  changed.scope.dataAuthority.localWritableSubjectFields.push('central_review_due_date');

  const report = await validateProductScope({ documents: changed });
  assert.equal(report.ok, false);
  assert.match(report.errors.join('\n'), /SSO must remain excluded/);
  assert.match(report.errors.join('\n'), /Stage 3 must remain excluded/);
  assert.match(report.errors.join('\n'), /NSC Assignment must remain the only/);
});

test('rejects fabricated Clinical One acceptance or a production authorization', async () => {
  const current = await documents();
  const changed = clone(current);
  changed.scope.clinicalOneActivation.normalIncrementalAcceptance = 'PASS';
  changed.scope.clinicalOneActivation.currentlyApprovedRealApiOperations.push(
    'PRODUCTION',
  );
  changed.scope.clinicalOneActivation.unapprovedOperations = [];
  changed.traceability.entries.find(
    (entry) => entry.requirementId === 'C1-NORMAL-INCREMENTAL-ACCEPTANCE',
  ).status = 'DELIVERED';

  const report = await validateProductScope({ documents: changed });
  assert.equal(report.ok, false);
  assert.match(report.errors.join('\n'), /pending event evidence/);
  assert.match(report.errors.join('\n'), /exact TEST live-sync set/);
  assert.match(report.errors.join('\n'), /Production Clinical One synchronization must remain unapproved/);
  assert.match(report.errors.join('\n'), /traceability status must remain PENDING_EXTERNAL_EVIDENCE/);
});

test('rejects missing evidence anchors and API operations absent from the frozen contract', async () => {
  const current = await documents();
  const changed = clone(current);
  const authentication = changed.traceability.entries.find(
    (entry) => entry.requirementId === 'AUTH-LOCAL-JWT',
  );
  authentication.verification[0].contains.push('this test does not exist');
  authentication.apiOperations.push('POST /api/v1/auth/sso');

  const report = await validateProductScope({ documents: changed });
  assert.equal(report.ok, false);
  assert.match(report.errors.join('\n'), /anchor not found/);
  assert.match(report.errors.join('\n'), /absent from the frozen contract/);
});

test('rejects role or version drift against the frozen contracts', async () => {
  const current = await documents();
  const changed = clone(current);
  changed.authorization.rolePermissions.READ_ONLY.push('subject:write');
  changed.authorization.rolePermissions.NCC_MONITOR.push('import:manage');
  changed.authorization.rolePermissions.NCC_MONITOR.push('subject:sensitive:read');
  changed.package.version = '2.8.0-unreviewed';

  const report = await validateProductScope({ documents: changed });
  assert.equal(report.ok, false);
  assert.match(report.errors.join('\n'), /READ_ONLY must not receive subject:write/);
  assert.match(report.errors.join('\n'), /NCC_MONITOR must not receive import:manage/);
  assert.match(report.errors.join('\n'), /NCC_MONITOR must not receive subject:sensitive:read/);
  assert.match(report.errors.join('\n'), /Application versions must match/);
});
