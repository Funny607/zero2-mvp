import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SCRIPT_DIRECTORY = path.dirname(fileURLToPath(import.meta.url));
export const PROJECT_ROOT = path.resolve(SCRIPT_DIRECTORY, '..');

const CAPABILITIES = Object.freeze([
  'SERVER_GENERATED_OR_VALIDATED_REQUEST_CORRELATION',
  'PRIVACY_MINIMIZED_STRUCTURED_ACCESS_LOG',
  'DUAL_LOGIN_RATE_LIMIT',
  'AUTHENTICATED_WRITE_RATE_LIMIT',
  'BOUNDED_ROLLING_REQUEST_METRICS',
  'FIXED_CODE_LOCAL_ALERTS',
  'ADMIN_ONLY_OPERATIONAL_STATUS',
  'ACCEPTED_UI_OPERATIONAL_PRESENTATION',
  'SANITIZED_RUNTIME_ACCEPTANCE',
]);

const ALERTS = Object.freeze([
  'DATABASE_UNREACHABLE',
  'STORAGE_UNAVAILABLE',
  'WORKER_UNAVAILABLE',
  'HTTP_SERVER_ERROR_RATE',
  'HTTP_LATENCY_ELEVATED',
  'RATE_LIMIT_ACTIVITY',
]);

const CHECKS = Object.freeze([
  'ADMIN_OPERATIONAL_STATUS_AVAILABLE',
  'NON_ADMIN_OPERATIONAL_STATUS_DENIED',
  'LOGIN_RATE_LIMIT_ENFORCED',
  'SAFE_METRICS_AND_ALERTS',
  'REQUEST_CORRELATION_PRESENT',
]);

const METRIC_DIMENSIONS = Object.freeze([
  'REQUEST_OUTCOME',
  'READ_OR_WRITE',
  'RESPONSE_LATENCY',
  'RATE_LIMIT_REJECTION',
]);

