import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseCsvDocument } from './stage1-business-uat.mjs';

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
export const PROJECT_ROOT = path.resolve(scriptDirectory, '..');

const documentPaths = Object.freeze({
  manifest: 'contracts/stage1-business-uat.v1.json',
  scope: 'contracts/product-scope.v1.json',
  authorization: 'contracts/authorization.v1.json',
  openApi: 'contracts/openapi.v1.json',
  package: 'package.json',
});

const sourcePaths = Object.freeze({
  fixture: 'samples/stage1-business-uat.csv',
  runner: 'scripts/stage1-business-uat.mjs',
  cli: 'scripts/run-stage1-business-uat.mjs',
  powerShell: 'scripts/run-stage1-business-uat.ps1',
  documentation: 'docs/BATCH8B_STAGE1_BUSINESS_UAT.md',
  workflow: '.github/workflows/ci.yml',
  gitignore: '.gitignore',
  dashboard: 'web/src/Zero2Dashboard.tsx',
  userAdministration: 'web/src/UserAdministration.tsx',
  webTypes: 'web/src/api/new-ui-types.ts',
});

const expectedJourneyIds = [
  'RUNTIME_AND_WEB_SHELL',
  'AUTHENTICATION_AND_RBAC',
  'LOCAL_USER_ADMINISTRATION',
  'C1_CSV_IMPORT_AND_DURABLE_JOB',
  'DASHBOARD_RECONCILIATION',
  'SUBJECT_LIST_DETAIL_AND_PROJECTION',
  'NSC_ASSIGNMENT_AND_WORK_QUEUE',
  'PERSONAL_SAVED_FILTER',
  'CURRENT_AND_SELECTED_EXPORT',
  'AUDIT_REDACTION_AND_PROVENANCE',
  'NEGATIVE_ROLE_BOUNDARIES',
];

const expectedPersonas = ['ADMIN', 'NCC_MONITOR', 'READ_ONLY'];

function add(errors, message) {
  errors.push(message);
}

function equalArray(left, right) {
  return Array.isArray(left)
    && Array.isArray(right)
    && left.length === right.length
    && left.every((item, index) => item === right[index]);
}

async function readJson(root, relativePath) {
  return JSON.parse(await readFile(path.join(root, relativePath), 'utf8'));
}

async function loadDocuments(root, provided = {}) {
  const documents = {};
  for (const [key, relativePath] of Object.entries(documentPaths)) {
    documents[key] = provided[key] ?? await readJson(root, relativePath);
  }
  return documents;
}

async function loadSources(root, provided = {}) {
  const sources = {};
  for (const [key, relativePath] of Object.entries(sourcePaths)) {
    sources[key] = provided[key] ?? await readFile(path.join(root, relativePath), 'utf8');
  }
  return sources;
}

function validateBoundary(manifest, scope, packageDocument, errors) {
  if (manifest?.schemaVersion !== 1) add(errors, 'UAT schemaVersion must be 1.');
  if (manifest?.scopeId !== scope?.scopeId) add(errors, 'UAT and product scope IDs must match.');
  if (manifest?.productVersion !== packageDocument?.version
    || manifest?.productVersion !== scope?.applicationVersion) {
    add(errors, 'UAT, product scope, and package versions must match.');
  }
  if (scope?.stages?.stage1 !== 'CURRENT_DELIVERY') {
    add(errors, 'Stage 1 must remain the current delivery.');
  }
  const boundary = manifest?.executionBoundary;
  if (boundary?.environment !== 'LOCAL_OR_CI_DOCKER_ONLY') {
    add(errors, 'Business UAT must remain local/CI Docker only.');
  }
  if (boundary?.dataClass !== 'SYNTHETIC_TEST_DATA_ONLY') {
    add(errors, 'Business UAT must use synthetic test data only.');
  }
  if (boundary?.clinicalOneCredentialsRequired !== false
    || boundary?.clinicalOneOperationsAllowed !== false) {
    add(errors, 'Business UAT must not require credentials or call Clinical One.');
  }
  if (boundary?.remoteTargetsAllowedByDefault !== false) {
    add(errors, 'Remote UAT targets must remain opt-in.');
  }
  for (const property of [
    'reportContainsSensitiveData',
    'reportContainsSubjectIdentifiers',
    'reportContainsAccessTokens',
  ]) {
    if (boundary?.[property] !== false) {
      add(errors, `${property} must remain false.`);
    }
  }
  const acceptance = manifest?.acceptance;
  if (acceptance?.requiredOverallOutcome !== 'PASS'
    || acceptance?.requiredJourneyOutcome !== 'PASS') {
    add(errors, 'Every journey and the overall UAT must require PASS.');
  }
  if (acceptance?.savedFilterCleanupRequired !== true) {
    add(errors, 'Saved-filter cleanup must remain mandatory.');
  }
  if (acceptance?.managedAccountDeactivationRequired !== true) {
    add(errors, 'Synthetic managed-account deactivation must remain mandatory.');
  }
  if (acceptance?.dashboardCountReconciliationRequired !== true) {
    add(errors, 'Dashboard count reconciliation must remain mandatory.');
  }
  if (acceptance?.clinicalOneTriggerOrConfigurationEndpointsMustNotBeCalled !== true) {
    add(errors, 'Clinical One trigger/configuration endpoints must remain forbidden.');
  }
}

