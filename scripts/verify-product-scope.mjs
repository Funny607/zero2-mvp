import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SCRIPT_DIRECTORY = path.dirname(fileURLToPath(import.meta.url));
export const PROJECT_ROOT = path.resolve(SCRIPT_DIRECTORY, '..');

const DOCUMENT_PATHS = Object.freeze({
  scope: 'contracts/product-scope.v1.json',
  traceability: 'contracts/requirements-traceability.v1.json',
  openApi: 'contracts/openapi.v1.json',
  authorization: 'contracts/authorization.v1.json',
  package: 'package.json',
});

const EXPECTED_REQUIREMENTS = new Map([
  ['AUTH-LOCAL-JWT', 'DELIVERED'],
  ['RBAC-CURRENT-ROLES', 'DELIVERED'],
  ['USER-ADMIN-LOCAL', 'DELIVERED'],
  ['APP-SECURITY-OBSERVABILITY', 'DELIVERED'],
  ['AUDIT-ENTITY-LOGS', 'DELIVERED'],
  ['JOB-ENTITY-LOGS', 'DELIVERED'],
  ['DASHBOARD-STAGE1', 'DELIVERED'],
  ['SUBJECT-STAGE1-DETAIL', 'DELIVERED'],
  ['SUBJECT-SENSITIVE-ADMIN', 'DELIVERED_GUARDED'],
  ['STATUS-DUE-RULES', 'DELIVERED'],
  ['QUERY-WORK-QUEUE', 'DELIVERED'],
  ['SAVED-FILTERS-PERSONAL', 'DELIVERED'],
  ['FILTER-PROFILE-ADMIN-DELETE', 'DELIVERED'],
  ['EXPORT-CURRENT-SELECTION', 'DELIVERED'],
  ['IMPORT-C1-CSV', 'DELIVERED'],
  ['C1-READ-ONLY-SYNC', 'DELIVERED_GUARDED'],
  ['C1-SCHEDULE-CONTROL', 'DELIVERED_GUARDED'],
  ['C1-ADMIN-CREDENTIALS', 'DELIVERED_GUARDED'],
  ['C1-MANUAL-SYNC-CONTROL', 'DELIVERED_GUARDED'],
  ['C1-NORMAL-INCREMENTAL-ACCEPTANCE', 'PENDING_EXTERNAL_EVIDENCE'],
  ['NSC-ONLY-MANUAL-WRITE', 'DELIVERED'],
  ['AUDIT-PROVENANCE-REDACTION', 'DELIVERED'],
  ['STAGE2-FOUNDATION', 'FOUNDATION_ONLY'],
  ['STAGE3-EXCLUDED', 'EXCLUDED'],
  ['SSO-EXCLUDED', 'EXCLUDED'],
  ['PRODUCTION-PLATFORM-EXCLUDED', 'EXCLUDED'],
  ['UI-REDESIGN-EXCLUDED', 'EXCLUDED'],
]);

const CURRENT_STATUSES = new Set(['DELIVERED', 'DELIVERED_GUARDED']);
const ALL_STATUSES = new Set([
  ...CURRENT_STATUSES,
  'PENDING_EXTERNAL_EVIDENCE',
  'FOUNDATION_ONLY',
  'EXCLUDED',
]);

function isRecord(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function arraysEqual(left, right) {
  return Array.isArray(left) &&
    Array.isArray(right) &&
    left.length === right.length &&
    left.every((value, index) => value === right[index]);
}

function sortedUnique(values) {
  return [...new Set(values)].sort();
}

function addError(errors, message) {
  errors.push(message);
}

async function readJson(root, relativePath) {
  const contents = await readFile(path.join(root, relativePath), 'utf8');
  return JSON.parse(contents);
}

async function loadDocuments(root, provided = {}) {
  const documents = {};
  for (const [key, relativePath] of Object.entries(DOCUMENT_PATHS)) {
    documents[key] = provided[key] ?? await readJson(root, relativePath);
  }
  return documents;
}

function safeRepositoryPath(root, relativePath) {
  if (
    typeof relativePath !== 'string' ||
    relativePath.length === 0 ||
    path.isAbsolute(relativePath) ||
    relativePath.includes('\\')
  ) {
    return undefined;
  }
  const normalized = path.posix.normalize(relativePath);
  if (normalized === '..' || normalized.startsWith('../')) {
    return undefined;
  }
  const absolute = path.resolve(root, normalized);
  const relative = path.relative(root, absolute);
  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    return undefined;
  }
  return { normalized, absolute };
}

