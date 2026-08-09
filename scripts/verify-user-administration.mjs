import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SCRIPT_DIRECTORY = path.dirname(fileURLToPath(import.meta.url));
export const PROJECT_ROOT = path.resolve(SCRIPT_DIRECTORY, '..');

const EXPECTED_ROLES = Object.freeze([
  'ADMIN',
  'NCC_MONITOR',
  'READ_ONLY',
  'DATA_MANAGER',
  'AUDITOR',
]);

const EXPECTED_CAPABILITIES = Object.freeze([
  'ADMIN_LIST_SEARCH_AND_PAGINATE',
  'ADMIN_CREATE_WITH_TEMPORARY_PASSWORD',
  'ADMIN_EDIT_NAME_AND_ROLE',
  'ADMIN_ACTIVATE_AND_DEACTIVATE',
  'ADMIN_RESET_PASSWORD',
  'AUTHENTICATED_SELF_PASSWORD_CHANGE',
  'FORCED_PASSWORD_CHANGE_BEFORE_WORKSPACE',
  'SESSION_REVOCATION_ON_SECURITY_CHANGE',
  'LAST_ACTIVE_ADMIN_PROTECTION',
  'REDACTED_ACCOUNT_AUDIT',
]);

const EXPECTED_ROUTES = Object.freeze([
  'POST /api/v1/auth/change-password',
  'GET /api/v1/users',
  'POST /api/v1/users',
  'GET /api/v1/users/{id}',
  'PATCH /api/v1/users/{id}',
  'POST /api/v1/users/{id}/activate',
  'POST /api/v1/users/{id}/deactivate',
  'POST /api/v1/users/{id}/reset-password',
]);

function arraysEqual(left, right) {
  return Array.isArray(left)
    && Array.isArray(right)
    && left.length === right.length
    && left.every((value, index) => value === right[index]);
}

function add(errors, condition, message) {
  if (!condition) errors.push(message);
}

async function json(root, relativePath) {
  return JSON.parse(await readFile(path.join(root, relativePath), 'utf8'));
}

async function loadDocuments(root) {
  return {
    account: await json(root, 'contracts/user-administration.v1.json'),
    scope: await json(root, 'contracts/product-scope.v1.json'),
    authorization: await json(root, 'contracts/authorization.v1.json'),
    openApi: await json(root, 'contracts/openapi.v1.json'),
    package: await json(root, 'package.json'),
  };
}

async function loadSources(root) {
  return {
    service: await readFile(path.join(root, 'src/users/users.service.ts'), 'utf8'),
    controller: await readFile(path.join(root, 'src/users/users.controller.ts'), 'utf8'),
    auth: await readFile(path.join(root, 'src/modules/auth.service.ts'), 'utf8'),
    guard: await readFile(path.join(root, 'src/common/guards/password-change-required.guard.ts'), 'utf8'),
    seed: await readFile(path.join(root, 'prisma/seed.ts'), 'utf8'),
    schema: await readFile(path.join(root, 'prisma/schema.prisma'), 'utf8'),
    dashboard: await readFile(path.join(root, 'web/src/Zero2Dashboard.tsx'), 'utf8'),
    administration: await readFile(path.join(root, 'web/src/UserAdministration.tsx'), 'utf8'),
    workflow: await readFile(path.join(root, '.github/workflows/ci.yml'), 'utf8'),
    runtimeVerification: await readFile(path.join(root, 'scripts/verify_batch8e_runtime.ps1'), 'utf8'),
  };
}

function validateContract(documents, errors) {
  const account = documents.account;
  const scopeRequirement = documents.scope?.requirements?.find(
    (item) => item.id === 'USER-ADMIN-LOCAL',
  );
  add(errors, account?.schemaVersion === 1, 'User administration schemaVersion must be 1.');
  add(
    errors,
    account?.scopeId === documents.scope?.scopeId,
    'User administration and product scope IDs must match.',
  );
  add(
    errors,
    account?.applicationVersion === documents.package?.version,
    'User administration and package versions must match.',
  );
  add(
    errors,
    account?.authenticationMode === 'LOCAL_PASSWORD_JWT_NO_SSO',
    'User administration must remain local-password JWT without SSO.',
  );
  add(errors, account?.permission === 'user:manage', 'The administration permission must remain user:manage.');
  add(errors, account?.administratorRole === 'ADMIN', 'Only ADMIN may administer users.');
  add(errors, arraysEqual(account?.managedRoles, EXPECTED_ROLES), 'Managed local roles have drifted.');
  add(errors, arraysEqual(account?.capabilities, EXPECTED_CAPABILITIES), 'User administration capabilities have drifted.');
  add(errors, arraysEqual(account?.routes, EXPECTED_ROUTES), 'User administration routes have drifted.');
  add(errors, scopeRequirement?.status === 'DELIVERED', 'Local user administration must be delivered current scope.');

  const safety = account?.safety;
  add(errors, safety?.hardDelete === 'FORBIDDEN', 'Hard user deletion must remain forbidden.');
  add(errors, safety?.selfDeactivation === 'FORBIDDEN', 'Administrator self-deactivation must remain forbidden.');
  add(errors, safety?.lastActiveAdministratorRemoval === 'FORBIDDEN', 'The last active administrator must be protected.');
  add(errors, safety?.passwordReturnedByApi === false, 'Passwords must never be returned by the API.');
  add(errors, safety?.passwordOrIdentityInAuditSnapshots === false, 'Password and identity audit snapshots must remain excluded.');
  add(errors, safety?.tokenVersionReturnedByApi === false, 'Token versions must not be returned by the API.');
  add(errors, safety?.temporaryPasswordRequiresChange === true, 'Temporary passwords must require change.');
  add(errors, safety?.roleActiveOrPasswordChangeRevokesSessions === true, 'Security changes must revoke sessions.');
  add(errors, safety?.seedOverwritesManagedAccounts === false, 'Seed must not overwrite managed accounts.');
  add(errors, safety?.sso === 'EXCLUDED', 'SSO must remain excluded.');

  const adminPermissions = documents.authorization?.rolePermissions?.ADMIN ?? [];
  add(errors, adminPermissions.includes('user:manage'), 'ADMIN must receive user:manage.');
  for (const role of EXPECTED_ROLES.filter((role) => role !== 'ADMIN')) {
    add(
      errors,
      !(documents.authorization?.rolePermissions?.[role] ?? []).includes('user:manage'),
      `${role} must not receive user:manage.`,
    );
  }
  for (const operation of EXPECTED_ROUTES) {
    const [, method, route] = /^(GET|POST|PATCH) (\/api\/v1\/\S+)$/.exec(operation) ?? [];
    add(
      errors,
      Boolean(documents.openApi?.paths?.[route]?.[method?.toLowerCase()]),
      `Frozen OpenAPI is missing ${operation}.`,
    );
  }
}