function validatePersonas(manifest, authorization, errors) {
  const roles = (manifest?.personas ?? []).map((persona) => persona.role);
  if (!equalArray(roles, expectedPersonas)) {
    add(errors, 'UAT personas must be ADMIN, NCC_MONITOR, and READ_ONLY.');
  }
  for (const persona of manifest?.personas ?? []) {
    const granted = new Set(authorization?.rolePermissions?.[persona.role] ?? []);
    for (const permission of persona.requiredPermissions ?? []) {
      if (!granted.has(permission)) {
        add(errors, `${persona.role} required permission is absent from authorization: ${permission}.`);
      }
    }
    for (const permission of persona.forbiddenPermissions ?? []) {
      if (granted.has(permission)) {
        add(errors, `${persona.role} forbidden permission is granted: ${permission}.`);
      }
    }
  }
}

function validateJourneys(manifest, openApi, errors) {
  const ids = (manifest?.journeys ?? []).map((journey) => journey.id);
  if (!equalArray(ids, expectedJourneyIds)) {
    add(errors, 'UAT journeys must match the approved current registry and order.');
  }
  const seenOperations = new Set();
  let operationCount = 0;
  for (const journey of manifest?.journeys ?? []) {
    if (!Array.isArray(journey.operations) || journey.operations.length === 0) {
      add(errors, `${journey.id} must cite at least one frozen API operation.`);
      continue;
    }
    for (const operation of journey.operations) {
      operationCount += 1;
      const match = /^(GET|POST|PATCH|DELETE) (\/api\/v1\/\S+)$/.exec(operation);
      if (!match) {
        add(errors, `${journey.id} has an invalid operation: ${operation}.`);
        continue;
      }
      const [, method, route] = match;
      if (!openApi?.paths?.[route]?.[method.toLowerCase()]) {
        add(errors, `${journey.id} operation is absent from frozen OpenAPI: ${operation}.`);
      }
      if (/\/sync\/clinical-one\/(runs|mapping|schedule)(?:\/|$)/.test(route)) {
        add(errors, `Business UAT cannot call a Clinical One execution/configuration route: ${operation}.`);
      }
      seenOperations.add(operation);
    }
  }
  if (operationCount < 25 || seenOperations.size < 20) {
    add(errors, 'Business UAT operation coverage is incomplete.');
  }
  return seenOperations.size;
}

function validateFixture(manifest, fixture, errors) {
  let rows;
  try {
    const records = parseCsvDocument(fixture);
    const headerIndex = records.findIndex((record) => record.includes('Subject Number'));
    if (headerIndex < 0) throw new Error('CSV_HEADER_MISSING');
    const header = records[headerIndex];
    rows = records.slice(headerIndex + 1).map((values) => Object.fromEntries(
      header.map((name, index) => [name, values[index] ?? '']),
    ));
  } catch {
    add(errors, 'Synthetic UAT fixture is not valid CSV.');
    return;
  }
  const identifiers = rows.map((row) => row['Subject Number']);
  if (!equalArray(identifiers, ['Z08-B8B-001', 'Z08-B8B-002'])) {
    add(errors, 'Synthetic UAT fixture must contain exactly the two approved Batch 8B subjects.');
  }
  if (manifest?.executionBoundary?.fixturePath !== 'samples/stage1-business-uat.csv') {
    add(errors, 'UAT manifest must point to the checked-in synthetic fixture.');
  }
  if (!fixture.includes('synthetic')) {
    add(errors, 'UAT fixture must identify itself as synthetic data.');
  }
}