function validateScopeBoundary(scope, errors) {
  if (!isRecord(scope)) {
    addError(errors, 'Product scope must be a JSON object.');
    return;
  }
  if (scope.schemaVersion !== 1) {
    addError(errors, 'Product scope schemaVersion must be 1.');
  }
  if (scope.scopeStatus !== 'APPROVED_CURRENT_SCOPE') {
    addError(errors, 'Product scope must remain APPROVED_CURRENT_SCOPE.');
  }
  if (scope.authority !== 'CURRENT_PROJECT_DECISIONS_AND_IMPLEMENTED_MAIN') {
    addError(errors, 'Current decisions and implemented main must remain the scope authority.');
  }
  if (scope.historicalMaterialPolicy !== 'REFERENCE_ONLY_UNLESS_RECONFIRMED') {
    addError(errors, 'Historical project material must remain reference-only unless reconfirmed.');
  }

  if (scope.stages?.stage1 !== 'CURRENT_DELIVERY') {
    addError(errors, 'Stage 1 must remain the current delivery.');
  }
  if (scope.stages?.stage2 !== 'FOUNDATION_ONLY') {
    addError(errors, 'Stage 2 must remain foundation-only.');
  }
  if (scope.stages?.stage3 !== 'EXCLUDED') {
    addError(errors, 'Stage 3 must remain excluded from the current scope.');
  }

  if (scope.authentication?.mode !== 'LOCAL_JWT_RBAC') {
    addError(errors, 'The current authentication mode must remain LOCAL_JWT_RBAC.');
  }
  if (scope.authentication?.sso !== 'EXCLUDED') {
    addError(errors, 'SSO must remain excluded from the current scope.');
  }
  if (!arraysEqual(
    scope.authentication?.primaryProductPersonas,
    ['ADMIN', 'NCC_MONITOR', 'READ_ONLY'],
  )) {
    addError(errors, 'Primary product personas must be ADMIN, NCC_MONITOR, and READ_ONLY.');
  }
  if (!arraysEqual(
    scope.authentication?.supportingLeastPrivilegeRoles,
    ['DATA_MANAGER', 'AUDITOR'],
  )) {
    addError(errors, 'Supporting backend roles must remain DATA_MANAGER and AUDITOR.');
  }

  if (scope.dataAuthority?.clinicalOneDirection !== 'READ_ONLY_INBOUND') {
    addError(errors, 'Clinical One must remain read-only inbound.');
  }
  if (scope.dataAuthority?.csvPurpose !== 'EDC_EXPORT_BASELINE_AND_API_OUTAGE_FALLBACK') {
    addError(errors, 'CSV must remain an EDC-export baseline and API-outage fallback.');
  }
  if (!arraysEqual(scope.dataAuthority?.localWritableSubjectFields, ['nsc'])) {
    addError(errors, 'NSC Assignment must remain the only local writable subject field.');
  }
  if (scope.dataAuthority?.clinicalWriteback !== false) {
    addError(errors, 'Clinical One write-back must remain disabled.');
  }
  if (!arraysEqual(scope.dataAuthority?.effectiveValuePrecedence, ['MANUAL', 'C1', 'DERIVED'])) {
    addError(errors, 'Effective value precedence must remain MANUAL, C1, DERIVED.');
  }

  const activation = scope.clinicalOneActivation;
  if (activation?.checkedInRuntime !== 'FAIL_CLOSED') {
    addError(errors, 'The checked-in Clinical One runtime must remain fail-closed.');
  }
  if (activation?.approvedSubjectComponentUat !== 'PASS') {
    addError(errors, 'The approved-subject component UAT must be recorded as PASS.');
  }
  if (activation?.normalIncrementalAcceptance !== 'PENDING_EVENT_EVIDENCE') {
    addError(errors, 'Normal incremental acceptance must remain pending event evidence.');
  }
  if (activation?.customerAuthorization !== 'APPROVED_TEST_LIVE_SYNC') {
    addError(errors, 'Customer authorization must remain APPROVED_TEST_LIVE_SYNC.');
  }
  if (activation?.sensitiveSourceDisplay !== 'ADMIN_ONLY_DIRECT_VALUES') {
    addError(errors, 'Sensitive source display must remain administrator-only direct values.');
  }
  const approvedTestOperations = [
    'MANUAL_FULL_TEST',
    'MANUAL_INCREMENTAL_TEST',
    'MANUAL_REPROCESS_TEST',
    'AUTOMATIC_INCREMENTAL_TEST',
  ];
  if (!arraysEqual(activation?.currentlyApprovedRealApiOperations, approvedTestOperations)) {
    addError(errors, 'Customer-approved real API operations must include the exact TEST live-sync set.');
  }
  if (!arraysEqual(activation?.maximumOperationAfterValidBatch7JAcceptance, approvedTestOperations)) {
    addError(errors, 'Valid Batch 7J acceptance must authorize the exact customer-approved TEST live-sync set.');
  }
  if (!arraysEqual(activation?.unapprovedOperations, ['PRODUCTION'])) {
    addError(errors, 'Production Clinical One synchronization must remain unapproved.');
  }
}

