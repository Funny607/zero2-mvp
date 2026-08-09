import { createHash } from 'node:crypto';
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SCRIPT_DIRECTORY = path.dirname(fileURLToPath(import.meta.url));
export const PROJECT_ROOT = path.resolve(SCRIPT_DIRECTORY, '..');

const DOCUMENT_PATHS = Object.freeze({
  release: 'contracts/product-release.v1.json',
  scope: 'contracts/product-scope.v1.json',
  traceability: 'contracts/requirements-traceability.v1.json',
  stage1Uat: 'contracts/stage1-business-uat.v1.json',
  userAdministration: 'contracts/user-administration.v1.json',
  contractManifest: 'contracts/contract-manifest.json',
  package: 'package.json',
});

const EXPECTED_COMPONENTS = Object.freeze([
  'REACT_WEB',
  'NESTJS_API',
  'LOCAL_USER_ADMINISTRATION',
  'BACKGROUND_WORKER',
  'POSTGRES_MIGRATIONS_AND_SEED',
  'FROZEN_CONTRACTS',
  'DOCKER_DEVELOPMENT_STACK',
  'ACCEPTANCE_AND_RELEASE_TOOLS',
  'PROJECT_DOCUMENTATION',
]);

const EXPECTED_FORBIDDEN_PATHS = Object.freeze([
  '.git/',
  '.env',
  'clinical_one.json',
  'reports/',
  'release/',
  'node_modules/',
  'web/node_modules/',
  'dist/',
  'web/dist/',
  'real-data/',
  'private-data/',
  'sensitive-data/',
  'database-backups/',
  'zero2-backups/',
  'data/',
  'uploads/',
]);

const EXPECTED_JOURNEYS = Object.freeze([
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
]);

const DENIED_REPORT_KEYS = new Set([
  'accessToken',
  'authorization',
  'password',
  'email',
  'subjectId',
  'subjectNumber',
  'batchId',
  'jobId',
  'savedFilterId',
]);

