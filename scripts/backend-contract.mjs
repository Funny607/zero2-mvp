import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = join(SCRIPT_DIR, '..');
const CONTRACT_DIR = join(PROJECT_ROOT, 'contracts');
const OPENAPI_FILE = join(CONTRACT_DIR, 'openapi.v1.json');
const AUTHORIZATION_FILE = join(CONTRACT_DIR, 'authorization.v1.json');
const MANIFEST_FILE = join(CONTRACT_DIR, 'contract-manifest.json');

const HTTP_METHODS = new Set(['delete', 'get', 'head', 'options', 'patch', 'post', 'put']);
const ARRAY_RESPONSE_PATHS = new Set([
  '/api/v1/analytics/by-site',
  '/api/v1/analytics/by-status',
  '/api/v1/audit',
]);
const CSV_RESPONSE_PATHS = new Set([
  '/api/v1/export/subjects',
  '/api/v1/saved-filters/{id}/export/subjects',
]);

export function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.keys(value)
        .sort((left, right) => left.localeCompare(right))
        .map((key) => [key, canonicalize(value[key])]),
    );
  }
  return value;
}

export function stableJson(value) {
  return `${JSON.stringify(canonicalize(value), null, 2)}\n`;
}

export function sha256(value) {
  return createHash('sha256').update(value).digest('hex');
}

function ensureContractEnvironment() {
  process.env.JWT_SECRET ||= 'zero2-contract-generation-only-secret-2026';
  process.env.CORS_ORIGIN ||= 'http://127.0.0.1:8080';
  process.env.DATABASE_URL ||=
    'postgresql://zero2:contract-only@127.0.0.1:5432/zero2_dashboard?schema=public';
  process.env.NODE_ENV = 'test';
  process.env.ENABLE_API_DOCS = 'false';
}

function problemResponse(description) {
  return {
    description,
    content: {
      'application/problem+json': {
        schema: { $ref: '#/components/schemas/ProblemDetails' },
      },
    },
  };
}

function normalizeOperationId(operationId) {
  return String(operationId || '')
    .replace(/\[\d+\]_v1$/, '')
    .replace(/\[\d+\]$/, '');
}

function addSuccessSchema(path, operation) {
  for (const [status, response] of Object.entries(operation.responses || {})) {
    if (!/^2\d\d$/.test(status)) continue;
    if (CSV_RESPONSE_PATHS.has(path)) {
      response.content = {
        'text/csv': { schema: { type: 'string' } },
      };
      continue;
    }
    if (response.content || status === '204') continue;
    response.content = {
      'application/json': {
        schema: ARRAY_RESPONSE_PATHS.has(path)
          ? {
              type: 'array',
              items: { $ref: '#/components/schemas/JsonObject' },
            }
          : { $ref: '#/components/schemas/JsonObject' },
      },
    };
  }
}

export function freezeOpenApiDocument(source, applicationVersion) {
  const document = structuredClone(source);
  document.info.version = applicationVersion;
  document.info.description =
    'Frozen ZERO2 backend Release Candidate contract. The /api/v1 surface is the supported UI integration boundary.';
  document.servers = [{ url: '/', description: 'Same-origin API host' }];
  document['x-zero2-contract-status'] = 'release-candidate-frozen';
  document['x-zero2-legacy-routes'] =
    'Unversioned /api routes remain compatibility-only and are not part of this frozen contract.';

  const versionedPaths = {};
  for (const [path, pathItem] of Object.entries(document.paths || {})) {
    if (!path.startsWith('/api/v1/')) continue;
    const frozenPath = structuredClone(pathItem);
    for (const [method, operation] of Object.entries(frozenPath)) {
      if (!HTTP_METHODS.has(method)) continue;
      operation.operationId = normalizeOperationId(operation.operationId);
      operation.responses ||= {};
      operation.responses['400'] ||= problemResponse('Invalid request');
      if (Array.isArray(operation.security) && operation.security.length > 0) {
        operation.responses['401'] ||= problemResponse('Authentication required');
        operation.responses['403'] ||= problemResponse('Insufficient permission');
      }
      operation.responses['500'] ||= problemResponse('Unexpected server error');
      addSuccessSchema(path, operation);
    }
    versionedPaths[path] = frozenPath;
  }
  document.paths = versionedPaths;
  document.components ||= {};
  document.components.schemas ||= {};
  document.components.schemas.JsonObject = {
    type: 'object',
    additionalProperties: true,
    description:
      'JSON object response. Runtime response signatures are additionally enforced by the Phase 6 E2E regression pack.',
  };
  document.components.schemas.ProblemDetails = {
    type: 'object',
    additionalProperties: false,
    required: [
      'type',
      'title',
      'status',
      'detail',
      'instance',
      'requestId',
      'timestamp',
    ],
    properties: {
      type: { type: 'string', format: 'uri-reference' },
      title: { type: 'string' },
      status: { type: 'integer', minimum: 400, maximum: 599 },
      detail: { type: 'string' },
      instance: { type: 'string' },
      requestId: { type: 'string' },
      timestamp: { type: 'string', format: 'date-time' },
      errors: {
        type: 'array',
        items: { type: 'string' },
      },
    },
  };
  return canonicalize(document);
}