function validateRequirementRegistry(scope, traceability, errors) {
  if (!Array.isArray(scope?.requirements)) {
    addError(errors, 'Product scope requirements must be an array.');
    return;
  }
  if (!Array.isArray(traceability?.entries)) {
    addError(errors, 'Traceability entries must be an array.');
    return;
  }
  if (traceability.schemaVersion !== 1) {
    addError(errors, 'Traceability schemaVersion must be 1.');
  }
  if (scope.scopeId !== traceability.scopeId) {
    addError(errors, 'Product scope and traceability scopeId values must match.');
  }

  const scopeById = new Map();
  for (const requirement of scope.requirements) {
    if (!isRecord(requirement) || typeof requirement.id !== 'string') {
      addError(errors, 'Every scope requirement must have a string id.');
      continue;
    }
    if (scopeById.has(requirement.id)) {
      addError(errors, `Duplicate scope requirement: ${requirement.id}.`);
      continue;
    }
    if (!ALL_STATUSES.has(requirement.status)) {
      addError(errors, `Unsupported scope status for ${requirement.id}: ${requirement.status}.`);
    }
    scopeById.set(requirement.id, requirement);
  }

  const traceById = new Map();
  for (const entry of traceability.entries) {
    if (!isRecord(entry) || typeof entry.requirementId !== 'string') {
      addError(errors, 'Every traceability entry must have a string requirementId.');
      continue;
    }
    if (traceById.has(entry.requirementId)) {
      addError(errors, `Duplicate traceability entry: ${entry.requirementId}.`);
      continue;
    }
    traceById.set(entry.requirementId, entry);
  }

  const expectedIds = sortedUnique([...EXPECTED_REQUIREMENTS.keys()]);
  const scopeIds = sortedUnique([...scopeById.keys()]);
  const traceIds = sortedUnique([...traceById.keys()]);
  if (!arraysEqual(scopeIds, expectedIds)) {
    addError(errors, 'Scope requirements do not match the approved current registry.');
  }
  if (!arraysEqual(traceIds, expectedIds)) {
    addError(errors, 'Traceability entries do not cover the approved current registry exactly.');
  }

  for (const [id, expectedStatus] of EXPECTED_REQUIREMENTS) {
    const requirement = scopeById.get(id);
    const entry = traceById.get(id);
    if (requirement?.status !== expectedStatus) {
      addError(errors, `${id} must remain ${expectedStatus}.`);
    }
    if (entry?.status !== expectedStatus) {
      addError(errors, `${id} traceability status must remain ${expectedStatus}.`);
    }
    if (requirement && entry && requirement.status !== entry.status) {
      addError(errors, `${id} scope and traceability statuses do not match.`);
    }
    if (CURRENT_STATUSES.has(expectedStatus) || expectedStatus === 'FOUNDATION_ONLY') {
      if (!Array.isArray(entry?.implementation) || entry.implementation.length === 0) {
        addError(errors, `${id} must cite implementation evidence.`);
      }
      if (!Array.isArray(entry?.verification) || entry.verification.length === 0) {
        addError(errors, `${id} must cite automated verification evidence.`);
      }
    }
    if (expectedStatus === 'EXCLUDED') {
      if (entry?.implementation?.length || entry?.verification?.length || entry?.apiOperations?.length) {
        addError(errors, `${id} is excluded and must not claim implementation or API evidence.`);
      }
    }
    if (expectedStatus === 'PENDING_EXTERNAL_EVIDENCE') {
      if (entry?.externalEvidence?.currentState !== 'PENDING_EVENT_EVIDENCE') {
        addError(errors, `${id} must retain PENDING_EVENT_EVIDENCE.`);
      }
      if (entry?.externalEvidence?.requiredOutcome !== 'PASS') {
        addError(errors, `${id} must require a real PASS outcome.`);
      }
      if (entry?.externalEvidence?.trackedEvidenceAllowed !== false) {
        addError(errors, `${id} evidence must remain untracked and sanitized.`);
      }
    }
  }
}