function validateWiring(documents, sources, errors) {
  const scripts = documents.package?.scripts ?? {};
  add(errors, scripts['account:check'] === 'node scripts/verify-user-administration.mjs', 'account:check is missing.');
  add(errors, scripts['verify:batch8e'] === 'npm run verify:batch8d && npm run account:check', 'verify:batch8e wiring is invalid.');
  add(errors, scripts['test:foundation']?.includes('verify-user-administration.test.mjs'), 'Batch 8E tests must run in the foundation gate.');

  for (const anchor of [
    'PUBLIC_USER_SELECT',
    'assertAnotherActiveAdmin',
    'pg_try_advisory_xact_lock',
    'AS "acquired"',
    "action: 'USER_PASSWORD_RESET'",
    'tokenVersion: { increment: 1 }',
    'temporaryPasswordReturned: false',
  ]) add(errors, sources.service.includes(anchor), `Users service is missing safety anchor: ${anchor}.`);
  add(
    errors,
    !/SELECT\s+pg_advisory_xact_lock\s*\(/.test(sources.service),
    'Account lifecycle locking must not deserialize the void-returning advisory lock function.',
  );
  add(errors, !sources.controller.includes('@Delete'), 'User administration must not expose hard deletion.');
  add(errors, sources.auth.includes('USER_PASSWORD_CHANGED'), 'Self-service password change audit is missing.');
  add(errors, sources.auth.includes('passwordReturned: false'), 'Self-service password response must omit password material.');
  add(errors, sources.guard.includes('mustChangePassword'), 'Forced password-change guard is missing.');
  add(errors, sources.seed.includes('update: {}'), 'Seed must preserve managed account state.');
  add(errors, sources.schema.includes('mustChangePassword'), 'User forced-change persistence is missing.');
  add(errors, sources.schema.includes('passwordChangedAt'), 'User password-change timestamp is missing.');
  add(errors, sources.administration.includes('User administration'), 'Accepted UI is missing user administration.');
  add(
    errors,
    sources.dashboard.includes("view === 'users'")
      && sources.dashboard.includes("permissions.includes('user:manage')"),
    'Accepted navigation must permission-gate user administration.',
  );
  add(errors, sources.workflow.includes('npm run account:check'), 'CI must execute the Batch 8E contract gate.');
  add(
    errors,
    sources.runtimeVerification.includes('$ErrorActionPreference = "Stop"')
      && sources.runtimeVerification.includes('"dev:verify"')
      && sources.runtimeVerification.includes('"stage1:uat"')
      && sources.runtimeVerification.includes('"--latest-report"'),
    'Windows Batch 8E runtime verification must fail closed across stack, UAT, and evidence checks.',
  );
}

export async function validateUserAdministration(options = {}) {
  const root = options.root ?? PROJECT_ROOT;
  const documents = options.documents ?? await loadDocuments(root);
  const sources = options.sources ?? await loadSources(root);
  const errors = [];
  validateContract(documents, errors);
  validateWiring(documents, sources, errors);
  return {
    ok: errors.length === 0,
    errors,
    capabilityCount: documents.account?.capabilities?.length ?? 0,
    routeCount: documents.account?.routes?.length ?? 0,
    documents,
  };
}

async function main() {
  const result = await validateUserAdministration();
  if (!result.ok) {
    console.error(result.errors.map((error) => `- ${error}`).join('\n'));
    process.exitCode = 1;
    return;
  }
  console.log(
    `ZERO2 Batch 8E user administration verification passed: ${result.capabilityCount} capabilities and ${result.routeCount} frozen API operations.`,
  );
}

if (process.argv[1]
    && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