function normalizeRoutePath(basePath, handlerPath) {
  const joined = [basePath, handlerPath]
    .flatMap((part) => (Array.isArray(part) ? part : [part]))
    .map((part) => String(part || '').replace(/^\/+|\/+$/g, ''))
    .filter(Boolean)
    .join('/');
  return `/api/v1/${joined}`.replace(/:([A-Za-z0-9_]+)/g, '{$1}');
}

function allowedRoles(rolePermissions, requiredPermissions, isPublic) {
  if (isPublic) return [];
  return Object.entries(rolePermissions)
    .filter(([, permissions]) =>
      requiredPermissions.every((permission) => permissions.includes(permission)),
    )
    .map(([role]) => role);
}

function extractAuthorizationContract(app, applicationVersion) {
  const { ModulesContainer, Reflector } = require('@nestjs/core');
  const { RequestMethod } = require('@nestjs/common');
  const { METHOD_METADATA, PATH_METADATA } = require('@nestjs/common/constants');
  const { IS_PUBLIC_KEY } = require(
    join(PROJECT_ROOT, 'dist/src/common/decorators/public.decorator.js'),
  );
  const { PERMISSIONS_KEY } = require(
    join(PROJECT_ROOT, 'dist/src/common/decorators/permissions.decorator.js'),
  );
  const { ROLES_KEY } = require(
    join(PROJECT_ROOT, 'dist/src/common/decorators/roles.decorator.js'),
  );
  const { ROLE_PERMISSIONS } = require(
    join(PROJECT_ROOT, 'dist/src/common/auth/permission.js'),
  );

  const modules = app.get(ModulesContainer);
  const reflector = app.get(Reflector);
  const routes = [];
  for (const module of modules.values()) {
    for (const wrapper of module.controllers.values()) {
      const instance = wrapper.instance;
      if (!instance) continue;
      const controller = instance.constructor;
      const basePath = Reflect.getMetadata(PATH_METADATA, controller);
      if (basePath === undefined) continue;
      for (const handlerName of Object.getOwnPropertyNames(controller.prototype)) {
        if (handlerName === 'constructor') continue;
        const handler = controller.prototype[handlerName];
        const requestMethod = Reflect.getMetadata(METHOD_METADATA, handler);
        if (requestMethod === undefined) continue;
        const handlerPath = Reflect.getMetadata(PATH_METADATA, handler) ?? '';
        const isPublic = Boolean(
          reflector.getAllAndOverride(IS_PUBLIC_KEY, [handler, controller]),
        );
        const permissions =
          reflector.getAllAndOverride(PERMISSIONS_KEY, [handler, controller]) || [];
        const roles =
          reflector.getAllAndOverride(ROLES_KEY, [handler, controller]) || [];
        routes.push({
          method: RequestMethod[requestMethod],
          path: normalizeRoutePath(basePath, handlerPath),
          controller: controller.name,
          handler: handlerName,
          public: isPublic,
          authenticatedOnly: !isPublic && permissions.length === 0 && roles.length === 0,
          permissions,
          roles,
          allowedRoles: roles.length
            ? roles
            : allowedRoles(ROLE_PERMISSIONS, permissions, isPublic),
        });
      }
    }
  }
  routes.sort((left, right) =>
    `${left.path}:${left.method}`.localeCompare(`${right.path}:${right.method}`),
  );
  return canonicalize({
    schemaVersion: 1,
    apiVersion: 'v1',
    applicationVersion,
    authorizationModel: 'all-declared-permissions-required',
    rolePermissions: ROLE_PERMISSIONS,
    routes,
  });
}