function validateImplementation(sources, packageDocument, errors) {
  const requiredRunnerAnchors = [
    'assertSafeTargets',
    'assertSanitizedReport',
    'clinicalOneTriggerOrConfigurationEndpointsCalled: false',
    'savedFilterDeleted',
    'managedAccountDeactivated',
    "runJourney('LOCAL_USER_ADMINISTRATION'",
    'dashboardCountsReconcile',
    "expected: [403]",
  ];
  for (const anchor of requiredRunnerAnchors) {
    if (!sources.runner.includes(anchor)) add(errors, `UAT runner anchor is missing: ${anchor}.`);
  }
  if (/CLINICAL_ONE_CLIENT_(?:ID|SECRET)|C1_CREDENTIAL_FILE/.test(sources.runner)) {
    add(errors, 'UAT runner must not load Clinical One credentials.');
  }
  if (!sources.cli.includes('BATCH8B_STAGE1_UAT_INITIALIZATION_FAILED')) {
    add(errors, 'UAT CLI must fail with a sanitized initialization error.');
  }
  if (!sources.powerShell.includes('Batch 8B Stage 1 business UAT failed safely')) {
    add(errors, 'PowerShell UAT wrapper must preserve the safe failure contract.');
  }
  if (!sources.gitignore.split(/\r?\n/).includes('/reports/')) {
    add(errors, 'Sanitized runtime reports must remain untracked by default.');
  }
  if (packageDocument?.scripts?.['stage1:uat'] !== 'node scripts/run-stage1-business-uat.mjs') {
    add(errors, 'package.json must expose the stage1:uat command.');
  }
  if (packageDocument?.scripts?.['stage1:uat:check'] !== 'node scripts/verify-stage1-business-uat.mjs') {
    add(errors, 'package.json must expose the stage1:uat:check command.');
  }
  if (!packageDocument?.scripts?.['verify:batch8b']?.includes('verify:batch8a')
    || !packageDocument?.scripts?.['verify:batch8b']?.includes('stage1:uat:check')) {
    add(errors, 'verify:batch8b must retain Batch 8A and the UAT contract gate.');
  }
  if (packageDocument?.devDependencies?.typescript !== '5.5.4') {
    add(errors, 'TypeScript must remain pinned to the parser-supported 5.5.4 toolchain.');
  }
  if (!sources.workflow.includes('npm run stage1:uat')) {
    add(errors, 'Docker CI must execute the live Stage 1 business UAT.');
  }
  if (!sources.documentation.includes('does not read `../clinical_one.json`')
    || !sources.documentation.toLowerCase().includes('all eleven journeys must pass')) {
    add(errors, 'Batch 8B documentation must preserve the credential-free, all-pass boundary.');
  }
  if (!sources.dashboard.includes('Personal saved views')
    || !sources.dashboard.includes('api.createSavedFilter')
    || !sources.dashboard.includes('api.queryAllSavedFilterSubjects')) {
    add(errors, 'The accepted React UI must expose personal saved-filter journeys.');
  }
  if (!sources.dashboard.includes("view === 'users'")
    || !sources.dashboard.includes("permissions.includes('user:manage')")
    || !sources.userAdministration.includes('User administration')) {
    add(errors, 'The accepted React UI must expose permission-gated local user administration.');
  }
  if (!sources.dashboard.includes('canViewSync')
    || sources.dashboard.includes("role: 'VIEWER'")) {
    add(errors, 'The Dashboard must enforce the READ_ONLY synchronisation boundary.');
  }
  if (!sources.webTypes.includes("'READ_ONLY'")
    || sources.webTypes.includes("'VIEWER'")) {
    add(errors, 'Web role types must use READ_ONLY rather than the retired VIEWER label.');
  }
}

export async function validateStage1BusinessUat(options = {}) {
  const root = options.root ?? PROJECT_ROOT;
  const documents = await loadDocuments(root, options.documents);
  const sources = await loadSources(root, options.sources);
  const errors = [];
  validateBoundary(documents.manifest, documents.scope, documents.package, errors);
  validatePersonas(documents.manifest, documents.authorization, errors);
  const tracedApiOperationCount = validateJourneys(
    documents.manifest,
    documents.openApi,
    errors,
  );
  validateFixture(documents.manifest, sources.fixture, errors);
  validateImplementation(sources, documents.package, errors);
  return {
    ok: errors.length === 0,
    errors,
    journeyCount: documents.manifest?.journeys?.length ?? 0,
    tracedApiOperationCount,
  };
}

async function main() {
  const report = await validateStage1BusinessUat();
  if (!report.ok) {
    console.error('ZERO2 Batch 8B Stage 1 business UAT verification failed:');
    report.errors.forEach((error) => console.error(`- ${error}`));
    process.exitCode = 1;
    return;
  }
  console.log(
    `ZERO2 Batch 8B UAT verification passed: ${report.journeyCount} journeys and ${report.tracedApiOperationCount} unique frozen API operations.`,
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  await main();
}
