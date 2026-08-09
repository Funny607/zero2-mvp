import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import {
  PROJECT_ROOT,
  validateStage1BusinessUat,
} from './verify-stage1-business-uat.mjs';
import {
  assignmentHistoryContainsNscValue,
  assertSafeTargets,
  assertSanitizedReport,
  csvRows,
  dashboardCountsReconcile,
  normalizeApiBase,
  parseCsvDocument,
  subjectDetailExposesStage1Field,
} from './stage1-business-uat.mjs';

async function json(relativePath) {
  return JSON.parse(await readFile(path.join(PROJECT_ROOT, relativePath), 'utf8'));
}

async function documents() {
  return {
    manifest: await json('contracts/stage1-business-uat.v1.json'),
    scope: await json('contracts/product-scope.v1.json'),
    authorization: await json('contracts/authorization.v1.json'),
    openApi: await json('contracts/openapi.v1.json'),
    package: await json('package.json'),
  };
}

function clone(value) {
  return structuredClone(value);
}

test('accepts the complete Stage 1 business UAT contract and implementation', async () => {
  const report = await validateStage1BusinessUat();
  assert.equal(report.ok, true, report.errors.join('\n'));
  assert.equal(report.journeyCount, 11);
  assert.ok(report.tracedApiOperationCount >= 20);
});

test('rejects real Clinical One, remote-by-default, or sensitive-report expansion', async () => {
  const current = await documents();
  const changed = clone(current);
  changed.manifest.executionBoundary.clinicalOneCredentialsRequired = true;
  changed.manifest.executionBoundary.remoteTargetsAllowedByDefault = true;
  changed.manifest.executionBoundary.reportContainsSubjectIdentifiers = true;
  changed.manifest.journeys[0].operations.push('POST /api/v1/sync/clinical-one/runs');
  const report = await validateStage1BusinessUat({ documents: changed });
  assert.equal(report.ok, false);
  assert.match(report.errors.join('\n'), /must not require credentials or call Clinical One/);
  assert.match(report.errors.join('\n'), /Remote UAT targets must remain opt-in/);
  assert.match(report.errors.join('\n'), /reportContainsSubjectIdentifiers must remain false/);
  assert.match(report.errors.join('\n'), /cannot call a Clinical One execution/);
});

test('rejects a missing journey or operation absent from frozen OpenAPI', async () => {
  const current = await documents();
  const changed = clone(current);
  changed.manifest.journeys.pop();
  changed.manifest.journeys[0].operations.push('GET /api/v1/stage3/follow-up');
  const report = await validateStage1BusinessUat({ documents: changed });
  assert.equal(report.ok, false);
  assert.match(report.errors.join('\n'), /approved current registry and order/);
  assert.match(report.errors.join('\n'), /absent from frozen OpenAPI/);
});

test('rejects persona permissions that drift from frozen authorization', async () => {
  const current = await documents();
  const changed = clone(current);
  changed.manifest.personas.find((item) => item.role === 'READ_ONLY')
    .requiredPermissions.push('subject:write');
  changed.manifest.personas.find((item) => item.role === 'NCC_MONITOR')
    .forbiddenPermissions.push('export:read');
  const report = await validateStage1BusinessUat({ documents: changed });
  assert.equal(report.ok, false);
  assert.match(report.errors.join('\n'), /READ_ONLY required permission is absent/);
  assert.match(report.errors.join('\n'), /NCC_MONITOR forbidden permission is granted/);
});

test('rejects CI or accepted-UI integration drift', async () => {
  const report = await validateStage1BusinessUat({
    sources: {
      workflow: 'name: incomplete-ci',
      dashboard: "const user = { role: 'VIEWER' };",
      webTypes: "export type Role = 'VIEWER';",
    },
  });
  assert.equal(report.ok, false);
  assert.match(report.errors.join('\n'), /Docker CI must execute/);
  assert.match(report.errors.join('\n'), /personal saved-filter journeys/);
  assert.match(report.errors.join('\n'), /permission-gated local user administration/);
  assert.match(report.errors.join('\n'), /READ_ONLY synchronisation boundary/);
  assert.match(report.errors.join('\n'), /Web role types must use READ_ONLY/);
});

