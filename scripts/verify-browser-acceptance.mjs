import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SCRIPT_DIRECTORY = path.dirname(fileURLToPath(import.meta.url));
export const PROJECT_ROOT = path.resolve(SCRIPT_DIRECTORY, '..');

const EXPECTED_JOURNEYS = Object.freeze([
  'PUBLIC_RUNTIME_AND_LOGIN',
  'ADMIN_DASHBOARD_SUBJECT_EXPORT',
  'ADMIN_SAVED_VIEW_LIFECYCLE',
  'ADMIN_CSV_IMPORT_DURABLE_JOB',
  'ADMIN_LOCAL_USER_LIFECYCLE',
  'CLINICAL_ONE_FAIL_CLOSED_PRESENTATION',
  'NCC_MONITOR_ROLE_BOUNDARY',
  'READ_ONLY_ROLE_BOUNDARY',
  'RESPONSIVE_KEYBOARD_MODAL',
]);

const EXPECTED_GUARDS = Object.freeze([
  'UNHANDLED_PAGE_ERROR_FREE',
  'CONSOLE_ERROR_FREE',
  'NETWORK_REQUEST_FAILURE_FREE',
  'HTTP_5XX_FREE',
  'WORKSPACE_ALERT_FREE',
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

async function load(root) {
  const read = (relativePath) => readFile(path.join(root, relativePath), 'utf8');
  const [contract, packageDocument, config, fixtures, spec, reporter, runner, reportVerifier, workflow, ignore, administration, windowsVerification] = await Promise.all([
    read('contracts/browser-acceptance.v1.json').then(JSON.parse),
    read('package.json').then(JSON.parse),
    read('playwright.config.ts'),
    read('e2e/browser/fixtures.ts'),
    read('e2e/browser/stage1-browser-acceptance.spec.ts'),
    read('scripts/browser-acceptance-reporter.mjs'),
    read('scripts/run-browser-acceptance.mjs'),
    read('scripts/verify-browser-acceptance-report.mjs'),
    read('.github/workflows/ci.yml'),
    read('.gitignore'),
    read('web/src/UserAdministration.tsx'),
    read('scripts/verify_batch8f_runtime.ps1'),
  ]);
  return { documents: { contract, package: packageDocument }, sources: { config, fixtures, spec, reporter, runner, reportVerifier, workflow, ignore, administration, windowsVerification } };
}

function validateContract(documents, errors) {
  const contract = documents.contract;
  add(errors, contract?.schemaVersion === 1, 'Browser acceptance schemaVersion must be 1.');
  add(errors, contract?.applicationVersion === documents.package?.version, 'Browser acceptance and package versions must match.');
  add(errors, contract?.purpose === 'STAGE1_REAL_BROWSER_ACCEPTANCE', 'Browser acceptance purpose has drifted.');
  add(errors, contract?.browser?.engine === 'CHROMIUM', 'Browser acceptance must use Chromium.');
  add(errors, contract?.browser?.headless === true && contract?.browser?.workers === 1 && contract?.browser?.retries === 0, 'Browser execution must be headless, single-worker, and retry-free.');
  add(errors, contract?.browser?.baseUrlPolicy === 'LOOPBACK_ONLY', 'Browser acceptance must remain loopback-only.');
  add(errors, contract?.executionBoundary?.dataClassification === 'SYNTHETIC_AND_LOCAL_TEST_DATA_ONLY', 'Browser acceptance data boundary has drifted.');
  add(errors, contract?.executionBoundary?.clinicalOneCredentialsLoaded === false, 'Browser acceptance must not load Clinical One credentials.');
  add(errors, contract?.executionBoundary?.clinicalOneTriggerOrConfigurationEndpointsCalled === false, 'Browser acceptance must not call Clinical One control endpoints.');
  add(errors, contract?.executionBoundary?.remoteTargetsAllowed === false, 'Remote browser targets must remain forbidden.');
  add(errors, contract?.executionBoundary?.persistedAuthenticationState === false, 'Persisted browser authentication must remain forbidden.');
  add(errors, contract?.executionBoundary?.sso === 'EXCLUDED', 'SSO must remain excluded.');
  add(errors, arraysEqual(contract?.runtimeGuards, EXPECTED_GUARDS), 'Browser runtime guards have drifted.');
  add(errors, arraysEqual((contract?.journeys ?? []).map((journey) => journey.id), EXPECTED_JOURNEYS), 'Browser journey order has drifted.');
  add(errors, Object.values(contract?.reportSafety ?? {}).every((value) => value === false), 'Every browser report inclusion flag must remain false.');
}

function validateWiring(documents, sources, errors) {
  const scripts = documents.package?.scripts ?? {};
  add(errors, scripts['browser:install'] === 'playwright install chromium', 'browser:install must install Chromium only.');
  add(errors, scripts['browser:uat'] === 'node --env-file-if-exists=.env scripts/run-browser-acceptance.mjs', 'browser:uat wiring is invalid.');
  add(errors, scripts['browser:uat:check'] === 'node scripts/verify-browser-acceptance-report.mjs --latest-report', 'browser:uat:check wiring is invalid.');
  add(errors, scripts['browser:check'] === 'node scripts/verify-browser-acceptance.mjs', 'browser:check wiring is invalid.');
  add(errors, scripts['verify:batch8f'] === 'npm run verify:batch8e && npm run browser:check', 'verify:batch8f must retain Batch 8E and add the browser gate.');
  add(errors, scripts['test:foundation']?.includes('verify-browser-acceptance.test.mjs'), 'Batch 8F foundation tests are missing.');
  add(errors, documents.package?.devDependencies?.['@playwright/test'] === '1.62.1', 'Playwright must remain exactly pinned.');

  for (const anchor of ['workers: 1', 'retries: 0', "browserName: 'chromium'", "screenshot: 'off'", "video: 'off'", "trace: 'off'"]) {
    add(errors, sources.config.includes(anchor), `Playwright config is missing ${anchor}.`);
  }
  add(errors, !/storageState/i.test(sources.config + sources.fixtures + sources.spec), 'Browser acceptance must not persist authentication state.');
  for (const journey of EXPECTED_JOURNEYS) {
    add(errors, sources.spec.includes(`test('${journey}'`), `Browser spec is missing ${journey}.`);
    add(errors, sources.reporter.includes(`'${journey}'`), `Sanitized reporter is missing ${journey}.`);
  }
  for (const guard of EXPECTED_GUARDS.slice(0, 4)) {
    add(errors, sources.fixtures.includes(guard), `Automatic browser guard is missing ${guard}.`);
  }
  add(errors, sources.fixtures.includes('WORKSPACE_ALERT_FREE'), 'Workspace-alert guard is missing.');
  add(errors, sources.runner.includes('REMOTE_BROWSER_TARGET_FORBIDDEN'), 'Browser runner must reject remote targets.');
  add(errors, sources.runner.includes('/^(CLINICAL_ONE_|C1_)/i'), 'Browser runner must remove Clinical One variables.');
  add(errors, !sources.runner.includes('--allow-remote'), 'Browser runner must not expose a remote override.');
  add(errors, sources.reporter.includes('rawErrorsIncluded: false'), 'Sanitized reporter must exclude raw errors.');
  add(errors, sources.reportVerifier.includes('Browser report contains an email address.'), 'Browser report verifier must reject email addresses.');
  add(errors, sources.administration.includes("event.key === 'Escape'"), 'Account dialog must support keyboard Escape.');
  add(errors, sources.administration.includes('previousFocus.current?.focus()'), 'Account dialog must restore trigger focus.');
  add(errors, sources.spec.includes("const uploadForm = page.locator('form.upload-form')"), 'CSV browser acceptance must scope selection to the upload form.');
  add(errors, sources.spec.includes("expect(uploadForm.locator('strong')).toHaveText('stage1-business-uat.csv')"), 'CSV browser acceptance must verify the selected upload without matching import history.');
  add(errors, !sources.spec.includes("page.getByText('stage1-business-uat.csv'"), 'CSV browser acceptance must not use a page-wide filename locator.');

  add(errors, sources.workflow.includes('npx playwright install --with-deps chromium'), 'CI must install Chromium with its system dependencies.');
  add(errors, sources.workflow.includes('npm run browser:uat'), 'CI must execute the browser acceptance.');
  add(errors, sources.workflow.includes('npm run browser:uat:check'), 'CI must verify sanitized browser evidence.');
  for (const anchor of ['verify:batch8f', 'stage1:uat', 'browser:install', 'browser:uat', 'browser:uat:check', 'dev:verify']) {
    add(errors, sources.windowsVerification.includes(anchor), `Windows Batch 8F verification is missing ${anchor}.`);
  }
  for (const output of ['test-results/', 'playwright-report/', 'blob-report/', 'playwright/.auth/']) {
    add(errors, sources.ignore.includes(output), `.gitignore must exclude ${output}.`);
  }
}

export async function validateBrowserAcceptance(options = {}) {
  const root = options.root ?? PROJECT_ROOT;
  const loaded = options.documents && options.sources
    ? { documents: options.documents, sources: options.sources }
    : await load(root);
  const errors = [];
  validateContract(loaded.documents, errors);
  validateWiring(loaded.documents, loaded.sources, errors);
  return {
    ok: errors.length === 0,
    errors,
    journeyCount: loaded.documents.contract?.journeys?.length ?? 0,
    guardCount: loaded.documents.contract?.runtimeGuards?.length ?? 0,
    documents: loaded.documents,
    sources: loaded.sources,
  };
}

async function main() {
  const result = await validateBrowserAcceptance();
  if (!result.ok) {
    console.error(result.errors.map((error) => `- ${error}`).join('\n'));
    process.exitCode = 1;
    return;
  }
  console.log(`ZERO2 Batch 8F browser contract passed: ${result.journeyCount} journeys and ${result.guardCount} automatic runtime guards.`);
}

if (process.argv[1]
    && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
