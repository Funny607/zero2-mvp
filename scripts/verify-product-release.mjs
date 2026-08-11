import { createHash } from 'node:crypto';
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  latestBrowserAcceptanceReport,
  validateBrowserAcceptanceReport,
} from './verify-browser-acceptance-report.mjs';
import {
  latestApplicationOperationsReport,
  validateApplicationOperationsReport,
} from './verify-application-operations-report.mjs';

const SCRIPT_DIRECTORY = path.dirname(fileURLToPath(import.meta.url));
export const PROJECT_ROOT = path.resolve(SCRIPT_DIRECTORY, '..');

const DOCUMENT_PATHS = Object.freeze({
  release: 'contracts/product-release.v1.json',
  scope: 'contracts/product-scope.v1.json',
  traceability: 'contracts/requirements-traceability.v1.json',
  stage1Uat: 'contracts/stage1-business-uat.v1.json',
  userAdministration: 'contracts/user-administration.v1.json',
  browserAcceptance: 'contracts/browser-acceptance.v1.json',
  applicationOperations: 'contracts/application-operations.v1.json',
  contractManifest: 'contracts/contract-manifest.json',
  package: 'package.json',
});

const EXPECTED_COMPONENTS = Object.freeze([
  'REACT_WEB',
  'NESTJS_API',
  'LOCAL_USER_ADMINISTRATION',
  'ADMIN_ENTITY_LOGS',
  'FILTER_PROFILE_LIFECYCLE',
  'CLINICAL_ONE_RUNTIME_CREDENTIAL_MANAGEMENT',
  'CLINICAL_ONE_TEST_SYNC_CONTROL',
  'REAL_BROWSER_ACCEPTANCE',
  'APPLICATION_SECURITY_AND_OBSERVABILITY',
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
  'test-results/',
  'playwright-report/',
  'blob-report/',
  'playwright/.auth/',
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

const EXPECTED_BROWSER_JOURNEYS = Object.freeze([
  'PUBLIC_RUNTIME_AND_LOGIN',
  'ADMIN_DASHBOARD_SUBJECT_EXPORT',
  'ADMIN_SAVED_VIEW_LIFECYCLE',
  'ADMIN_CSV_IMPORT_DURABLE_JOB',
  'ADMIN_LOCAL_USER_LIFECYCLE',
  'CLINICAL_ONE_OPERATOR_CONTROLS',
  'NCC_MONITOR_ROLE_BOUNDARY',
  'READ_ONLY_ROLE_BOUNDARY',
  'RESPONSIVE_KEYBOARD_MODAL',
]);

const EXPECTED_APPLICATION_OPERATIONS_CHECKS = Object.freeze([
  'ADMIN_OPERATIONAL_STATUS_AVAILABLE',
  'NON_ADMIN_OPERATIONAL_STATUS_DENIED',
  'LOGIN_RATE_LIMIT_ENFORCED',
  'SAFE_METRICS_AND_ALERTS',
  'REQUEST_CORRELATION_PRESENT',
]);

const EXPECTED_APPROVED_CLINICAL_ONE_TEST_OPERATIONS = Object.freeze([
  'MANUAL_FULL_TEST',
  'MANUAL_INCREMENTAL_TEST',
  'MANUAL_REPROCESS_TEST',
  'AUTOMATIC_INCREMENTAL_TEST',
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
  const browserAcceptance = documents.browserAcceptance;
  const applicationOperations = documents.applicationOperations;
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
  if (browserAcceptance?.scopeId !== release?.scopeId
      || browserAcceptance?.applicationVersion !== release?.applicationVersion
      || browserAcceptance?.purpose !== 'STAGE1_REAL_BROWSER_ACCEPTANCE') {
    add(errors, 'Real-browser acceptance must match the release scope, version, and purpose.');
  }
  if (applicationOperations?.scopeId !== release?.scopeId
      || applicationOperations?.applicationVersion !== release?.applicationVersion
      || applicationOperations?.classification !== 'APPLICATION_LEVEL_SINGLE_PROCESS_GUARDS_AND_LOCAL_OBSERVABILITY') {
    add(errors, 'Application operations must match the release scope, version, and local-only classification.');
  }
  const versions = [
    release?.applicationVersion,
    scope?.applicationVersion,
    stage1?.productVersion,
    browserAcceptance?.applicationVersion,
    applicationOperations?.applicationVersion,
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
  if (delivery?.adminEntityLogs !== 'DELIVERED') {
    add(errors, 'Audit and background-job entity logs must remain delivered.');
  }
  if (delivery?.filterProfileLifecycle !== 'DELIVERED') {
    add(errors, 'Administrator filter-profile lifecycle must remain delivered.');
  }
  if (delivery?.clinicalOneCredentialManagement !== 'DELIVERED_GUARDED') {
    add(errors, 'Clinical One administrator credential management must remain delivered and guarded.');
  }
  if (delivery?.clinicalOneManualSyncControl !== 'DELIVERED_GUARDED') {
    add(errors, 'Clinical One manual synchronization control must remain delivered and guarded.');
  }
  if (delivery?.realBrowserAcceptance !== 'PASS_REQUIRED') {
    add(errors, 'Real-browser acceptance must remain required for a source candidate.');
  }
  if (delivery?.applicationSecurityObservability !== 'PASS_REQUIRED') {
    add(errors, 'Application security and observability acceptance must remain required.');
  }
  if (delivery?.clinicalOneApprovedSubjectComponent !== 'PASS') {
    add(errors, 'Approved-subject Clinical One component UAT must remain PASS.');
  }
  if (delivery?.clinicalOneNormalIncremental !== scope?.clinicalOneActivation?.normalIncrementalAcceptance) {
    add(errors, 'Release Clinical One incremental state must match the product scope.');
  }
  if (delivery?.clinicalOneCustomerAuthorisation !== 'APPROVED_TEST_LIVE_SYNC'
      || scope?.clinicalOneActivation?.customerAuthorization !== 'APPROVED_TEST_LIVE_SYNC') {
    add(errors, 'Customer-authorised Clinical One TEST live sync must remain explicit.');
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
  if (!arraysEqual(
    scope?.clinicalOneActivation?.currentlyApprovedRealApiOperations,
    EXPECTED_APPROVED_CLINICAL_ONE_TEST_OPERATIONS,
  )) {
    add(errors, 'Release scope must retain the exact customer-approved Clinical One TEST operation set.');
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
  const browserEvidence = release?.evidence?.browserAcceptance;
  if (browserEvidence?.required !== true
      || browserEvidence?.reportVersion !== 1
      || browserEvidence?.acceptanceId !== browserAcceptance?.acceptanceId
      || browserEvidence?.purpose !== browserAcceptance?.purpose
      || browserEvidence?.persistence !== 'ZERO2_LOCAL_DEVELOPMENT_DATABASE'
      || browserEvidence?.browserEngine !== 'CHROMIUM'
      || browserEvidence?.requiredOverall !== 'PASS'
      || !arraysEqual(browserEvidence?.requiredJourneys, EXPECTED_BROWSER_JOURNEYS)) {
    add(errors, 'Real-browser release evidence contract has drifted.');
  }
  for (const key of [
    'reportContainsSensitiveData',
    'reportContainsSubjectIdentifiers',
    'reportContainsAccountIdentifiers',
    'reportContainsAccessTokens',
    'reportContainsRawErrors',
    'reportContainsBrowserArtifacts',
  ]) {
    if (browserEvidence?.[key] !== false) add(errors, `Browser release evidence ${key} must remain false.`);
  }
  const operationsEvidence = release?.evidence?.applicationOperations;
  if (operationsEvidence?.required !== true
      || operationsEvidence?.reportVersion !== 1
      || operationsEvidence?.acceptanceId !== applicationOperations?.acceptanceId
      || operationsEvidence?.purpose !== 'APPLICATION_SECURITY_AND_OBSERVABILITY_ACCEPTANCE'
      || operationsEvidence?.persistence !== 'IN_MEMORY_AGGREGATES_AND_LOCAL_SERVICE_LOGS'
      || operationsEvidence?.requiredOverall !== 'PASS'
      || !arraysEqual(operationsEvidence?.requiredChecks, EXPECTED_APPLICATION_OPERATIONS_CHECKS)) {
    add(errors, 'Application operations release evidence contract has drifted.');
  }
  for (const key of [
    'reportContainsSensitiveData',
    'reportContainsIdentifiers',
    'reportContainsCredentials',
    'reportContainsPathsQueriesOrBodies',
    'reportContainsRawErrors',
  ]) {
    if (operationsEvidence?.[key] !== false) add(errors, `Application operations release evidence ${key} must remain false.`);
  }
  const incremental = release?.evidence?.clinicalOneNormalIncremental;
  if (incremental?.requiredForThisSourceCandidate !== false
      || incremental?.currentState !== 'PENDING_EVENT_EVIDENCE'
      || incremental?.customerAuthorisation !== 'APPROVED_TEST_LIVE_SYNC'
      || !arraysEqual(
        incremental?.approvedOperations,
        EXPECTED_APPROVED_CLINICAL_ONE_TEST_OPERATIONS,
      )) {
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
  if (qualification?.sourceCommand !== 'npm run verify:batch8g'
      || qualification?.userAdministrationCommand !== 'npm run account:check'
      || qualification?.businessUatCommand !== 'npm run stage1:uat'
      || qualification?.browserAcceptanceCommand !== 'npm run browser:uat'
      || qualification?.browserEvidenceCommand !== 'npm run browser:uat:check'
      || qualification?.applicationOperationsCommand !== 'npm run observability:uat'
      || qualification?.applicationOperationsEvidenceCommand !== 'npm run observability:uat:check'
      || qualification?.evidenceCommand !== 'npm run release:check -- --latest-report --latest-browser-report --latest-operations-report'
      || qualification?.windowsCommand !== 'scripts/verify_product_rc.ps1'
      || qualification?.packageCommand !== 'npm run release:package'
      || qualification?.clinicalOneLiveActivationCommand !== 'scripts/enable-clinical-one-all-subject-test-sync.ps1'
      || qualification?.clinicalOneLiveDeactivationCommand !== 'scripts/disable-clinical-one-sync.ps1') {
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
  if (scripts['verify:batch8f'] !== 'npm run verify:batch8e && npm run browser:check') {
    add(errors, 'Product release qualification must retain Batch 8E and add Batch 8F.');
  }
  if (scripts['verify:batch8g'] !== 'npm run verify:batch8f && npm run observability:check') {
    add(errors, 'Product release qualification must retain Batch 8F and add Batch 8G.');
  }
  if (!sources.packager.includes("['archive', '--format=zip', '--prefix=zero2-mvp/'")) {
    add(errors, 'Product packaging must use git archive with the approved root.');
  }
  for (const anchor of ['clean working tree', "branch !== 'main'", 'origin/main', 'validateStage1BusinessUatEvidence', 'validateBrowserAcceptanceReport', 'validateApplicationOperationsReport']) {
    if (!sources.packager.includes(anchor)) add(errors, `Product packager is missing: ${anchor}.`);
  }
  for (const anchor of ['npm run stage1:uat', 'npm run browser:uat', 'npm run browser:uat:check', 'npm run observability:uat', 'npm run observability:uat:check', 'npm run release:check', 'npm run release:package']) {
    if (!sources.powerShell.includes(anchor)) add(errors, `Windows release runner is missing: ${anchor}.`);
  }
  if (!sources.workflow.includes('npm run release:check -- --latest-report --latest-browser-report --latest-operations-report')) {
    add(errors, 'Docker CI must validate the generated Stage 1, browser, and application operations release evidence.');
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
  let browserEvidence;
  if (options.browserReport !== undefined) {
    browserEvidence = validateBrowserAcceptanceReport(options.browserReport, documents.browserAcceptance);
    errors.push(...browserEvidence.errors);
  }
  let operationsEvidence;
  if (options.operationsReport !== undefined) {
    operationsEvidence = validateApplicationOperationsReport(options.operationsReport);
    errors.push(...operationsEvidence.errors);
  }
  return {
    ok: errors.length === 0,
    errors,
    releaseId: documents.release?.releaseId,
    scopeId: documents.release?.scopeId,
    applicationVersion: documents.release?.applicationVersion,
    componentCount: documents.release?.artifact?.includedComponents?.length ?? 0,
    ...(evidence ? { evidenceJourneyCount: evidence.journeyCount } : {}),
    ...(browserEvidence ? { browserEvidenceJourneyCount: browserEvidence.journeyCount } : {}),
    ...(operationsEvidence ? { operationsEvidenceCheckCount: operationsEvidence.checkCount } : {}),
    documents,
  };
}

function parseArguments(argv) {
  const result = {
    reportPath: null,
    latest: false,
    browserReportPath: null,
    latestBrowser: false,
    operationsReportPath: null,
    latestOperations: false,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '--report') {
      const value = argv[index + 1];
      if (!value) throw new Error('--report requires a path.');
      result.reportPath = path.resolve(value);
      index += 1;
    } else if (argument === '--latest-report') {
      result.latest = true;
    } else if (argument === '--browser-report') {
      const value = argv[index + 1];
      if (!value) throw new Error('--browser-report requires a path.');
      result.browserReportPath = path.resolve(value);
      index += 1;
    } else if (argument === '--latest-browser-report') {
      result.latestBrowser = true;
    } else if (argument === '--operations-report') {
      const value = argv[index + 1];
      if (!value) throw new Error('--operations-report requires a path.');
      result.operationsReportPath = path.resolve(value);
      index += 1;
    } else if (argument === '--latest-operations-report') {
      result.latestOperations = true;
    } else {
      throw new Error(`Unknown argument: ${argument}`);
    }
  }
  if (result.reportPath && result.latest) throw new Error('Choose --report or --latest-report, not both.');
  if (result.browserReportPath && result.latestBrowser) throw new Error('Choose --browser-report or --latest-browser-report, not both.');
  if (result.operationsReportPath && result.latestOperations) throw new Error('Choose --operations-report or --latest-operations-report, not both.');
  return result;
}

async function main() {
  const argumentsValue = parseArguments(process.argv.slice(2));
  const reportPath = argumentsValue.reportPath
    ?? (argumentsValue.latest ? await latestStage1UatReport() : null);
  const report = reportPath ? JSON.parse(await readFile(reportPath, 'utf8')) : undefined;
  const browserReportPath = argumentsValue.browserReportPath
    ?? (argumentsValue.latestBrowser ? await latestBrowserAcceptanceReport() : null);
  const browserReport = browserReportPath ? JSON.parse(await readFile(browserReportPath, 'utf8')) : undefined;
  const operationsReportPath = argumentsValue.operationsReportPath
    ?? (argumentsValue.latestOperations ? await latestApplicationOperationsReport() : null);
  const operationsReport = operationsReportPath
    ? JSON.parse(await readFile(operationsReportPath, 'utf8'))
    : undefined;
  const result = await validateProductRelease({ report, browserReport, operationsReport });
  if (!result.ok) {
    console.error(result.errors.map((error) => `- ${error}`).join('\n'));
    process.exitCode = 1;
    return;
  }
  const evidence = report
    ? ` and ${result.evidenceJourneyCount} PASS business journeys`
    : '';
  const browserEvidence = browserReport
    ? ` plus ${result.browserEvidenceJourneyCount} PASS Chromium journeys`
    : '';
  const operationsEvidence = operationsReport
    ? ` plus ${result.operationsEvidenceCheckCount} PASS application operations checks`
    : '';
  console.log(
    `ZERO2 product release gate passed: ${result.componentCount} complete components${evidence}${browserEvidence}${operationsEvidence}.`,
  );
}

if (process.argv[1]
    && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