async function validateEvidence(root, traceability, errors) {
  if (!Array.isArray(traceability?.entries)) return;
  for (const entry of traceability.entries) {
    for (const group of ['implementation', 'verification']) {
      if (!Array.isArray(entry[group])) continue;
      for (const evidence of entry[group]) {
        const label = `${entry.requirementId} ${group}`;
        if (!isRecord(evidence)) {
          addError(errors, `${label} evidence must be an object.`);
          continue;
        }
        const safePath = safeRepositoryPath(root, evidence.path);
        if (!safePath) {
          addError(errors, `${label} has an unsafe path: ${String(evidence.path)}.`);
          continue;
        }
        try {
          const details = await stat(safePath.absolute);
          if (!details.isFile()) {
            addError(errors, `${label} path is not a file: ${safePath.normalized}.`);
            continue;
          }
          const contents = await readFile(safePath.absolute, 'utf8');
          if (!Array.isArray(evidence.contains) || evidence.contains.length === 0) {
            addError(errors, `${label} must contain at least one anchored phrase.`);
            continue;
          }
          for (const phrase of evidence.contains) {
            if (typeof phrase !== 'string' || phrase.length < 3) {
              addError(errors, `${label} has an invalid anchored phrase.`);
            } else if (!contents.includes(phrase)) {
              addError(errors, `${label} anchor not found in ${safePath.normalized}: ${phrase}.`);
            }
          }
        } catch {
          addError(errors, `${label} file is missing: ${safePath.normalized}.`);
        }
      }
    }
  }
}

function validateApiOperations(traceability, openApi, errors) {
  if (!isRecord(openApi?.paths)) {
    addError(errors, 'Frozen OpenAPI paths are unavailable.');
    return;
  }
  for (const entry of traceability?.entries ?? []) {
    if (!Array.isArray(entry.apiOperations)) {
      addError(errors, `${entry.requirementId} apiOperations must be an array.`);
      continue;
    }
    for (const operation of entry.apiOperations) {
      const match = /^(GET|POST|PATCH|PUT|DELETE) (\/api\/v1\/\S+)$/.exec(operation);
      if (!match) {
        addError(errors, `${entry.requirementId} has an invalid API operation: ${operation}.`);
        continue;
      }
      const [, method, route] = match;
      if (!openApi.paths[route]?.[method.toLowerCase()]) {
        addError(errors, `${entry.requirementId} API operation is absent from the frozen contract: ${operation}.`);
      }
    }
  }

  const forbiddenSegments = ['/sso', '/oidc', '/stage3'];
  for (const route of Object.keys(openApi.paths)) {
    const lower = route.toLowerCase();
    for (const segment of forbiddenSegments) {
      if (lower.includes(segment)) {
        addError(errors, `Excluded scope leaked into the API contract: ${route}.`);
      }
    }
  }
}

function validateAuthorization(scope, authorization, errors) {
  if (!isRecord(authorization?.rolePermissions)) {
    addError(errors, 'Frozen authorization rolePermissions are unavailable.');
    return;
  }
  const declaredRoles = sortedUnique([
    ...(scope.authentication?.primaryProductPersonas ?? []),
    ...(scope.authentication?.supportingLeastPrivilegeRoles ?? []),
  ]);
  const contractRoles = sortedUnique(Object.keys(authorization.rolePermissions));
  if (!arraysEqual(declaredRoles, contractRoles)) {
    addError(errors, 'Product-scope roles do not match the frozen authorization contract.');
  }

  const primary = scope.authentication?.primaryProductPersonas ?? [];
  for (const role of primary) {
    if (!authorization.rolePermissions[role]?.includes('subject:read')) {
      addError(errors, `${role} must retain subject:read.`);
    }
  }
  if (!authorization.rolePermissions.ADMIN?.includes('import:manage')) {
    addError(errors, 'ADMIN must retain import:manage.');
  }
  if (!authorization.rolePermissions.ADMIN?.includes('subject:sensitive:read')) {
    addError(errors, 'ADMIN must retain subject:sensitive:read.');
  }
  for (const role of ['NCC_MONITOR', 'READ_ONLY', 'DATA_MANAGER', 'AUDITOR']) {
    if (authorization.rolePermissions[role]?.includes('subject:sensitive:read')) {
      addError(errors, `${role} must not receive subject:sensitive:read.`);
    }
  }
  if (authorization.rolePermissions.NCC_MONITOR?.includes('import:manage')) {
    addError(errors, 'NCC_MONITOR must not receive import:manage.');
  }
  if (!authorization.rolePermissions.NCC_MONITOR?.includes('subject:write')) {
    addError(errors, 'NCC_MONITOR must retain subject:write for NSC Assignment.');
  }
  if (authorization.rolePermissions.READ_ONLY?.includes('subject:write')) {
    addError(errors, 'READ_ONLY must not receive subject:write.');
  }
}

