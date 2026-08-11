import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import {
  PROJECT_ROOT,
  releasePathIsForbidden,
  validateProductRelease,
  validateStage1BusinessUatEvidence,
} from './verify-product-release.mjs';
import { createSanitizedBrowserReport } from './browser-acceptance-reporter.mjs';

const JOURNEYS = [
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

async function json(relativePath) {
  return JSON.parse(await readFile(path.join(PROJECT_ROOT, relativePath), 'utf8'));
}

async function documents() {
  return {
    release: await json('contracts/product-release.v1.json'),
    scope: await json('contracts/product-scope.v1.json'),
    traceability: await json('contracts/requirements-traceability.v1.json'),
    stage1Uat: await json('contracts/stage1-business-uat.v1.json'),
    userAdministration: await json('contracts/user-administration.v1.json'),
    browserAcceptance: await json('contracts/browser-acceptance.v1.json'),
    applicationOperations: await json('contracts/application-operations.v1.json'),
    contractManifest: await json('contracts/contract-manifest.json'),
    package: await json('package.json'),
  };
}

function passingReport() {
  return {
    reportVersion: 1,
    generatedAt: '2026-08-09T09:59:03.825Z',
    uatId: 'zero2-stage1-business-uat-2026-08-09',
    scopeId: 'zero2-stage1-mvp-2026-08-09',
    purpose: 'STAGE1_END_TO_END_BUSINESS_ACCEPTANCE',
    persistence: 'ZERO2_LOCAL_DEVELOPMENT_DATABASE',
    sensitiveDataIncluded: false,
    subjectIdentifiersIncluded: false,
    accessTokensIncluded: false,
    runtime: {
      apiTarget: 'LOOPBACK',
      webTarget: 'LOOPBACK',
      clinicalOneCredentialsLoaded: false,
      clinicalOneTriggerOrConfigurationEndpointsCalled: false,
    },
    dataset: {
      classification: 'SYNTHETIC_TEST_DATA_ONLY',
      expectedSubjectCount: 2,
      identifiersIncluded: false,
    },
    journeys: JOURNEYS.map((id) => ({ id, outcome: 'PASS' })),
    cleanup: {
      savedFilterCreated: true,
      savedFilterDeleted: true,
      managedAccountDeactivated: true,
      accessTokensPersisted: false,
    },
    overall: 'PASS',
  };
}

function passingOperationsReport() {
  return {
    reportVersion: 1,
    generatedAt: '2026-08-10T00:00:00.000Z',
    acceptanceId: 'zero2-application-operations-acceptance-2026-08-10',
    scopeId: 'zero2-stage1-mvp-2026-08-09',
    purpose: 'APPLICATION_SECURITY_AND_OBSERVABILITY_ACCEPTANCE',
    persistence: 'IN_MEMORY_AGGREGATES_AND_LOCAL_SERVICE_LOGS',
    sensitiveDataIncluded: false,
    identifiersIncluded: false,
    credentialsIncluded: false,
    pathsQueriesOrBodiesIncluded: false,
    runtime: {
      apiTarget: 'LOOPBACK',
      clinicalOneCredentialsLoaded: false,
      clinicalOneEndpointsCalled: false,
    },
    checks: [
      'ADMIN_OPERATIONAL_STATUS_AVAILABLE',
      'NON_ADMIN_OPERATIONAL_STATUS_DENIED',
      'LOGIN_RATE_LIMIT_ENFORCED',
      'SAFE_METRICS_AND_ALERTS',
      'REQUEST_CORRELATION_PRESENT',
    ].map((id) => ({ id, outcome: 'PASS', durationMs: 1 })),
    overall: 'PASS',
  };
}

test('accepts the complete product release contract including Batch 8G', async () => {
  const result = await validateProductRelease();
  assert.equal(result.ok, true, result.errors.join('\n'));
  assert.equal(result.componentCount, 15);
});

test('accepts Stage 1, real-browser, and application operations release evidence', async () => {
  const current = await documents();
  const browserReport = createSanitizedBrowserReport(
    current.browserAcceptance.journeys.map((journey) => ({ id: journey.id, outcome: 'PASS', durationMs: 1 })),
    'passed',
    new Date('2026-08-10T00:00:00.000Z'),
  );
  const result = await validateProductRelease({
    documents: current,
    report: passingReport(),
    browserReport,
    operationsReport: passingOperationsReport(),
  });
  assert.equal(result.ok, true, result.errors.join('\n'));
  assert.equal(result.evidenceJourneyCount, 11);
  assert.equal(result.browserEvidenceJourneyCount, 9);
  assert.equal(result.operationsEvidenceCheckCount, 5);
});

test('accepts the exact sanitized eleven-journey Stage 1 evidence', async () => {
  const current = await documents();
  const result = validateStage1BusinessUatEvidence(passingReport(), current.release);
  assert.equal(result.ok, true, result.errors.join('\n'));
  assert.equal(result.journeyCount, 11);
});

test('rejects failed, sensitive, remote, or Clinical One-activating UAT evidence', async () => {
  const current = await documents();
  const report = passingReport();
  report.journeys[5].outcome = 'FAIL';
  report.overall = 'FAILED';
  report.failure = { code: 'TEST_FAILURE' };
  report.sensitiveDataIncluded = true;
  report.runtime.apiTarget = 'REMOTE';
  report.runtime.clinicalOneCredentialsLoaded = true;
  report.accessToken = 'secret';
  const result = validateStage1BusinessUatEvidence(report, current.release);
  assert.equal(result.ok, false);
  assert.match(result.errors.join('\n'), /Every Stage 1 business journey must pass/);
  assert.match(result.errors.join('\n'), /must explicitly exclude sensitive data/);
  assert.match(result.errors.join('\n'), /must remain local/);
  assert.match(result.errors.join('\n'), /forbidden key: accessToken/);
});

test('rejects SSO, false Clinical One acceptance, or incomplete product artifacts', async () => {
  const current = await documents();
  const changed = structuredClone(current);
  changed.release.deliveryState.sso = 'OIDC';
  changed.release.deliveryState.clinicalOneNormalIncremental = 'PASS';
  changed.release.artifact.includedComponents.pop();
  const result = await validateProductRelease({ documents: changed });
  assert.equal(result.ok, false);
  assert.match(result.errors.join('\n'), /SSO must remain excluded/);
  assert.match(result.errors.join('\n'), /incremental state must match/);
  assert.match(result.errors.join('\n'), /complete approved product/);
});

test('rejects missing release scripts or CI evidence wiring', async () => {
  const result = await validateProductRelease({
    sources: {
      packager: 'incomplete',
      powerShell: 'incomplete',
      workflow: 'incomplete',
    },
  });
  assert.equal(result.ok, false);
  assert.match(result.errors.join('\n'), /Product packaging must use git archive/);
  assert.match(result.errors.join('\n'), /Windows release runner is missing/);
  assert.match(result.errors.join('\n'), /Docker CI must validate/);
});

test('forbids credentials, local evidence, build products, and dependency trees', async () => {
  const current = await documents();
  for (const forbidden of [
    '.git/config',
    '.env',
    'clinical_one.json',
    'reports/stage1-business-uat/pass.json',
    'release/candidate.zip',
    'node_modules/example/index.js',
    'web/node_modules/example/index.js',
    'dist/src/main.js',
    'web/dist/index.html',
    'test-results/browser-acceptance/output.txt',
    'playwright-report/index.html',
    'blob-report/report.zip',
    'playwright/.auth/admin.json',
    'real-data/subject.csv',
    'private-data/subject.csv',
    'sensitive-data/subject.csv',
    'database-backups/zero2.dump',
    'zero2-backups/manifest.json',
    'data/local.db',
    'uploads/private.csv',
    'packages/example/node_modules/library/index.js',
    'config/private/.env',
  ]) {
    assert.equal(releasePathIsForbidden(forbidden, current.release), true, forbidden);
  }
  assert.equal(releasePathIsForbidden('.env.example', current.release), false);
  assert.equal(releasePathIsForbidden('samples/stage1-business-uat.csv', current.release), false);
});
