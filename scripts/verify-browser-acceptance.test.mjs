import assert from 'node:assert/strict';
import test from 'node:test';
import { createSanitizedBrowserReport } from './browser-acceptance-reporter.mjs';
import { validateBrowserAcceptance } from './verify-browser-acceptance.mjs';
import { validateBrowserAcceptanceReport } from './verify-browser-acceptance-report.mjs';
import { normalizeBrowserBase } from './run-browser-acceptance.mjs';

test('normalizes only credential-free loopback HTTP browser targets', () => {
  assert.equal(normalizeBrowserBase('http://127.0.0.1:8080'), 'http://127.0.0.1:8080');
  assert.equal(normalizeBrowserBase('http://localhost:8080/'), 'http://localhost:8080');
  assert.throws(() => normalizeBrowserBase('https://127.0.0.1:8080'), /LOCAL_HTTP/);
  assert.throws(() => normalizeBrowserBase('http://example.test:8080'), /REMOTE_BROWSER_TARGET/);
  assert.throws(() => normalizeBrowserBase('http://user:secret@127.0.0.1:8080'), /CREDENTIALS_FORBIDDEN/);
  assert.throws(() => normalizeBrowserBase('http://127.0.0.1:8080/other'), /PATH_FORBIDDEN/);
});

test('accepts the complete Batch 8F browser contract and implementation', async () => {
  const result = await validateBrowserAcceptance();
  assert.equal(result.ok, true, result.errors.join('\n'));
  assert.equal(result.journeyCount, 9);
  assert.equal(result.guardCount, 5);
});

test('rejects remote targets, persisted authentication, retries, and Clinical One expansion', async () => {
  const current = await validateBrowserAcceptance();
  const documents = structuredClone(current.documents);
  documents.contract.browser.baseUrlPolicy = 'REMOTE_ALLOWED';
  documents.contract.browser.retries = 2;
  documents.contract.executionBoundary.remoteTargetsAllowed = true;
  documents.contract.executionBoundary.persistedAuthenticationState = true;
  documents.contract.executionBoundary.clinicalOneCredentialsLoaded = true;
  const result = await validateBrowserAcceptance({ documents, sources: current.sources });
  assert.equal(result.ok, false);
  assert.match(result.errors.join('\n'), /loopback-only/);
  assert.match(result.errors.join('\n'), /retry-free/);
  assert.match(result.errors.join('\n'), /Remote browser targets/);
  assert.match(result.errors.join('\n'), /Persisted browser authentication/);
  assert.match(result.errors.join('\n'), /Clinical One credentials/);
});

test('rejects missing journeys, guards, CI enforcement, dialog accessibility, and unscoped CSV selection', async () => {
  const current = await validateBrowserAcceptance();
  const sources = structuredClone(current.sources);
  sources.spec = sources.spec.replace("test('READ_ONLY_ROLE_BOUNDARY'", "test('REMOVED_ROLE_BOUNDARY'");
  sources.fixtures = sources.fixtures.replace('HTTP_5XX_FREE', 'REMOVED_HTTP_GUARD');
  sources.workflow = 'name: incomplete';
  sources.administration = 'incomplete';
  sources.spec = sources.spec
    .replace("const uploadForm = page.locator('form.upload-form');", '')
    .replace(
      "expect(uploadForm.locator('strong')).toHaveText('stage1-business-uat.csv')",
      "expect(page.getByText('stage1-business-uat.csv', { exact: true })).toBeVisible()",
    );
  const result = await validateBrowserAcceptance({ documents: current.documents, sources });
  assert.equal(result.ok, false);
  assert.match(result.errors.join('\n'), /READ_ONLY_ROLE_BOUNDARY/);
  assert.match(result.errors.join('\n'), /HTTP_5XX_FREE/);
  assert.match(result.errors.join('\n'), /CI must install Chromium/);
  assert.match(result.errors.join('\n'), /keyboard Escape/);
  assert.match(result.errors.join('\n'), /scope selection to the upload form/);
  assert.match(result.errors.join('\n'), /page-wide filename locator/);
});

test('accepts only a complete sanitized PASS browser report', async () => {
  const current = await validateBrowserAcceptance();
  const results = current.documents.contract.journeys.map((journey, index) => ({
    id: journey.id,
    outcome: 'PASS',
    durationMs: index + 1,
  }));
  const report = createSanitizedBrowserReport(results, 'passed', new Date('2026-08-10T00:00:00.000Z'));
  const validated = validateBrowserAcceptanceReport(report, current.documents.contract);
  assert.equal(validated.ok, true, validated.errors.join('\n'));
  assert.equal(validated.journeyCount, 9);
});

test('rejects failed, reordered, or sensitive browser evidence', async () => {
  const current = await validateBrowserAcceptance();
  const results = current.documents.contract.journeys.map((journey) => ({
    id: journey.id,
    outcome: 'PASS',
    durationMs: 1,
  }));
  const report = createSanitizedBrowserReport(results, 'passed', new Date('2026-08-10T00:00:00.000Z'));
  report.journeys.reverse();
  report.journeys[0].outcome = 'FAIL';
  report.journeys[0].email = 'forbidden@example.test';
  const validated = validateBrowserAcceptanceReport(report, current.documents.contract);
  assert.equal(validated.ok, false);
  assert.match(validated.errors.join('\n'), /journey order/);
  assert.match(validated.errors.join('\n'), /must pass/);
  assert.match(validated.errors.join('\n'), /forbidden key: email/);
  assert.match(validated.errors.join('\n'), /email address/);
});