function validateVersionAlignment(scope, openApi, authorization, packageDocument, errors) {
  const versions = {
    'product scope': scope?.applicationVersion,
    package: packageDocument?.version,
    OpenAPI: openApi?.info?.version,
    authorization: authorization?.applicationVersion,
  };
  const uniqueVersions = new Set(Object.values(versions));
  if (uniqueVersions.has(undefined) || uniqueVersions.size !== 1) {
    addError(
      errors,
      `Application versions must match across scope, package, OpenAPI, and authorization: ${JSON.stringify(versions)}.`,
    );
  }
}

async function validateSourceGuardrails(root, errors) {
  const manualDto = await readFile(path.join(root, 'src/common/dto/subject.dto.ts'), 'utf8');
  if (!manualDto.includes("@IsIn(['nsc'])") || !manualDto.includes("key!: 'nsc'")) {
    addError(errors, 'The manual subject DTO no longer proves NSC-only writes.');
  }

  const clinicalOneClient = await readFile(
    path.join(root, 'src/clinical-one/clinical-one.client.ts'),
    'utf8',
  );
  for (const method of ['PUT', 'PATCH', 'DELETE']) {
    if (clinicalOneClient.includes(`method: '${method}'`)) {
      addError(errors, `Clinical One client contains an unapproved ${method} request.`);
    }
  }

  const stage2Projection = await readFile(
    path.join(root, 'src/reports/stage2-draft.projection.ts'),
    'utf8',
  );
  if (!stage2Projection.includes('stage2-draft-v1')) {
    addError(errors, 'Stage 2 must retain its explicit draft projection version.');
  }
  if (!stage2Projection.includes('isRequired: false')) {
    addError(errors, 'Stage 2 draft fields must remain non-required.');
  }
}

export async function validateProductScope(options = {}) {
  const root = path.resolve(options.root ?? PROJECT_ROOT);
  const errors = [];
  let documents;
  try {
    documents = await loadDocuments(root, options.documents);
  } catch (error) {
    return {
      ok: false,
      errors: [`Could not load Batch 8A contract documents: ${error.message}`],
      scopeId: null,
      requirementCount: 0,
      tracedApiOperationCount: 0,
    };
  }

  const {
    scope,
    traceability,
    openApi,
    authorization,
    package: packageDocument,
  } = documents;
  validateScopeBoundary(scope, errors);
  validateRequirementRegistry(scope, traceability, errors);
  await validateEvidence(root, traceability, errors);
  validateApiOperations(traceability, openApi, errors);
  validateAuthorization(scope, authorization, errors);
  validateVersionAlignment(scope, openApi, authorization, packageDocument, errors);
  await validateSourceGuardrails(root, errors);

  return {
    ok: errors.length === 0,
    errors,
    scopeId: scope?.scopeId ?? null,
    requirementCount: Array.isArray(scope?.requirements) ? scope.requirements.length : 0,
    tracedApiOperationCount: (traceability?.entries ?? [])
      .flatMap((entry) => entry.apiOperations ?? []).length,
  };
}

async function main() {
  const report = await validateProductScope();
  if (!report.ok) {
    console.error('ZERO2 Batch 8A product-scope verification failed:');
    for (const error of report.errors) {
      console.error(`- ${error}`);
    }
    process.exitCode = 1;
    return;
  }
  console.log(
    `ZERO2 Batch 8A product-scope verification passed: ${report.requirementCount} requirements and ${report.tracedApiOperationCount} traced API operations for ${report.scopeId}.`,
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  await main();
}
