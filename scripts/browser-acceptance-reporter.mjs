import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIRECTORY = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(SCRIPT_DIRECTORY, '..');

const JOURNEYS = Object.freeze([
  ['PUBLIC_RUNTIME_AND_LOGIN', ['WEB_HEALTH_REACHABLE', 'API_LIVENESS_REACHABLE', 'LOCAL_ADMIN_LOGIN_SUCCEEDED', 'SIGN_OUT_RETURNED_TO_LOGIN']],
  ['ADMIN_DASHBOARD_SUBJECT_EXPORT', ['DASHBOARD_RENDERED', 'SUBJECT_MATRIX_RENDERED', 'CURRENT_RESULT_CSV_DOWNLOADED', 'SUBJECT_DETAIL_RENDERED', 'FIELD_PROVENANCE_RENDERED']],
  ['ADMIN_SAVED_VIEW_LIFECYCLE', ['PERSONAL_VIEW_CREATED', 'PERSONAL_VIEW_APPLIED', 'PERSONAL_VIEW_EXPORTED', 'PERSONAL_VIEW_DELETED']],
  ['ADMIN_CSV_IMPORT_DURABLE_JOB', ['SYNTHETIC_CSV_SELECTED', 'DURABLE_IMPORT_ACCEPTED', 'IMPORT_TERMINAL_SUCCESS_PRESENTED']],
  ['ADMIN_LOCAL_USER_LIFECYCLE', ['MANAGED_TEST_ACCOUNT_AVAILABLE', 'ACCOUNT_PROFILE_UPDATED', 'TEMPORARY_PASSWORD_RESET', 'ACCOUNT_DEACTIVATED_AFTER_TEST']],
  ['CLINICAL_ONE_FAIL_CLOSED_PRESENTATION', ['SAFE_DISABLED_STATE_PRESENTED', 'MANUAL_SYNC_ACTIONS_DISABLED', 'SYSTEM_HEALTH_DISTINGUISHES_SAFE_STANDBY']],
  ['NCC_MONITOR_ROLE_BOUNDARY', ['MONITOR_ALLOWED_NAVIGATION_VISIBLE', 'MONITOR_ADMIN_NAVIGATION_HIDDEN', 'MONITOR_SYNC_REMAINS_FAIL_CLOSED']],
  ['READ_ONLY_ROLE_BOUNDARY', ['READ_ONLY_SUBJECT_ACCESS_AVAILABLE', 'READ_ONLY_PRIVILEGED_NAVIGATION_HIDDEN', 'READ_ONLY_EXPORT_HIDDEN', 'READ_ONLY_NSC_WRITE_DISABLED']],
  ['RESPONSIVE_KEYBOARD_MODAL', ['MOBILE_NAVIGATION_OPERABLE', 'NO_TOP_LEVEL_HORIZONTAL_OVERFLOW', 'DIALOG_INITIAL_FOCUS_SET', 'ESCAPE_CLOSES_DIALOG', 'DIALOG_RETURNS_FOCUS_TO_TRIGGER']],
]);

function timestamp() {
  return new Date().toISOString().replaceAll('-', '').replaceAll(':', '').replace('.', '').replace('Z', 'Z');
}

export function createSanitizedBrowserReport(results, overallStatus, generatedAt = new Date()) {
  const byId = new Map(results.map((result) => [result.id, result]));
  const journeys = JOURNEYS.map(([id, checks]) => {
    const result = byId.get(id);
    return {
      id,
      outcome: result?.outcome === 'PASS' ? 'PASS' : 'FAIL',
      durationMs: Number.isFinite(result?.durationMs) ? Math.max(0, Math.round(result.durationMs)) : 0,
      checks,
      ...(result?.outcome === 'PASS' ? {} : { failure: { code: 'JOURNEY_FAILED' } }),
    };
  });
  const allPassed = overallStatus === 'passed'
    && journeys.every((journey) => journey.outcome === 'PASS');
  return {
    reportVersion: 1,
    generatedAt: generatedAt.toISOString(),
    acceptanceId: 'zero2-stage1-browser-acceptance-2026-08-10',
    scopeId: 'zero2-stage1-mvp-2026-08-09',
    purpose: 'STAGE1_REAL_BROWSER_ACCEPTANCE',
    persistence: 'ZERO2_LOCAL_DEVELOPMENT_DATABASE',
    browser: { engine: 'CHROMIUM', headless: true, workers: 1, retries: 0 },
    runtime: {
      webTarget: 'LOOPBACK',
      apiTarget: 'SAME_ORIGIN_LOOPBACK_PROXY',
      dataClassification: 'SYNTHETIC_AND_LOCAL_TEST_DATA_ONLY',
      clinicalOneCredentialsLoaded: false,
      clinicalOneTriggerOrConfigurationEndpointsCalled: false,
      persistedAuthenticationState: false,
    },
    safety: {
      sensitiveDataIncluded: false,
      subjectIdentifiersIncluded: false,
      accountIdentifiersIncluded: false,
      accessTokensIncluded: false,
      rawErrorsIncluded: false,
      screenshotsIncluded: false,
      videosIncluded: false,
      tracesIncluded: false,
    },
    journeys,
    overall: allPassed ? 'PASS' : 'FAILED',
    ...(allPassed ? {} : { failure: { code: 'BROWSER_ACCEPTANCE_FAILED' } }),
  };
}

export default class SanitizedBrowserAcceptanceReporter {
  constructor() {
    this.results = new Map();
  }

  onTestEnd(test, result) {
    if (!JOURNEYS.some(([id]) => id === test.title)) return;
    this.results.set(test.title, {
      id: test.title,
      outcome: result.status === 'passed' ? 'PASS' : 'FAIL',
      durationMs: result.duration,
    });
  }

  async onEnd(result) {
    if (this.results.size === 0) return;
    const report = createSanitizedBrowserReport([...this.results.values()], result.status);
    const configured = process.env.ZERO2_BROWSER_REPORT?.trim();
    const reportPath = configured
      ? path.resolve(configured)
      : path.join(PROJECT_ROOT, 'reports', 'browser-acceptance', `browser-acceptance-${timestamp()}.json`);
    await mkdir(path.dirname(reportPath), { recursive: true });
    await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
    console.log(`Sanitized Batch 8F browser report: ${reportPath}`);
  }
}