function isRecord(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function arraysEqual(left, right) {
  return Array.isArray(left)
    && Array.isArray(right)
    && left.length === right.length
    && left.every((value, index) => value === right[index]);
}

function add(errors, message) {
  errors.push(message);
}

async function json(root, relativePath) {
  return JSON.parse(await readFile(path.join(root, relativePath), 'utf8'));
}

async function loadDocuments(root, provided = {}) {
  const documents = {};
  for (const [key, relativePath] of Object.entries(DOCUMENT_PATHS)) {
    documents[key] = provided[key] ?? await json(root, relativePath);
  }
  return documents;
}

function walk(value, visit) {
  if (Array.isArray(value)) {
    value.forEach((item) => walk(item, visit));
    return;
  }
  if (!isRecord(value)) return;
  for (const [key, child] of Object.entries(value)) {
    visit(key, child);
    walk(child, visit);
  }
}

function validateReleaseBoundary(documents, errors) {
  const release = documents.release;
  const scope = documents.scope;
  const stage1 = documents.stage1Uat;
  const userAdministration = documents.userAdministration;
  const packageDocument = documents.package;
  const contractManifest = documents.contractManifest;

  if (release?.schemaVersion !== 1) add(errors, 'Product release schemaVersion must be 1.');
  if (release?.releaseClassification !== 'STAGE1_SOURCE_RELEASE_CANDIDATE') {
    add(errors, 'Release classification must remain STAGE1_SOURCE_RELEASE_CANDIDATE.');
  }
  if (release?.scopeId !== scope?.scopeId || release?.scopeId !== stage1?.scopeId) {
    add(errors, 'Release, product scope, and Stage 1 UAT scope IDs must match.');
  }
  if (userAdministration?.scopeId !== release?.scopeId
      || userAdministration?.applicationVersion !== release?.applicationVersion
      || userAdministration?.authenticationMode !== 'LOCAL_PASSWORD_JWT_NO_SSO') {
    add(errors, 'Local user administration must match the release scope, version, and no-SSO boundary.');
  }
  const versions = [
    release?.applicationVersion,
    scope?.applicationVersion,
    stage1?.productVersion,
    packageDocument?.version,
    contractManifest?.applicationVersion,
  ];
  if (new Set(versions).size !== 1 || versions.some((value) => typeof value !== 'string')) {
    add(errors, 'Every release, scope, UAT, package, and frozen-contract version must match.');
  }

  const delivery = release?.deliveryState;
  if (delivery?.stage1BusinessUat !== 'PASS_REQUIRED') {
    add(errors, 'Stage 1 business UAT must remain required for a source candidate.');
  }
  if (delivery?.localUserAdministration !== 'DELIVERED') {
    add(errors, 'Local user administration must remain delivered in the source candidate.');
  }
  if (delivery?.clinicalOneApprovedSubjectComponent !== 'PASS') {
    add(errors, 'Approved-subject Clinical One component UAT must remain PASS.');
  }
  if (delivery?.clinicalOneNormalIncremental !== scope?.clinicalOneActivation?.normalIncrementalAcceptance) {
    add(errors, 'Release Clinical One incremental state must match the product scope.');
  }
  if (delivery?.clinicalOneCheckedInRuntime !== 'FAIL_CLOSED'
      || scope?.clinicalOneActivation?.checkedInRuntime !== 'FAIL_CLOSED') {
    add(errors, 'The checked-in Clinical One runtime must remain fail-closed.');
  }
  if (delivery?.sso !== 'EXCLUDED' || scope?.authentication?.sso !== 'EXCLUDED') {
    add(errors, 'SSO must remain excluded from this release.');
  }
  if (delivery?.productionPlatform !== 'EXCLUDED') {
    add(errors, 'Organisation production-platform ownership must remain excluded.');
  }
  if ((scope?.clinicalOneActivation?.currentlyApprovedRealApiOperations ?? []).length !== 0) {
    add(errors, 'No real Clinical One operation may be claimed by this source candidate.');
  }

  if (release?.artifact?.kind !== 'COMPLETE_COMMITTED_SOURCE') {
    add(errors, 'The release artifact must be complete committed source.');
  }
  if (release?.artifact?.archiveRoot !== 'zero2-mvp/') {
    add(errors, 'The complete archive must use the zero2-mvp/ root.');
  }
  if (!arraysEqual(release?.artifact?.includedComponents, EXPECTED_COMPONENTS)) {
    add(errors, 'Release components must include the complete approved product.');
  }
  if (!arraysEqual(release?.artifact?.forbiddenTrackedPaths, EXPECTED_FORBIDDEN_PATHS)) {
    add(errors, 'Release forbidden-path policy has drifted.');
  }

  const evidence = release?.evidence?.stage1BusinessUat;
  if (evidence?.required !== true
      || evidence?.requiredOverall !== 'PASS'
      || evidence?.uatId !== stage1?.uatId
      || evidence?.purpose !== 'STAGE1_END_TO_END_BUSINESS_ACCEPTANCE'
      || evidence?.dataClassification !== 'SYNTHETIC_TEST_DATA_ONLY'
      || evidence?.expectedSubjectCount !== 2
      || !arraysEqual(evidence?.requiredJourneys, EXPECTED_JOURNEYS)) {
    add(errors, 'Stage 1 release evidence contract has drifted.');
  }
  if (evidence?.reportContainsSensitiveData !== false
      || evidence?.reportContainsSubjectIdentifiers !== false
      || evidence?.reportContainsAccessTokens !== false) {
    add(errors, 'Stage 1 release evidence must remain sanitized.');
  }
  const incremental = release?.evidence?.clinicalOneNormalIncremental;
  if (incremental?.requiredForThisSourceCandidate !== false
      || incremental?.currentState !== 'PENDING_EVENT_EVIDENCE') {
    add(errors, 'External incremental evidence must remain pending and non-blocking only while fail-closed.');
  }

  const provenance = release?.provenance;
  for (const key of [
    'cleanWorkingTreeRequired',
    'mergedMainRequired',
    'originMainMatchRequiredWhenRemoteExists',
    'gitArchiveRequired',
    'sha256SidecarRequired',
    'manifestRequired',
  ]) {
    if (provenance?.[key] !== true) add(errors, `Release provenance ${key} must be true.`);
  }

  const qualification = release?.qualification;
  if (qualification?.sourceCommand !== 'npm run verify:batch8e'
      || qualification?.userAdministrationCommand !== 'npm run account:check'
      || qualification?.businessUatCommand !== 'npm run stage1:uat'
      || qualification?.evidenceCommand !== 'npm run release:check -- --latest-report'
      || qualification?.windowsCommand !== 'scripts/verify_product_rc.ps1'
      || qualification?.packageCommand !== 'npm run release:package') {
    add(errors, 'Product release qualification commands have drifted.');
  }
  if (documents.traceability?.scopeId !== release?.scopeId) {
    add(errors, 'Requirements traceability must use the release scope ID.');
  }
}

function validateWiring(documents, sources, errors) {
  const scripts = documents.package?.scripts ?? {};
  if (scripts['release:check'] !== 'node scripts/verify-product-release.mjs') {
    add(errors, 'package.json must expose the product release contract gate.');
  }
  if (scripts['release:package'] !== 'node scripts/create-product-rc.mjs') {
    add(errors, 'package.json must expose complete product source packaging.');
  }
  if (scripts['verify:batch8c'] !== 'npm run verify:batch8b && npm run release:check') {
    add(errors, 'Batch 8C must retain Batch 8B and add the release gate.');
  }
  if (!scripts['test:foundation']?.includes('verify-product-release.test.mjs')) {
    add(errors, 'Product release tests must remain in the foundation gate.');
  }
  if (!sources.packager.includes("['archive', '--format=zip', '--prefix=zero2-mvp/'")) {
    add(errors, 'Product packaging must use git archive with the approved root.');
  }
  for (const anchor of ['clean working tree', "branch !== 'main'", 'origin/main', 'validateStage1BusinessUatEvidence']) {
    if (!sources.packager.includes(anchor)) add(errors, `Product packager is missing: ${anchor}.`);
  }
  for (const anchor of ['npm run stage1:uat', 'npm run release:check', 'npm run release:package']) {
    if (!sources.powerShell.includes(anchor)) add(errors, `Windows release runner is missing: ${anchor}.`);
  }
  if (!sources.workflow.includes('npm run release:check -- --latest-report')) {
    add(errors, 'Docker CI must validate the generated Stage 1 release evidence.');
  }
}

export function validateStage1BusinessUatEvidence(report, releaseContract) {
  const errors = [];
  const expected = releaseContract?.evidence?.stage1BusinessUat;
  if (!isRecord(report)) return { ok: false, errors: ['Stage 1 UAT report must be an object.'] };
  if (report.reportVersion !== expected?.reportVersion) add(errors, 'UAT report version is not approved.');
  if (report.uatId !== expected?.uatId) add(errors, 'UAT report ID does not match the release contract.');
  if (report.scopeId !== releaseContract?.scopeId) add(errors, 'UAT report scope does not match the release.');
  if (report.purpose !== expected?.purpose) add(errors, 'UAT report purpose does not match the release.');
  if (report.persistence !== expected?.persistence) add(errors, 'UAT persistence is not the approved local database.');
  if (report.sensitiveDataIncluded !== false
      || report.subjectIdentifiersIncluded !== false
      || report.accessTokensIncluded !== false) {
    add(errors, 'UAT report must explicitly exclude sensitive data, identifiers, and tokens.');
  }
  if (report.runtime?.apiTarget !== 'LOOPBACK'
      || report.runtime?.webTarget !== 'LOOPBACK'
      || report.runtime?.clinicalOneCredentialsLoaded !== false
      || report.runtime?.clinicalOneTriggerOrConfigurationEndpointsCalled !== false) {
    add(errors, 'UAT runtime must remain local and must not activate Clinical One.');
  }
  if (report.dataset?.classification !== expected?.dataClassification
      || report.dataset?.expectedSubjectCount !== expected?.expectedSubjectCount
      || report.dataset?.identifiersIncluded !== false) {
    add(errors, 'UAT dataset is not the approved two-subject synthetic fixture.');
  }
  const journeyIds = (report.journeys ?? []).map((journey) => journey?.id);
  if (!arraysEqual(journeyIds, expected?.requiredJourneys)) {
    add(errors, 'UAT report does not contain the exact approved journey order.');
  }
  if ((report.journeys ?? []).some((journey) => journey?.outcome !== 'PASS')) {
    add(errors, 'Every Stage 1 business journey must pass.');
  }
  if (report.cleanup?.savedFilterCreated !== true
      || report.cleanup?.savedFilterDeleted !== true
      || report.cleanup?.managedAccountDeactivated !== true
      || report.cleanup?.accessTokensPersisted !== false) {
    add(errors, 'UAT cleanup must delete the temporary filter, deactivate the synthetic account, and persist no tokens.');
  }
  if (report.overall !== expected?.requiredOverall || report.failure !== undefined) {
    add(errors, 'UAT report overall outcome must be PASS without a failure block.');
  }
  if (!Number.isFinite(Date.parse(report.generatedAt))) add(errors, 'UAT generatedAt must be an ISO timestamp.');

  walk(report, (key) => {
    if (DENIED_REPORT_KEYS.has(key)) add(errors, `UAT report contains forbidden key: ${key}.`);
  });
  const serialized = JSON.stringify(report);
  if (/Bearer\s+[A-Za-z0-9._~-]+/i.test(serialized)) add(errors, 'UAT report contains a bearer token.');
  if (/[A-Fa-f0-9]{8}-[A-Fa-f0-9]{4}-[1-5][A-Fa-f0-9]{3}-[89ABab][A-Fa-f0-9]{3}-[A-Fa-f0-9]{12}/.test(serialized)) {
    add(errors, 'UAT report contains a UUID.');
  }
  return { ok: errors.length === 0, errors, journeyCount: journeyIds.length };
}

export async function latestStage1UatReport(root = PROJECT_ROOT) {
  const directory = path.join(root, 'reports', 'stage1-business-uat');
  const entries = await readdir(directory, { withFileTypes: true });
  const candidates = [];
  for (const entry of entries) {
    if (!entry.isFile() || !/^stage1-business-uat-\d{8}T\d{9}Z\.json$/.test(entry.name)) continue;
    const absolute = path.join(directory, entry.name);
    const details = await stat(absolute);
    candidates.push({ absolute, modifiedAt: details.mtimeMs });
  }
  candidates.sort((left, right) => right.modifiedAt - left.modifiedAt);
  if (!candidates.length) throw new Error('No Stage 1 business UAT report was found.');
  return candidates[0].absolute;
}

export async function sha256File(filePath) {
  return createHash('sha256').update(await readFile(filePath)).digest('hex');
}

export function releasePathIsForbidden(relativePath, releaseContract) {
  const normalized = String(relativePath).replaceAll('\\', '/').replace(/^\.\//, '');
  const segments = normalized.split('/');
  if (segments.includes('node_modules') || segments.includes('dist')) return true;
  if (segments.at(-1) === '.env' || segments.at(-1) === 'clinical_one.json') return true;
  return (releaseContract?.artifact?.forbiddenTrackedPaths ?? []).some((rule) => (
    rule.endsWith('/') ? normalized.startsWith(rule) : normalized === rule
  ));
}

export async function validateProductRelease(options = {}) {
  const root = options.root ?? PROJECT_ROOT;
  const documents = await loadDocuments(root, options.documents);
  const sources = options.sources ?? {
    packager: await readFile(path.join(root, 'scripts/create-product-rc.mjs'), 'utf8'),
    powerShell: await readFile(path.join(root, 'scripts/verify_product_rc.ps1'), 'utf8'),
    workflow: await readFile(path.join(root, '.github/workflows/ci.yml'), 'utf8'),
  };
  const errors = [];
  validateReleaseBoundary(documents, errors);
  validateWiring(documents, sources, errors);
  let evidence;
  if (options.report !== undefined) {
    evidence = validateStage1BusinessUatEvidence(options.report, documents.release);
    errors.push(...evidence.errors);
  }
  return {
    ok: errors.length === 0,
    errors,
    releaseId: documents.release?.releaseId,
    scopeId: documents.release?.scopeId,
    applicationVersion: documents.release?.applicationVersion,
    componentCount: documents.release?.artifact?.includedComponents?.length ?? 0,
    ...(evidence ? { evidenceJourneyCount: evidence.journeyCount } : {}),
    documents,
  };
}

function parseArguments(argv) {
  const result = { reportPath: null, latest: false };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '--report') {
      const value = argv[index + 1];
      if (!value) throw new Error('--report requires a path.');
      result.reportPath = path.resolve(value);
      index += 1;
    } else if (argument === '--latest-report') {
      result.latest = true;
    } else {
      throw new Error(`Unknown argument: ${argument}`);
    }
  }
  if (result.reportPath && result.latest) throw new Error('Choose --report or --latest-report, not both.');
  return result;
}

async function main() {
  const argumentsValue = parseArguments(process.argv.slice(2));
  const reportPath = argumentsValue.reportPath
    ?? (argumentsValue.latest ? await latestStage1UatReport() : null);
  const report = reportPath ? JSON.parse(await readFile(reportPath, 'utf8')) : undefined;
  const result = await validateProductRelease({ report });
  if (!result.ok) {
    console.error(result.errors.map((error) => `- ${error}`).join('\n'));
    process.exitCode = 1;
    return;
  }
  const evidence = report
    ? ` and ${result.evidenceJourneyCount} PASS business journeys`
    : '';
  console.log(
    `ZERO2 Batch 8C product release gate passed: ${result.componentCount} complete components${evidence}.`,
  );
}

if (process.argv[1]
    && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
