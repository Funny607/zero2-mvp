import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { readFile, readdir } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = join(SCRIPT_DIR, '..');
const HTTP_METHODS = new Set(['delete', 'get', 'head', 'options', 'patch', 'post', 'put']);

function projectPath(path) {
  return relative(PROJECT_ROOT, path).replaceAll('\\', '/');
}

const ARCHIVE_IGNORED_DIRECTORIES = new Set([
  '.git',
  '.idea',
  '.pytest_cache',
  '.venv-zero2-tests',
  '.vscode',
  'build',
  'coverage',
  'data',
  'dist',
  'e2e-output',
  'node_modules',
  'release',
  'reports',
  'stress-output',
  'test-output',
]);

function ignoredArchiveFile(path) {
  const name = path.split('/').at(-1) ?? path;
  if (name === '.env.example') return false;
  return (
    /^\.env(?:\.|$)/.test(name) ||
    /\.(?:log|pyc|tsbuildinfo)$/i.test(name) ||
    /\.(?:zip|7z|rar|tar|gz)$/i.test(name) ||
    /\.(?:db|sqlite|sqlite3)$/i.test(name) ||
    name === '.DS_Store' ||
    name === 'Thumbs.db'
  );
}

async function archiveSourceFiles(directory = PROJECT_ROOT, prefix = '') {
  const files = [];
  const entries = await readdir(directory, { withFileTypes: true });
  entries.sort((left, right) => left.name.localeCompare(right.name));
  for (const entry of entries) {
    const path = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      if (
        ARCHIVE_IGNORED_DIRECTORIES.has(entry.name) ||
        entry.name === '__pycache__' ||
        entry.name.startsWith('pytest-temp-')
      ) {
        continue;
      }
      files.push(...await archiveSourceFiles(join(directory, entry.name), path));
      continue;
    }
    if ((entry.isFile() || entry.isSymbolicLink()) && !ignoredArchiveFile(path)) {
      files.push(path);
    }
  }
  return files;
}

async function trackedAndCandidateFiles() {
  if (!existsSync(join(PROJECT_ROOT, '.git'))) {
    return archiveSourceFiles();
  }
  const output = execFileSync(
    'git',
    ['ls-files', '--cached', '--others', '--exclude-standard', '-z'],
    { cwd: PROJECT_ROOT, encoding: 'utf8' },
  );
  return output.split('\0').filter(Boolean);
}