async function buildContracts() {
  ensureContractEnvironment();
  const { NestFactory } = require('@nestjs/core');
  const { AppModule } = require(join(PROJECT_ROOT, 'dist/src/app.module.js'));
  const {
    configureApplication,
    createOpenApiDocument,
  } = require(join(PROJECT_ROOT, 'dist/src/bootstrap.js'));
  const { APPLICATION_VERSION } = require(
    join(PROJECT_ROOT, 'dist/src/common/constants/application.constants.js'),
  );

  const app = await NestFactory.create(AppModule, { logger: false });
  configureApplication(app, { enableApiDocs: false });
  await app.init();
  try {
    const openApi = freezeOpenApiDocument(
      createOpenApiDocument(app),
      APPLICATION_VERSION,
    );
    const authorization = extractAuthorizationContract(app, APPLICATION_VERSION);
    const openApiJson = stableJson(openApi);
    const authorizationJson = stableJson(authorization);
    const operationCount = Object.values(openApi.paths).reduce(
      (total, pathItem) =>
        total +
        Object.keys(pathItem).filter((method) => HTTP_METHODS.has(method)).length,
      0,
    );
    const manifest = canonicalize({
      schemaVersion: 1,
      applicationVersion: APPLICATION_VERSION,
      officialApiPrefix: '/api/v1',
      openApi: {
        file: 'openapi.v1.json',
        sha256: sha256(openApiJson),
        paths: Object.keys(openApi.paths).length,
        operations: operationCount,
      },
      authorization: {
        file: 'authorization.v1.json',
        sha256: sha256(authorizationJson),
        roles: Object.keys(authorization.rolePermissions).length,
        routes: authorization.routes.length,
      },
    });
    return {
      openApi,
      authorization,
      manifest,
      serialized: {
        openApi: openApiJson,
        authorization: authorizationJson,
        manifest: stableJson(manifest),
      },
    };
  } finally {
    await app.close();
  }
}

async function generate() {
  const contracts = await buildContracts();
  await mkdir(CONTRACT_DIR, { recursive: true });
  await Promise.all([
    writeFile(OPENAPI_FILE, contracts.serialized.openApi),
    writeFile(AUTHORIZATION_FILE, contracts.serialized.authorization),
    writeFile(MANIFEST_FILE, contracts.serialized.manifest),
  ]);
  console.log(
    `Frozen backend contract generated: ${contracts.manifest.openApi.operations} operations, ` +
      `${contracts.manifest.authorization.routes} authorization policies.`,
  );
}

async function verifyFile(path, expected) {
  let actual;
  try {
    actual = await readFile(path, 'utf8');
  } catch (error) {
    if (error && error.code === 'ENOENT') {
      throw new Error(
        `Missing frozen contract ${path}. Run npm run contract:generate and review the result.`,
      );
    }
    throw error;
  }
  if (actual.replace(/\r\n/g, '\n') !== expected) {
    throw new Error(
      `Frozen contract drift detected in ${path}. ` +
        'Do not regenerate it silently; review the API change and create a new contract version.',
    );
  }
}

async function verify() {
  const contracts = await buildContracts();
  await Promise.all([
    verifyFile(OPENAPI_FILE, contracts.serialized.openApi),
    verifyFile(AUTHORIZATION_FILE, contracts.serialized.authorization),
    verifyFile(MANIFEST_FILE, contracts.serialized.manifest),
  ]);
  console.log(
    `Frozen backend contract verified: ${contracts.manifest.openApi.operations} operations, ` +
      `${contracts.manifest.authorization.routes} authorization policies.`,
  );
}

async function main() {
  const command = process.argv[2];
  if (command === 'generate') return generate();
  if (command === 'verify') return verify();
  throw new Error('Usage: node scripts/backend-contract.mjs <generate|verify>');
}

const invokedPath = process.argv[1] ? pathToFileURL(process.argv[1]).href : '';
if (import.meta.url === invokedPath) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