const FORBIDDEN_METRIC_DIMENSIONS = Object.freeze([
  'PATH',
  'QUERY',
  'BODY',
  'EMAIL',
  'USER_ID',
  'SUBJECT_ID',
  'IP_ADDRESS',
  'TOKEN',
  'CREDENTIAL',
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

async function load(root) {
  const read = (relativePath) => readFile(path.join(root, relativePath), 'utf8');
  const [contract, authorization, openApi, scope, packageDocument] = await Promise.all([
    json(root, 'contracts/application-operations.v1.json'),
    json(root, 'contracts/authorization.v1.json'),
    json(root, 'contracts/openapi.v1.json'),
    json(root, 'contracts/product-scope.v1.json'),
    json(root, 'package.json'),
  ]);
  const [telemetry, limiter, guard, middleware, health, filter, dashboard, client, workflow, windows, documentation, bootstrap, openApiStandardizer] = await Promise.all([
    read('src/observability/telemetry.service.ts'),
    read('src/observability/rate-limit.service.ts'),
    read('src/observability/rate-limit.guard.ts'),
    read('src/observability/access-telemetry.middleware.ts'),
    read('src/modules/health.controller.ts'),
    read('src/common/filters/http-problem-details.filter.ts'),
    read('web/src/Zero2Dashboard.tsx'),
    read('web/src/api/new-ui-client.ts'),
    read('.github/workflows/ci.yml'),
    read('scripts/verify_batch8g_runtime.ps1'),
    read('docs/BATCH8G_APPLICATION_SECURITY_OBSERVABILITY.md'),
    read('src/bootstrap.ts'),
    read('src/common/openapi/standardize-openapi.ts'),
  ]);
  return {
    documents: { contract, authorization, openApi, scope, package: packageDocument },
    sources: { telemetry, limiter, guard, middleware, health, filter, dashboard, client, workflow, windows, documentation, bootstrap, openApiStandardizer },
  };
}

function validateContract(documents, errors) {
  const contract = documents.contract;
  add(errors, contract?.schemaVersion === 1, 'Application operations schemaVersion must be 1.');
  add(errors, contract?.scopeId === documents.scope?.scopeId, 'Application operations and product scope IDs must match.');
  add(errors, contract?.applicationVersion === documents.package?.version, 'Application operations and package versions must match.');
  add(errors, contract?.classification === 'APPLICATION_LEVEL_SINGLE_PROCESS_GUARDS_AND_LOCAL_OBSERVABILITY', 'Application operations classification has drifted.');
  add(errors, arraysEqual(contract?.capabilities, CAPABILITIES), 'Application operations capabilities have drifted.');
  add(errors, contract?.limits?.windowSeconds === 60, 'Rate-limit window must remain 60 seconds.');
  add(errors, contract?.limits?.loginPrincipalRequests === 15, 'Login principal limit must remain 15.');
  add(errors, contract?.limits?.loginSourceRequests === 100, 'Login source limit must remain 100.');
  add(errors, contract?.limits?.authenticatedWriteRequests === 120, 'Authenticated write limit must remain 120.');
  add(errors, contract?.limits?.maximumBuckets === 5000, 'Rate-limit bucket bound must remain 5000.');
  add(errors, contract?.metrics?.rollingWindowSeconds === 300, 'Metrics window must remain 300 seconds.');
  add(errors, contract?.metrics?.maximumRecentEvents === 1000, 'Metrics event bound must remain 1000.');
  add(errors, arraysEqual(contract?.metrics?.dimensions, METRIC_DIMENSIONS), 'Approved metric dimensions have drifted.');
  add(errors, arraysEqual(contract?.metrics?.forbiddenDimensions, FORBIDDEN_METRIC_DIMENSIONS), 'Forbidden metric dimensions have drifted.');
  add(errors, arraysEqual(contract?.alerts, ALERTS), 'Fixed operational alert codes have drifted.');
  add(errors, arraysEqual(contract?.evidence?.requiredChecks, CHECKS), 'Operations evidence checks have drifted.');
  add(errors, Object.values(contract?.evidence ?? {}).filter((value) => typeof value === 'boolean').every((value) => value === false), 'Operations evidence inclusion flags must remain false.');
  add(errors, contract?.endpoint?.operation === 'GET /api/v1/health/operations', 'Operational status endpoint has drifted.');
  add(errors, contract?.endpoint?.permission === 'operations:read', 'Operational status permission has drifted.');
  add(errors, arraysEqual(contract?.endpoint?.allowedRoles, ['ADMIN']), 'Operational status must remain administrator-only.');
  add(errors, contract?.safety?.storage === 'IN_MEMORY_BOUNDED_AGGREGATES', 'Metrics storage must remain bounded and in-memory.');
  add(errors, contract?.safety?.distributedRateLimitClaimed === false, 'A distributed rate-limit claim is forbidden.');
  add(errors, contract?.safety?.centralMonitoringClaimed === false, 'Central monitoring must not be claimed.');
  add(errors, contract?.safety?.productionPlatformClaimed === false, 'Production platform ownership must not be claimed.');
  add(errors, contract?.safety?.clinicalOneActivated === false, 'Batch 8G must not activate Clinical One.');
  add(errors, contract?.safety?.sso === 'EXCLUDED', 'SSO must remain excluded.');

  const operation = documents.openApi?.paths?.['/api/v1/health/operations']?.get;
  add(errors, Boolean(operation), 'Frozen OpenAPI is missing GET /api/v1/health/operations.');
  add(errors, arraysEqual(operation?.security?.[0]?.bearer, []), 'Operational status OpenAPI must require bearer authentication.');
  add(errors, Boolean(operation?.responses?.['401']) && Boolean(operation?.responses?.['403']), 'Operational status OpenAPI must document authentication and permission failures.');
  const route = documents.authorization?.routes?.find((item) => item.path === '/api/v1/health/operations' && item.method === 'GET');
  add(errors, arraysEqual(route?.permissions, ['operations:read']), 'Frozen authorization must require operations:read.');
  add(errors, arraysEqual(route?.allowedRoles, ['ADMIN']), 'Frozen authorization must allow only ADMIN.');
  add(errors, documents.authorization?.rolePermissions?.ADMIN?.includes('operations:read'), 'ADMIN must receive operations:read.');
  for (const role of ['NCC_MONITOR', 'READ_ONLY', 'DATA_MANAGER', 'AUDITOR']) {
    add(errors, !documents.authorization?.rolePermissions?.[role]?.includes('operations:read'), `${role} must not receive operations:read.`);
  }
  for (const [routePath, pathItem] of Object.entries(documents.openApi?.paths ?? {})) {
    for (const method of ['post', 'put', 'patch', 'delete']) {
      if (pathItem?.[method]) add(errors, Boolean(pathItem[method].responses?.['429']), `${method.toUpperCase()} ${routePath} must document 429.`);
    }
  }
}

function validateWiring(documents, sources, errors) {
  const scripts = documents.package?.scripts ?? {};
  add(errors, scripts['observability:check'] === 'node scripts/verify-application-operations.mjs', 'observability:check wiring is invalid.');
  add(errors, scripts['observability:uat'] === 'node --env-file-if-exists=.env scripts/run-application-operations-uat.mjs', 'observability:uat wiring is invalid.');
  add(errors, scripts['observability:uat:check'] === 'node scripts/verify-application-operations-report.mjs --latest-report', 'observability:uat:check wiring is invalid.');
  add(errors, scripts['verify:batch8g'] === 'npm run verify:batch8f && npm run observability:check', 'verify:batch8g must retain Batch 8F and add the operations gate.');
  add(errors, scripts['test:foundation']?.includes('application-operations-uat.test.mjs'), 'Batch 8G report tests are missing from the foundation gate.');
  add(errors, scripts['test:foundation']?.includes('verify-application-operations.test.mjs'), 'Batch 8G contract tests are missing from the foundation gate.');

  for (const anchor of ['TELEMETRY_WINDOW_SECONDS = 300', 'TELEMETRY_MAX_RECENT_EVENTS = 1_000', 'HTTP_SERVER_ERROR_RATE', 'HTTP_LATENCY_ELEVATED', 'RATE_LIMIT_ACTIVITY']) add(errors, sources.telemetry.includes(anchor), `Telemetry source is missing ${anchor}.`);
  for (const anchor of ['LOGIN_PRINCIPAL_LIMIT = 15', 'LOGIN_SOURCE_LIMIT = 100', 'AUTHENTICATED_WRITE_LIMIT = 120', 'RATE_LIMIT_MAX_BUCKETS = 5_000']) add(errors, sources.limiter.includes(anchor), `Rate limiter source is missing ${anchor}.`);
  add(errors, sources.guard.includes("new Set(['POST', 'PUT', 'PATCH', 'DELETE'])"), 'Authenticated mutation methods must remain rate-limited.');
  add(errors, sources.guard.includes("createHash('sha256')"), 'Rate-limit keys must be hashed.');
  add(errors, !/originalUrl|\.url|\.path|\.query|\.body|\.email/.test(sources.middleware), 'Structured access logs must not access paths, queries, bodies, or email.');
  for (const anchor of ["event: 'http_request'", 'requestId:', 'statusCode', 'durationMs', 'actorRole']) add(errors, sources.middleware.includes(anchor), `Structured access log is missing ${anchor}.`);
  add(errors, sources.filter.includes("event: 'http_exception'"), 'Unexpected exception logging must be structured.');
  add(errors, !sources.filter.includes('exception.stack'), 'Unexpected exception logs must not include raw stacks.');
  add(errors, sources.health.includes("@Get('operations')") && sources.health.includes('Permission.OPERATIONS_READ'), 'Administrator operational endpoint wiring is missing.');
  add(errors, sources.dashboard.includes('Application request metrics') && sources.dashboard.includes('Detailed application metrics are administrator-only'), 'Accepted UI operational presentation is missing.');
  add(errors, sources.client.includes("operationalStatus: () => apiRequest<ApiOperationalStatus>('/health/operations')"), 'Web API client operational endpoint is missing.');
  add(errors, sources.bootstrap.includes('standardizeOpenApiDocument(SwaggerModule.createDocument'), 'Runtime OpenAPI must use the shared standard-response contract.');
  add(errors, sources.openApiStandardizer.includes("operation.responses['429']") && sources.openApiStandardizer.includes('MUTATION_METHODS'), 'Runtime OpenAPI must document mutation rate-limit responses.');
  add(errors, sources.workflow.includes('npm run observability:check'), 'CI must execute the Batch 8G static gate.');
  add(errors, sources.workflow.includes('npm run observability:uat'), 'CI must execute the Batch 8G runtime UAT.');
  add(errors, sources.workflow.includes('npm run observability:uat:check'), 'CI must verify sanitized Batch 8G evidence.');
  add(errors, sources.workflow.includes('docker compose restart api') && sources.workflow.includes('Reset bounded in-memory application windows'), 'CI must isolate bounded rate-limit windows before business acceptance.');
  for (const anchor of ['verify:batch8g', 'observability:uat', 'observability:uat:check', 'browser:uat', 'release:check', 'dev:verify']) add(errors, sources.windows.includes(anchor), `Windows Batch 8G verification is missing ${anchor}.`);
  for (const anchor of ['API_PORT', 'WEB_PORT', 'ZERO2_UAT_API_BASE_URL', 'ZERO2_UAT_WEB_BASE_URL']) add(errors, sources.windows.includes(anchor), `Windows Batch 8G verification is missing runtime endpoint propagation: ${anchor}.`);
  for (const anchor of ['single-process', 'does not enable Clinical One', 'not a distributed rate limiter', 'reports/application-operations/', 'verify_batch8g_runtime.ps1']) add(errors, sources.documentation.includes(anchor), `Batch 8G documentation is missing ${anchor}.`);
}

export async function validateApplicationOperations(options = {}) {
  const loaded = options.documents && options.sources
    ? { documents: options.documents, sources: options.sources }
    : await load(options.root ?? PROJECT_ROOT);
  const errors = [];
  validateContract(loaded.documents, errors);
  validateWiring(loaded.documents, loaded.sources, errors);
  return {
    ok: errors.length === 0,
    errors,
    capabilityCount: loaded.documents.contract?.capabilities?.length ?? 0,
    alertCount: loaded.documents.contract?.alerts?.length ?? 0,
    documents: loaded.documents,
    sources: loaded.sources,
  };
}

async function main() {
  const result = await validateApplicationOperations();
  if (!result.ok) {
    console.error(result.errors.map((error) => `- ${error}`).join('\n'));
    process.exitCode = 1;
    return;
  }
  console.log(`ZERO2 Batch 8G application security and observability passed: ${result.capabilityCount} capabilities and ${result.alertCount} fixed alerts.`);
}

if (process.argv[1]
    && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