async function verifyRepositoryHygiene() {
  const files = await trackedAndCandidateFiles();
  const unsafePaths = files.filter((path) => {
    const normalized = path.replaceAll('\\', '/');
    if (/(^|\/)\.env\.example$/.test(normalized)) return false;
    return (
      /(^|\/)\.env(?:\.|$)/.test(normalized) ||
      /(^|\/)clinical_one\.json$/i.test(normalized) ||
      /(^|\/)(node_modules|dist|data\/uploads)(\/|$)/.test(normalized) ||
      /(^|\/)(real-data|private-data|sensitive-data)(\/|$)/.test(normalized) ||
      /(^|\/)(Subject Data|clinical-one-export|c1-export)/i.test(normalized) ||
      /\.(?:dump|backup|p12|pfx|pem|key)$/i.test(normalized)
    );
  });
  assert.deepEqual(unsafePaths, [], `Unsafe files are included: ${unsafePaths.join(', ')}`);

  const secretPatterns = [
    { name: 'private key', expression: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
    { name: 'GitHub token', expression: /\bgh[pousr]_[A-Za-z0-9]{30,}\b/ },
    { name: 'AWS access key', expression: /\bAKIA[0-9A-Z]{16}\b/ },
    { name: 'Slack token', expression: /\bxox[baprs]-[A-Za-z0-9-]{20,}\b/ },
  ];
  const findings = [];
  for (const path of files) {
    const fullPath = join(PROJECT_ROOT, path);
    let contents;
    try {
      contents = await readFile(fullPath);
    } catch {
      continue;
    }
    if (contents.length > 2_000_000 || contents.includes(0)) continue;
    const text = contents.toString('utf8');
    for (const pattern of secretPatterns) {
      if (pattern.expression.test(text)) findings.push(`${path}: ${pattern.name}`);
    }
  }
  assert.deepEqual(findings, [], `Potential committed secrets: ${findings.join(', ')}`);
}

function verifyRuntimeSecurityConfiguration() {
  const { apiDocsEnabled } = require(join(PROJECT_ROOT, 'dist/src/bootstrap.js'));
  const {
    getCorsOrigins,
    getJwtExpiresIn,
    getJwtSecret,
  } = require(join(PROJECT_ROOT, 'dist/src/common/config/security.config.js'));

  assert.equal(apiDocsEnabled({ NODE_ENV: 'production' }), false);
  assert.equal(
    apiDocsEnabled({ NODE_ENV: 'production', ENABLE_API_DOCS: 'true' }),
    true,
  );
  assert.throws(() => getJwtSecret({ NODE_ENV: 'production' }), /JWT_SECRET/);
  assert.throws(
    () => getCorsOrigins({ NODE_ENV: 'production', CORS_ORIGIN: '*' }),
    /cannot use \*/,
  );
  assert.deepEqual(
    getCorsOrigins({
      NODE_ENV: 'production',
      CORS_ORIGIN: 'https://one.example,https://two.example',
    }),
    ['https://one.example', 'https://two.example'],
  );
  assert.equal(getJwtExpiresIn({ JWT_EXPIRES_IN: '8h' }), 28_800);
}

async function verifyDeploymentDefaults() {
  const [dockerfile, compose, uatCompose, envExample] = await Promise.all([
    readFile(join(PROJECT_ROOT, 'Dockerfile'), 'utf8'),
    readFile(join(PROJECT_ROOT, 'docker-compose.yml'), 'utf8'),
    readFile(join(PROJECT_ROOT, 'docker-compose.c1-uat.yml'), 'utf8'),
    readFile(join(PROJECT_ROOT, '.env.example'), 'utf8'),
  ]);
  assert.match(dockerfile, /\nUSER node\r?\n/);
  assert.match(compose, /\$\{BIND_ADDRESS:-127\.0\.0\.1\}/);
  assert.match(compose, /condition: service_healthy/);
  assert.match(envExample, /^ENABLE_API_DOCS=false$/m);
  assert.doesNotMatch(envExample, /^CORS_ORIGIN=\*$/m);
  assert.match(envExample, /^C1_API_SYNC_ENABLED=false$/m);
  assert.match(envExample, /^C1_SYNC_SCHEDULE_ENABLED=false$/m);
  assert.match(envExample, /^C1_ADMIN_CREDENTIALS_ENABLED=false$/m);
  assert.match(envExample, /^C1_UAT_ACTIVE=false$/m);
  assert.match(envExample, /^C1_APPROVED_SUBJECT_UAT_ACTIVE=false$/m);
  assert.match(envExample, /^C1_LIVE_DEMO_SUBJECT_SCOPE_ACTIVE=false$/m);
  assert.match(
    envExample,
    /^C1_SYNC_MAPPING_VERSION=zero2-test-stage1-1\.0\.0\.37-v1$/m,
  );
  assert.match(envExample, /^C1_SYNC_UAT_ACCEPTANCE_ID=$/m);
  assert.match(envExample, /^C1_SYNC_UAT_ACCEPTANCE_FINGERPRINT=$/m);
  assert.equal(
    [...uatCompose.matchAll(/C1_API_SYNC_ENABLED:\s*"true"/g)].length,
    2,
  );
  assert.equal(
    [...uatCompose.matchAll(/C1_SYNC_SCHEDULE_ENABLED:\s*"false"/g)].length,
    2,
  );
  assert.equal(
    [...uatCompose.matchAll(/JOB_MAX_ATTEMPTS:\s*"1"/g)].length,
    2,
  );
  assert.equal(
    [...uatCompose.matchAll(/C1_SYNC_UAT_ACCEPTANCE_ID:\s*""/g)].length,
    2,
  );
  assert.equal(
    [...uatCompose.matchAll(/C1_SYNC_UAT_ACCEPTANCE_FINGERPRINT:\s*""/g)]
      .length,
    2,
  );
  assert.doesNotMatch(uatCompose, /^\s*(?:ports|volumes):/m);
}

function expectedAllowedRoles(rolePermissions, permissions, isPublic) {
  if (isPublic) return [];
  return Object.entries(rolePermissions)
    .filter(([, granted]) =>
      permissions.every((permission) => granted.includes(permission)),
    )
    .map(([role]) => role);
}

async function verifyFrozenContracts() {
  const [openApi, authorization, manifest, packageJson, packageLock] = await Promise.all(
    [
      'contracts/openapi.v1.json',
      'contracts/authorization.v1.json',
      'contracts/contract-manifest.json',
      'package.json',
      'package-lock.json',
    ].map(async (path) => JSON.parse(await readFile(join(PROJECT_ROOT, path), 'utf8'))),
  );
  assert.equal(openApi.info.version, packageJson.version);
  assert.equal(authorization.applicationVersion, packageJson.version);
  assert.equal(manifest.applicationVersion, packageJson.version);
  assert.equal(packageLock.version, packageJson.version);
  assert.equal(packageLock.packages[''].version, packageJson.version);
  assert.equal(authorization.routes.length, 87);
  assert.equal(Object.keys(authorization.rolePermissions).length, 5);

  const operationIds = new Set();
  let operationCount = 0;
  for (const [path, pathItem] of Object.entries(openApi.paths)) {
    assert.match(path, /^\/api\/v1\//);
    for (const [method, operation] of Object.entries(pathItem)) {
      if (!HTTP_METHODS.has(method)) continue;
      operationCount += 1;
      assert.ok(operation.operationId, `${method.toUpperCase()} ${path} has no operationId`);
      assert.ok(
        !operationIds.has(operation.operationId),
        `Duplicate operationId ${operation.operationId}`,
      );
      operationIds.add(operation.operationId);
      assert.ok(operation.responses['400'], `${operation.operationId} has no 400 contract`);
      assert.ok(operation.responses['500'], `${operation.operationId} has no 500 contract`);
      assert.ok(
        Object.entries(operation.responses).some(
          ([status, response]) => /^2\d\d$/.test(status) && (status === '204' || response.content),
        ),
        `${operation.operationId} has no success response schema`,
      );
      if (Array.isArray(operation.security) && operation.security.length > 0) {
        assert.ok(operation.responses['401'], `${operation.operationId} has no 401 contract`);
        assert.ok(operation.responses['403'], `${operation.operationId} has no 403 contract`);
      }
    }
  }
  assert.equal(operationCount, manifest.openApi.operations);
  assert.ok(openApi.components.schemas.ProblemDetails);

  const importContract = openApi.paths['/api/v1/import/baseline'].post;
  assert.ok(importContract.requestBody.content['multipart/form-data']);
  for (const path of [
    '/api/v1/export/subjects',
    '/api/v1/saved-filters/{id}/export/subjects',
  ]) {
    assert.ok(openApi.paths[path].get.responses['200'].content['text/csv']);
  }

  const knownPermissions = new Set(Object.values(authorization.rolePermissions).flat());
  const publicRoutes = [];
  for (const route of authorization.routes) {
    assert.ok(route.public || route.authenticatedOnly || route.permissions.length > 0);
    if (route.public) publicRoutes.push(`${route.method} ${route.path}`);
    for (const permission of route.permissions) assert.ok(knownPermissions.has(permission));
    assert.deepEqual(
      [...route.allowedRoles].sort(),
      (route.roles.length
        ? route.roles
        : expectedAllowedRoles(
            authorization.rolePermissions,
            route.permissions,
            route.public,
          )
      ).sort(),
      `${route.method} ${route.path}`,
    );
  }
  assert.deepEqual(publicRoutes.sort(), [
    'GET /api/v1/health/live',
    'GET /api/v1/health/ready',
    'GET /api/v1/health/system',
    'POST /api/v1/auth/login',
  ]);
  const userAdministrationRoutes = authorization.routes.filter(
    (route) => route.path.startsWith('/api/v1/users'),
  );
  assert.equal(userAdministrationRoutes.length, 7);
  for (const route of userAdministrationRoutes) {
    assert.deepEqual(route.permissions, ['user:manage']);
    assert.deepEqual(route.allowedRoles, ['ADMIN']);
  }
  const changePassword = authorization.routes.find(
    (route) => route.method === 'POST' && route.path === '/api/v1/auth/change-password',
  );
  assert.equal(changePassword?.authenticatedOnly, true);
}

async function main() {
  await verifyRepositoryHygiene();
  verifyRuntimeSecurityConfiguration();
  await verifyDeploymentDefaults();
  await verifyFrozenContracts();
  console.log(
    'Phase 6 security baseline passed: repository hygiene, fail-closed configuration, deployment defaults, OpenAPI policy, and authorization contract verified.',
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  console.error(`Security baseline failed in ${projectPath(PROJECT_ROOT) || '.'}`);
  process.exitCode = 1;
});
