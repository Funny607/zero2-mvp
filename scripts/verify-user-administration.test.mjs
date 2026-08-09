import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import {
  PROJECT_ROOT,
  validateUserAdministration,
} from './verify-user-administration.mjs';

async function json(relativePath) {
  return JSON.parse(await readFile(path.join(PROJECT_ROOT, relativePath), 'utf8'));
}

async function documents() {
  return {
    account: await json('contracts/user-administration.v1.json'),
    scope: await json('contracts/product-scope.v1.json'),
    authorization: await json('contracts/authorization.v1.json'),
    openApi: await json('contracts/openapi.v1.json'),
    package: await json('package.json'),
  };
}

test('accepts the complete local user-administration contract and implementation', async () => {
  const result = await validateUserAdministration();
  assert.equal(result.ok, true, result.errors.join('\n'));
  assert.equal(result.capabilityCount, 10);
  assert.equal(result.routeCount, 8);
});

test('rejects SSO, hard deletion, password exposure, and last-admin removal', async () => {
  const current = await documents();
  const changed = structuredClone(current);
  changed.account.authenticationMode = 'SSO';
  changed.account.safety.sso = 'INCLUDED';
  changed.account.safety.hardDelete = 'ALLOWED';
  changed.account.safety.passwordReturnedByApi = true;
  changed.account.safety.lastActiveAdministratorRemoval = 'ALLOWED';
  const result = await validateUserAdministration({ documents: changed });
  assert.equal(result.ok, false);
  assert.match(result.errors.join('\n'), /without SSO/);
  assert.match(result.errors.join('\n'), /Hard user deletion/);
  assert.match(result.errors.join('\n'), /Passwords must never/);
  assert.match(result.errors.join('\n'), /last active administrator/);
});

test('rejects user-management permission leakage to non-administrator roles', async () => {
  const current = await documents();
  const changed = structuredClone(current);
  changed.authorization.rolePermissions.READ_ONLY.push('user:manage');
  const result = await validateUserAdministration({ documents: changed });
  assert.equal(result.ok, false);
  assert.match(result.errors.join('\n'), /READ_ONLY must not receive user:manage/);
});

test('rejects hard-delete wiring and missing CI enforcement', async () => {
  const result = await validateUserAdministration({
    sources: {
      service: 'PUBLIC_USER_SELECT assertAnotherActiveAdmin SELECT pg_advisory_xact_lock(1) action: \'USER_PASSWORD_RESET\' tokenVersion: { increment: 1 } temporaryPasswordReturned: false',
      controller: '@Delete()',
      auth: 'USER_PASSWORD_CHANGED passwordReturned: false',
      guard: 'mustChangePassword',
      seed: 'update: {}',
      schema: 'mustChangePassword passwordChangedAt',
      dashboard: "view === 'users' permissions.includes('user:manage')",
      administration: 'User administration',
      workflow: 'name: incomplete',
      runtimeVerification: 'incomplete',
    },
  });
  assert.equal(result.ok, false);
  assert.match(result.errors.join('\n'), /hard deletion/);
  assert.match(result.errors.join('\n'), /void-returning advisory lock/);
  assert.match(result.errors.join('\n'), /CI must execute/);
  assert.match(result.errors.join('\n'), /runtime verification must fail closed/);
});