test('normalizes only the supported API base and blocks remote targets by default', () => {
  assert.equal(normalizeApiBase('http://localhost:3000'), 'http://localhost:3000/api/v1');
  assert.equal(normalizeApiBase('http://127.0.0.1:3000/api'), 'http://127.0.0.1:3000/api/v1');
  assert.throws(() => normalizeApiBase('http://localhost:3000/custom'), /API_BASE_PATH/);
  assert.throws(
    () => assertSafeTargets('https://example.test/api/v1', 'https://example.test'),
    /REMOTE_API_TARGET_REQUIRES_OPT_IN/,
  );
});

test('reconciles all five Stage 1 dashboard states exactly', () => {
  assert.equal(dashboardCountsReconcile({
    totalSubjects: 10,
    complete: 2,
    pending: 2,
    missing: 2,
    overdue: 3,
    notApplicable: 1,
  }), true);
  assert.equal(dashboardCountsReconcile({
    totalSubjects: 10,
    complete: 2,
    pending: 2,
    missing: 2,
    overdue: 2,
    notApplicable: 1,
  }), false);
});

test('accepts an explicitly unassigned NSC in subject detail without inventing a field row', () => {
  const unassigned = {
    subject: {
      nsc: null,
      nscAssignment: null,
      centralReviewDueDate: '2026-08-15T00:00:00.000Z',
    },
    fields: [],
  };
  assert.equal(subjectDetailExposesStage1Field(unassigned, 'nsc'), true);
  assert.equal(
    subjectDetailExposesStage1Field(unassigned, 'central_review_due_date'),
    true,
  );
  assert.equal(
    subjectDetailExposesStage1Field({ subject: {}, fields: [] }, 'nsc'),
    false,
  );
});

test('accepts effective-field representations used after NSC assignment', () => {
  assert.equal(subjectDetailExposesStage1Field({
    subject: {},
    fields: [{ key: 'nsc', value: 'B8B' }],
  }, 'nsc'), true);
  assert.equal(subjectDetailExposesStage1Field({
    subject: {},
    monitoringValues: [{ fieldKey: 'central_review_due_date', value: null }],
  }, 'central_review_due_date'), true);
});

test('validates the redacted assignment-history contract instead of a generic audit action', () => {
  const history = {
    data: [{
      fieldKey: 'nsc',
      previousValue: null,
      value: 'B8B',
      reason: 'Batch 8B synthetic Stage 1 business acceptance',
      actor: { name: 'NCC Monitor' },
      createdAt: '2026-08-09T09:52:52.000Z',
    }],
  };
  assert.equal(assignmentHistoryContainsNscValue(history, 'B8B'), true);
  assert.equal(assignmentHistoryContainsNscValue(history, 'OTHER'), false);
  assert.equal(assignmentHistoryContainsNscValue({
    data: [{ action: 'MANUAL_FIELD_UPDATE' }],
  }, 'B8B'), false);
});

test('parses RFC-style CSV rows without an installed runtime dependency', () => {
  const document = '\uFEFFzeroId,note\r\nZ08-B8B-001,"comma, quote ""and"" newline\nkept"\r\n';
  assert.deepEqual(parseCsvDocument(document), [
    ['zeroId', 'note'],
    ['Z08-B8B-001', 'comma, quote "and" newline\nkept'],
  ]);
  assert.deepEqual(csvRows(document), [{
    zeroId: 'Z08-B8B-001',
    note: 'comma, quote "and" newline\nkept',
  }]);
  assert.throws(() => parseCsvDocument('a\n"unterminated'), /CSV_UNTERMINATED_QUOTE/);
});

test('sanitized reports reject tokens, identifiers, UUIDs, and forbidden keys', () => {
  assert.equal(assertSanitizedReport({ overall: 'PASS', subjectIdentifiersIncluded: false }), true);
  assert.throws(
    () => assertSanitizedReport({ accessToken: 'secret' }),
    /REPORT_SENSITIVE_KEY/,
  );
  assert.throws(
    () => assertSanitizedReport({ error: 'Bearer abc.def.ghi' }),
    /REPORT_BEARER_TOKEN/,
  );
  assert.throws(
    () => assertSanitizedReport({ reference: '1d4a2ce4-2a76-4de0-a934-8b29c57b5698' }),
    /REPORT_UUID/,
  );
});
