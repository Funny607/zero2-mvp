import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { basename, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const manifestPath = resolve(projectRoot, 'contracts/stage1-business-uat.v1.json');
const terminalImportStatuses = new Set(['SUCCESS', 'PARTIAL_SUCCESS', 'FAILED', 'CANCELLED']);
const successfulImportStatuses = new Set(['SUCCESS', 'PARTIAL_SUCCESS']);
const expectedSubjectNumbers = ['Z08-B8B-001', 'Z08-B8B-002'];
const managedAccountCredentials = Object.freeze({
  email: 'batch8e.uat@zero2.local',
  temporaryPassword: 'Batch8eTemp1!',
  finalPassword: 'Batch8eFinal2!',
});
const deniedReportKeys = new Set([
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

export class Stage1UatFailure extends Error {
  constructor(code, status = null) {
    super(code);
    this.name = 'Stage1UatFailure';
    this.code = code;
    this.status = status;
  }
}

export function invariant(condition, code, status = null) {
  if (!condition) throw new Stage1UatFailure(code, status);
}

function trimTrailingSlash(value) {
  return value.replace(/\/+$/, '');
}

export function normalizeApiBase(value) {
  const url = new URL(value);
  invariant(['http:', 'https:'].includes(url.protocol), 'API_BASE_PROTOCOL');
  invariant(!url.username && !url.password, 'API_BASE_CREDENTIALS_FORBIDDEN');
  const path = trimTrailingSlash(url.pathname);
  if (!path) url.pathname = '/api/v1';
  else if (path === '/api') url.pathname = '/api/v1';
  else {
    invariant(path === '/api/v1', 'API_BASE_PATH');
    url.pathname = path;
  }
  url.search = '';
  url.hash = '';
  return trimTrailingSlash(url.toString());
}

export function normalizeWebBase(value) {
  const url = new URL(value);
  invariant(['http:', 'https:'].includes(url.protocol), 'WEB_BASE_PROTOCOL');
  invariant(!url.username && !url.password, 'WEB_BASE_CREDENTIALS_FORBIDDEN');
  url.search = '';
  url.hash = '';
  return trimTrailingSlash(url.toString());
}

export function isLoopbackTarget(value) {
  const hostname = new URL(value).hostname.toLowerCase();
  return ['localhost', '127.0.0.1', '::1', '[::1]'].includes(hostname);
}

export function assertSafeTargets(apiBase, webBase, allowRemote = false) {
  if (allowRemote) return;
  invariant(isLoopbackTarget(apiBase), 'REMOTE_API_TARGET_REQUIRES_OPT_IN');
  invariant(isLoopbackTarget(webBase), 'REMOTE_WEB_TARGET_REQUIRES_OPT_IN');
}

export function dashboardCountsReconcile(summary) {
  const values = [
    summary?.complete,
    summary?.pending,
    summary?.missing,
    summary?.overdue,
    summary?.notApplicable,
  ];
  return Number.isInteger(summary?.totalSubjects)
    && values.every((value) => Number.isInteger(value) && value >= 0)
    && values.reduce((total, value) => total + value, 0) === summary.totalSubjects;
}

export function sanitizedFailure(error) {
  if (error instanceof Stage1UatFailure) {
    return {
      code: error.code,
      ...(Number.isInteger(error.status) ? { httpStatus: error.status } : {}),
    };
  }
  return { code: 'UNEXPECTED_FAILURE' };
}

function walkReport(value, visit) {
  if (Array.isArray(value)) {
    value.forEach((item) => walkReport(item, visit));
    return;
  }
  if (!value || typeof value !== 'object') return;
  for (const [key, child] of Object.entries(value)) {
    visit(key, child);
    walkReport(child, visit);
  }
}

export function assertSanitizedReport(report, forbiddenValues = []) {
  walkReport(report, (key) => {
    invariant(!deniedReportKeys.has(key), 'REPORT_SENSITIVE_KEY');
  });
  const serialized = JSON.stringify(report);
  invariant(!/Bearer\s+[A-Za-z0-9._~-]+/i.test(serialized), 'REPORT_BEARER_TOKEN');
  invariant(!/[A-Fa-f0-9]{8}-[A-Fa-f0-9]{4}-[1-5][A-Fa-f0-9]{3}-[89ABab][A-Fa-f0-9]{3}-[A-Fa-f0-9]{12}/.test(serialized), 'REPORT_UUID');
  for (const value of forbiddenValues.filter(Boolean)) {
    invariant(!serialized.includes(String(value)), 'REPORT_FORBIDDEN_VALUE');
  }
  return true;
}

function sleep(milliseconds) {
  return new Promise((resolvePromise) => setTimeout(resolvePromise, milliseconds));
}

class ApiClient {
  constructor(baseUrl, fetchImplementation, timeoutMs) {
    this.baseUrl = baseUrl;
    this.fetch = fetchImplementation;
    this.timeoutMs = timeoutMs;
  }

  async request(path, options = {}) {
    const method = options.method ?? 'GET';
    const expected = options.expected ?? [200];
    const headers = new Headers(options.headers);
    if (options.token) headers.set('Authorization', `Bearer ${options.token}`);
    if (options.json !== undefined) headers.set('Content-Type', 'application/json');
    headers.set('Accept', options.accept ?? 'application/json');
    let response;
    try {
      response = await this.fetch(`${this.baseUrl}${path}`, {
        method,
        headers,
        body: options.json !== undefined ? JSON.stringify(options.json) : options.body,
        cache: 'no-store',
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch {
      throw new Stage1UatFailure('HTTP_REQUEST_FAILED');
    }
    const contentType = response.headers.get('content-type') ?? '';
    const text = await response.text();
    let value = text;
    if (contentType.includes('json') && text) {
      try {
        value = JSON.parse(text);
      } catch {
        throw new Stage1UatFailure('HTTP_INVALID_JSON', response.status);
      }
    }
    if (!expected.includes(response.status)) {
      throw new Stage1UatFailure(`HTTP_${method}_${response.status}`, response.status);
    }
    return { response, value, text };
  }
}

function query(values) {
  const parameters = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (value !== undefined && value !== null && value !== '') {
      parameters.set(key, String(value));
    }
  }
  const serialized = parameters.toString();
  return serialized ? `?${serialized}` : '';
}

function listData(value) {
  if (Array.isArray(value)) return value;
  if (Array.isArray(value?.data)) return value.data;
  return [];
}

const subjectStage1FieldAliases = Object.freeze({
  registration_date: ['registrationDate'],
  nsc: ['nsc', 'nscAssignment'],
  central_review_due_date: ['centralReviewDueDate', 'stage1DueDate'],
});

/**
 * Subject detail deliberately keeps unassigned core values on `subject` as
 * explicit null properties. A row appears in `fields` only after a manual or
 * source value exists (derived values may also appear there). The UAT must
 * therefore verify that the approved field is exposed by either supported
 * representation instead of requiring a persisted manual row before the NSC
 * assignment journey has run.
 */
export function subjectDetailExposesStage1Field(detail, fieldKey) {
  const collections = [detail?.fields, detail?.monitoringValues]
    .filter(Array.isArray);
  if (collections.some((fields) => fields.some(
    (field) => (field?.key ?? field?.fieldKey) === fieldKey,
  ))) {
    return true;
  }

  const subject = detail?.subject;
  if (!subject || typeof subject !== 'object' || Array.isArray(subject)) return false;
  const aliases = subjectStage1FieldAliases[fieldKey] ?? [];
  return aliases.some((alias) => Object.prototype.hasOwnProperty.call(subject, alias));
}

/**
 * The dedicated assignment-history endpoint intentionally omits the generic
 * audit `action` and raw snapshots. Prove the NSC change through its safe,
 * purpose-built field/value contract instead.
 */
export function assignmentHistoryContainsNscValue(history, expectedValue) {
  return listData(history).some(
    (entry) => entry?.fieldKey === 'nsc' && entry?.value === expectedValue,
  );
}

export function parseCsvDocument(input) {
  const source = String(input ?? '').replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;

  const finishField = () => {
    row.push(field);
    field = '';
  };
  const finishRow = () => {
    finishField();
    if (row.some((value) => value !== '')) rows.push(row);
    row = [];
  };

  for (let index = 0; index < source.length; index += 1) {
    const character = source[index];
    if (quoted) {
      if (character === '"' && source[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (character === '"') {
        quoted = false;
      } else {
        field += character;
      }
      continue;
    }
    if (character === '"' && field === '') {
      quoted = true;
    } else if (character === ',') {
      finishField();
    } else if (character === '\r' || character === '\n') {
      if (character === '\r' && source[index + 1] === '\n') index += 1;
      finishRow();
    } else {
      field += character;
    }
  }
  invariant(!quoted, 'CSV_UNTERMINATED_QUOTE');
  if (field !== '' || row.length > 0) finishRow();
  return rows;
}

export function csvRows(text) {
  const records = parseCsvDocument(text);
  invariant(records.length >= 1, 'CSV_HEADER_MISSING');
  const [header, ...data] = records;
  return data.map((values) => Object.fromEntries(
    header.map((name, index) => [name, values[index] ?? '']),
  ));
}

function csvIdentifier(row) {
  return String(row?.zeroId ?? row?.subjectNumber ?? '').trim();
}

function dateOnlyPlusDays(value, days) {
  const source = new Date(`${String(value).slice(0, 10)}T00:00:00.000Z`);
  invariant(!Number.isNaN(source.getTime()), 'SUBJECT_REGISTRATION_DATE');
  source.setUTCDate(source.getUTCDate() + days);
  return source.toISOString().slice(0, 10);
}

function reportTimestamp(date = new Date()) {
  return date.toISOString().replace(/[-:.]/g, '').replace('Z', 'Z');
}

export async function loadStage1UatManifest(path = manifestPath) {
  return JSON.parse(await readFile(path, 'utf8'));
}

export function defaultStage1UatOptions(environment = process.env) {
  return {
    apiBase: normalizeApiBase(environment.ZERO2_UAT_API_BASE_URL ?? 'http://127.0.0.1:3000'),
    webBase: normalizeWebBase(environment.ZERO2_UAT_WEB_BASE_URL ?? 'http://127.0.0.1:8080'),
    fixturePath: resolve(projectRoot, environment.ZERO2_UAT_FIXTURE_PATH ?? 'samples/stage1-business-uat.csv'),
    reportDirectory: resolve(projectRoot, environment.ZERO2_UAT_REPORT_DIRECTORY ?? 'reports/stage1-business-uat'),
    timeoutMs: Number(environment.ZERO2_UAT_REQUEST_TIMEOUT_MS ?? 30_000),
    pollTimeoutMs: Number(environment.ZERO2_UAT_POLL_TIMEOUT_MS ?? 180_000),
    allowRemote: environment.ZERO2_UAT_ALLOW_REMOTE === 'YES',
    writeReport: environment.ZERO2_UAT_WRITE_REPORT !== 'NO',
    accounts: {
      ADMIN: {
        email: environment.ZERO2_UAT_ADMIN_EMAIL ?? 'admin@zero2.local',
        password: environment.ZERO2_UAT_ADMIN_PASSWORD ?? 'Password123!',
      },
      NCC_MONITOR: {
        email: environment.ZERO2_UAT_MONITOR_EMAIL ?? 'monitor@zero2.local',
        password: environment.ZERO2_UAT_MONITOR_PASSWORD ?? 'Password123!',
      },
      READ_ONLY: {
        email: environment.ZERO2_UAT_READER_EMAIL ?? 'viewer@zero2.local',
        password: environment.ZERO2_UAT_READER_PASSWORD ?? 'Password123!',
      },
    },
  };
}

function mergeOptions(options = {}) {
  const defaults = defaultStage1UatOptions({});
  return {
    ...defaults,
    ...options,
    accounts: {
      ...defaults.accounts,
      ...(options.accounts ?? {}),
    },
  };
}

export async function runStage1BusinessUat(options = {}) {
  const resolvedOptions = mergeOptions(options);
  resolvedOptions.apiBase = normalizeApiBase(resolvedOptions.apiBase);
  resolvedOptions.webBase = normalizeWebBase(resolvedOptions.webBase);
  assertSafeTargets(
    resolvedOptions.apiBase,
    resolvedOptions.webBase,
    resolvedOptions.allowRemote,
  );
  invariant(
    Number.isInteger(resolvedOptions.timeoutMs)
      && resolvedOptions.timeoutMs >= 1_000
      && resolvedOptions.timeoutMs <= 120_000,
    'REQUEST_TIMEOUT_RANGE',
  );
  invariant(
    Number.isInteger(resolvedOptions.pollTimeoutMs)
      && resolvedOptions.pollTimeoutMs >= 10_000
      && resolvedOptions.pollTimeoutMs <= 600_000,
    'POLL_TIMEOUT_RANGE',
  );

  const manifest = await loadStage1UatManifest(resolvedOptions.manifestPath);
  const fetchImplementation = resolvedOptions.fetchImplementation ?? globalThis.fetch;
  invariant(typeof fetchImplementation === 'function', 'FETCH_UNAVAILABLE');
  const api = new ApiClient(
    resolvedOptions.apiBase,
    fetchImplementation,
    resolvedOptions.timeoutMs,
  );
  const fixtureBytes = await readFile(resolvedOptions.fixturePath);
  const journeyIds = new Set(manifest.journeys.map((journey) => journey.id));
  const tokens = {};
  const internal = {
    dashboardBefore: null,
    dashboardAfter: null,
    importBatch: null,
    importJob: null,
    subjects: [],
    savedFilter: null,
    managedAccount: null,
  };
  const forbiddenReportValues = [
    ...expectedSubjectNumbers,
    ...Object.values(resolvedOptions.accounts).flatMap((account) => [account.email, account.password]),
    ...Object.values(managedAccountCredentials),
  ];
  const report = {
    reportVersion: 1,
    generatedAt: new Date().toISOString(),
    uatId: manifest.uatId,
    scopeId: manifest.scopeId,
    purpose: 'STAGE1_END_TO_END_BUSINESS_ACCEPTANCE',
    persistence: manifest.executionBoundary.persistence,
    sensitiveDataIncluded: false,
    subjectIdentifiersIncluded: false,
    accessTokensIncluded: false,
    runtime: {
      apiTarget: isLoopbackTarget(resolvedOptions.apiBase) ? 'LOOPBACK' : 'EXPLICIT_REMOTE',
      webTarget: isLoopbackTarget(resolvedOptions.webBase) ? 'LOOPBACK' : 'EXPLICIT_REMOTE',
      clinicalOneCredentialsLoaded: false,
      clinicalOneTriggerOrConfigurationEndpointsCalled: false,
    },
    dataset: {
      classification: 'SYNTHETIC_TEST_DATA_ONLY',
      expectedSubjectCount: expectedSubjectNumbers.length,
      identifiersIncluded: false,
    },
    journeys: [],
    cleanup: {
      savedFilterCreated: false,
      savedFilterDeleted: false,
      managedAccountDeactivated: false,
      accessTokensPersisted: false,
    },
    overall: 'RUNNING',
  };

  const logger = resolvedOptions.logger ?? console;
  let activeJourney = null;
  let primaryFailure = null;

  const runJourney = async (id, work) => {
    invariant(journeyIds.has(id), 'UNKNOWN_UAT_JOURNEY');
    activeJourney = id;
    logger.log(`[Batch8B] ${id}`);
    const startedAt = performance.now();
    try {
      const result = (await work()) ?? {};
      report.journeys.push({
        id,
        outcome: 'PASS',
        durationMs: Math.max(0, Math.round(performance.now() - startedAt)),
        checks: result.checks ?? [],
        ...(result.metrics ? { metrics: result.metrics } : {}),
      });
      activeJourney = null;
      return result;
    } catch (error) {
      report.journeys.push({
        id,
        outcome: 'FAIL',
        durationMs: Math.max(0, Math.round(performance.now() - startedAt)),
        error: sanitizedFailure(error),
      });
      throw error;
    }
  };

  try {
    await runJourney('RUNTIME_AND_WEB_SHELL', async () => {
      const [live, ready, system] = await Promise.all([
        api.request('/health/live'),
        api.request('/health/ready'),
        api.request('/health/system'),
      ]);
      invariant(live.value?.status === 'ok', 'HEALTH_LIVE');
      invariant(ready.value?.status === 'ready', 'HEALTH_READY');
      invariant(ready.value?.database === 'reachable', 'HEALTH_DATABASE');
      invariant(ready.value?.storage === 'writable', 'HEALTH_STORAGE');
      invariant(system.value?.status === 'operational', 'HEALTH_SYSTEM');
      invariant(system.value?.worker === 'reachable', 'HEALTH_WORKER');
      invariant(Number(system.value?.activeWorkers) >= 1, 'HEALTH_ACTIVE_WORKER');

      let webResponse;
      try {
        webResponse = await fetchImplementation(resolvedOptions.webBase, {
          cache: 'no-store',
          signal: AbortSignal.timeout(resolvedOptions.timeoutMs),
        });
      } catch {
        throw new Stage1UatFailure('WEB_SHELL_REQUEST_FAILED');
      }
      const webDocument = await webResponse.text();
      invariant(webResponse.status === 200, 'WEB_SHELL_STATUS', webResponse.status);
      invariant(/ZERO2 (?:Clinical )?Monitoring Dashboard/i.test(webDocument), 'WEB_SHELL_CONTENT');
      return {
        checks: [
          'API_LIVE',
          'DATABASE_REACHABLE',
          'STORAGE_WRITABLE',
          'WORKER_REACHABLE',
          'WEB_SHELL_SERVED',
        ],
      };
    });

    await runJourney('AUTHENTICATION_AND_RBAC', async () => {
      for (const persona of manifest.personas) {
        const account = resolvedOptions.accounts[persona.role];
        invariant(account?.email && account?.password, 'PERSONA_CREDENTIALS');
        const login = await api.request('/auth/login', {
          method: 'POST',
          json: account,
          expected: [200, 201],
        });
        invariant(typeof login.value?.accessToken === 'string', 'LOGIN_ACCESS_TOKEN');
        tokens[persona.role] = login.value.accessToken;
        const me = await api.request('/auth/me', { token: tokens[persona.role] });
        invariant(me.value?.user?.role === persona.role, `ROLE_${persona.role}`);
        const permissions = new Set(me.value?.user?.permissions ?? []);
        for (const permission of persona.requiredPermissions ?? []) {
          invariant(permissions.has(permission), `ROLE_REQUIRED_${persona.role}`);
        }
        for (const permission of persona.forbiddenPermissions ?? []) {
          invariant(!permissions.has(permission), `ROLE_FORBIDDEN_${persona.role}`);
        }
      }
      return {
        checks: [
          'ADMIN_EFFECTIVE_PERMISSIONS',
          'NCC_MONITOR_EFFECTIVE_PERMISSIONS',
          'READ_ONLY_EFFECTIVE_PERMISSIONS',
          'TOKENS_KEPT_IN_MEMORY_ONLY',
        ],
      };
    });

    await runJourney('LOCAL_USER_ADMINISTRATION', async () => {
      const listed = (await api.request(`/users${query({
        query: managedAccountCredentials.email,
        page: 1,
        pageSize: 100,
      })}`, { token: tokens.ADMIN })).value;
      let managed = listData(listed).find(
        (user) => String(user?.email).toLowerCase() === managedAccountCredentials.email,
      );
      if (!managed) {
        managed = (await api.request('/users', {
          method: 'POST',
          token: tokens.ADMIN,
          expected: [200, 201],
          json: {
            email: managedAccountCredentials.email,
            name: 'Batch 8E Synthetic User',
            role: 'READ_ONLY',
            initialPassword: managedAccountCredentials.temporaryPassword,
          },
        })).value;
      } else if (!managed.isActive) {
        managed = (await api.request(`/users/${managed.id}/activate`, {
          method: 'POST',
          token: tokens.ADMIN,
          expected: [200, 201],
        })).value;
      }
      invariant(typeof managed?.id === 'string', 'USER_ADMIN_ACCOUNT_REFERENCE');
      internal.managedAccount = { id: managed.id, active: true };

      managed = (await api.request(`/users/${managed.id}`, {
        method: 'PATCH',
        token: tokens.ADMIN,
        json: { name: 'Batch 8E Synthetic User', role: 'READ_ONLY' },
      })).value;
      invariant(managed?.role === 'READ_ONLY' && managed?.isActive === true, 'USER_ADMIN_PROFILE_ROLE');

      const reset = (await api.request(`/users/${managed.id}/reset-password`, {
        method: 'POST',
        token: tokens.ADMIN,
        expected: [200, 201],
        json: { temporaryPassword: managedAccountCredentials.temporaryPassword },
      })).value;
      invariant(reset?.user?.mustChangePassword === true, 'USER_ADMIN_RESET_FORCE_CHANGE');
      invariant(reset?.temporaryPasswordReturned === false, 'USER_ADMIN_RESET_PASSWORD_EXPOSURE');

      const temporaryLogin = (await api.request('/auth/login', {
        method: 'POST',
        expected: [200, 201],
        json: {
          email: managedAccountCredentials.email,
          password: managedAccountCredentials.temporaryPassword,
        },
      })).value;
      invariant(temporaryLogin?.user?.mustChangePassword === true, 'USER_ADMIN_TEMPORARY_LOGIN');
      invariant(typeof temporaryLogin?.accessToken === 'string', 'USER_ADMIN_TEMPORARY_TOKEN');
      const temporaryToken = temporaryLogin.accessToken;
      await api.request('/dashboard/summary', {
        token: temporaryToken,
        expected: [403],
      });

      const changed = (await api.request('/auth/change-password', {
        method: 'POST',
        token: temporaryToken,
        expected: [200, 201],
        json: {
          currentPassword: managedAccountCredentials.temporaryPassword,
          newPassword: managedAccountCredentials.finalPassword,
        },
      })).value;
      invariant(changed?.changed === true, 'USER_ADMIN_SELF_PASSWORD_CHANGE');
      invariant(changed?.passwordReturned === false, 'USER_ADMIN_CHANGE_PASSWORD_EXPOSURE');
      await api.request('/auth/me', { token: temporaryToken, expected: [401] });

      const finalLogin = (await api.request('/auth/login', {
        method: 'POST',
        expected: [200, 201],
        json: {
          email: managedAccountCredentials.email,
          password: managedAccountCredentials.finalPassword,
        },
      })).value;
      invariant(finalLogin?.user?.mustChangePassword === false, 'USER_ADMIN_FINAL_LOGIN');
      invariant(typeof finalLogin?.accessToken === 'string', 'USER_ADMIN_FINAL_TOKEN');

      const deactivated = (await api.request(`/users/${managed.id}/deactivate`, {
        method: 'POST',
        token: tokens.ADMIN,
        expected: [200, 201],
      })).value;
      invariant(deactivated?.isActive === false, 'USER_ADMIN_DEACTIVATION');
      internal.managedAccount.active = false;
      report.cleanup.managedAccountDeactivated = true;
      await api.request('/auth/me', { token: finalLogin.accessToken, expected: [401] });

      const audit = (await api.request('/audit?take=100', { token: tokens.ADMIN })).value;
      invariant(Array.isArray(audit), 'USER_ADMIN_AUDIT_COLLECTION');
      const actions = new Set(audit.map((entry) => entry?.action));
      for (const action of ['USER_PASSWORD_RESET', 'USER_PASSWORD_CHANGED', 'USER_DEACTIVATED']) {
        invariant(actions.has(action), `USER_ADMIN_AUDIT_${action}`);
      }
      invariant(
        audit.filter((entry) => String(entry?.action).startsWith('USER_'))
          .every((entry) => entry?.sensitiveDetails?.redacted === true),
        'USER_ADMIN_AUDIT_REDACTION',
      );
      return {
        checks: [
          'ADMIN_LIST_CREATE_EDIT_RESET_AND_STATE_CONTROL',
          'TEMPORARY_PASSWORD_BLOCKED_FROM_WORKSPACE',
          'SELF_PASSWORD_CHANGE_SUCCEEDED',
          'SECURITY_CHANGES_REVOKED_OLD_SESSIONS',
          'ACCOUNT_AUDIT_REDACTED',
          'SYNTHETIC_ACCOUNT_DEACTIVATED',
        ],
      };
    });

    internal.dashboardBefore = (await api.request('/dashboard/summary', {
      token: tokens.ADMIN,
    })).value;

    await runJourney('C1_CSV_IMPORT_AND_DURABLE_JOB', async () => {
      const form = new FormData();
      form.append(
        'file',
        new Blob([fixtureBytes], { type: 'text/csv' }),
        basename(resolvedOptions.fixturePath),
      );
      const accepted = await api.request('/import/baseline', {
        method: 'POST',
        token: tokens.ADMIN,
        body: form,
        expected: [202],
      });
      invariant(accepted.value?.accepted === true, 'IMPORT_NOT_ACCEPTED');
      invariant(accepted.value?.mode === 'ASYNC', 'IMPORT_NOT_ASYNC');
      invariant(typeof accepted.value?.id === 'string', 'IMPORT_BATCH_REFERENCE');
      invariant(typeof accepted.value?.jobId === 'string', 'IMPORT_JOB_REFERENCE');

      const deadline = Date.now() + resolvedOptions.pollTimeoutMs;
      let batch;
      while (Date.now() < deadline) {
        batch = (await api.request(`/import/batches/${accepted.value.id}`, {
          token: tokens.ADMIN,
        })).value;
        if (terminalImportStatuses.has(batch?.status)) break;
        await sleep(750);
      }
      invariant(batch && terminalImportStatuses.has(batch.status), 'IMPORT_POLL_TIMEOUT');
      invariant(successfulImportStatuses.has(batch.status), 'IMPORT_TERMINAL_FAILURE');
      invariant(Number(batch.failedRows ?? 0) === 0, 'IMPORT_ROW_FAILURES');
      invariant(Number(batch.totalRows ?? 0) === expectedSubjectNumbers.length, 'IMPORT_ROW_COUNT');
      const job = (await api.request(`/jobs/${accepted.value.jobId}`, {
        token: tokens.ADMIN,
      })).value;
      invariant(job?.status === batch.status, 'IMPORT_JOB_STATUS_DIVERGENCE');
      invariant(Number(job?.attemptCount) >= manifest.acceptance.requiredJobAttemptMinimum, 'IMPORT_JOB_ATTEMPT');
      invariant(Array.isArray(job?.attempts) && job.attempts.length >= 1, 'IMPORT_JOB_ATTEMPT_HISTORY');
      internal.importBatch = batch;
      internal.importJob = job;
      return {
        checks: [
          'SYNTHETIC_C1_CSV_ACCEPTED',
          'DURABLE_JOB_COMPLETED',
          'NO_ROW_FAILURES',
          'JOB_ATTEMPT_RECORDED',
        ],
        metrics: {
          terminalStatus: batch.status,
          totalRows: Number(batch.totalRows ?? 0),
          failedRows: Number(batch.failedRows ?? 0),
          jobAttemptCount: Number(job.attemptCount ?? 0),
        },
      };
    });

    await runJourney('DASHBOARD_RECONCILIATION', async () => {
      internal.dashboardAfter = (await api.request('/dashboard/summary', {
        token: tokens.ADMIN,
      })).value;
      invariant(dashboardCountsReconcile(internal.dashboardAfter), 'DASHBOARD_COUNT_RECONCILIATION');
      invariant(
        internal.dashboardAfter.totalSubjects >= internal.dashboardBefore.totalSubjects,
        'DASHBOARD_TOTAL_REGRESSION',
      );
      invariant(Boolean(internal.dashboardAfter.lastSyncAt), 'DASHBOARD_FRESHNESS_MISSING');
      if (internal.dashboardBefore.lastSyncAt) {
        invariant(
          Date.parse(internal.dashboardAfter.lastSyncAt) >= Date.parse(internal.dashboardBefore.lastSyncAt),
          'DASHBOARD_FRESHNESS_REGRESSION',
        );
      }
      return {
        checks: [
          'STATUS_COUNTS_SUM_TO_TOTAL',
          'VISIBLE_TOTAL_DID_NOT_DECREASE',
          'LAST_SYNC_ADVANCED_OR_RETAINED',
        ],
        metrics: {
          totalSubjects: internal.dashboardAfter.totalSubjects,
          statusCountTotal:
            internal.dashboardAfter.complete
            + internal.dashboardAfter.pending
            + internal.dashboardAfter.missing
            + internal.dashboardAfter.overdue
            + internal.dashboardAfter.notApplicable,
        },
      };
    });

    await runJourney('SUBJECT_LIST_DETAIL_AND_PROJECTION', async () => {
      const listed = (await api.request(`/subjects${query({
        page: 1,
        pageSize: 10,
        search: 'Z08-B8B',
        sort: 'subjectNumber:asc',
      })}`, { token: tokens.ADMIN })).value;
      const subjects = listData(listed);
      invariant(subjects.length === expectedSubjectNumbers.length, 'SUBJECT_SEARCH_COUNT');
      invariant(
        expectedSubjectNumbers.every((number) => subjects.some((subject) => subject.subjectNumber === number)),
        'SUBJECT_SEARCH_IDENTITIES',
      );
      const stageContract = (await api.request('/subjects/stage-definitions/stage1', {
        token: tokens.ADMIN,
      })).value;
      invariant(stageContract?.stageKey === 'stage1', 'STAGE1_CONTRACT_KEY');
      invariant(stageContract?.ruleVersion === 'stage1-v2', 'STAGE1_CONTRACT_VERSION');
      invariant(stageContract?.approvalStatus === 'APPROVED', 'STAGE1_CONTRACT_APPROVAL');
      const editable = (stageContract.fields ?? []).filter((field) => field.editable === true);
      invariant(editable.length === 1 && editable[0].key === 'nsc', 'STAGE1_WRITE_BOUNDARY');

      for (const subject of subjects) {
        const detail = (await api.request(`/subjects/${subject.id}`, {
          token: tokens.ADMIN,
        })).value;
        invariant(detail?.subject?.id === subject.id, 'SUBJECT_DETAIL_IDENTITY');
        invariant(Array.isArray(detail?.fields), 'SUBJECT_DETAIL_FIELDS');
        invariant(
          subjectDetailExposesStage1Field(detail, 'nsc'),
          'SUBJECT_DETAIL_NSC',
        );
        invariant(
          subjectDetailExposesStage1Field(detail, 'central_review_due_date'),
          'SUBJECT_DETAIL_DUE_DATE',
        );
        const projection = (await api.request(`/subjects/${subject.id}/stages/stage1`, {
          token: tokens.ADMIN,
        })).value;
        invariant(projection?.stage?.stageKey === 'stage1', 'SUBJECT_STAGE1_PROJECTION');
        const expectedDueDate = dateOnlyPlusDays(subject.registrationDate, 14);
        invariant(
          String(subject.centralReviewDueDate).slice(0, 10) === expectedDueDate,
          'SUBJECT_DUE_DATE_RULE',
        );
      }
      internal.subjects = subjects.sort((left, right) =>
        left.subjectNumber.localeCompare(right.subjectNumber));
      return {
        checks: [
          'EXACT_SYNTHETIC_SUBJECT_SET',
          'DETAIL_CONTRACT_AVAILABLE',
          'STAGE1_PROJECTION_AVAILABLE',
          'REGISTRATION_PLUS_14_DAY_RULE',
          'NSC_ONLY_EDITABLE_FIELD',
        ],
        metrics: { subjectsVerified: subjects.length },
      };
    });

    await runJourney('NSC_ASSIGNMENT_AND_WORK_QUEUE', async () => {
      const subject = internal.subjects[0];
      const updated = (await api.request(`/subjects/${subject.id}/manual-fields`, {
        method: 'PATCH',
        token: tokens.NCC_MONITOR,
        json: {
          fields: [{ key: 'nsc', value: 'B8B' }],
          reason: 'Batch 8B synthetic Stage 1 business acceptance',
        },
      })).value;
      invariant(
        updated?.subject?.nscAssignment === 'B8B'
          || updated?.subject?.nsc === 'B8B'
          || (updated?.fields ?? []).some((field) =>
            (field.key ?? field.fieldKey) === 'nsc' && field.value === 'B8B'),
        'NSC_ASSIGNMENT_NOT_EFFECTIVE',
      );
      const queue = (await api.request(`/subjects${query({
        page: 1,
        pageSize: 10,
        search: subject.subjectNumber,
        assignmentState: 'assigned',
        registrationDateFrom: '2000-01-01',
        dueDateTo: '2100-01-01',
        sort: 'centralReviewDueDate:asc',
      })}`, { token: tokens.NCC_MONITOR })).value;
      invariant(
        listData(queue).some((row) => row.id === subject.id),
        'WORK_QUEUE_ASSIGNED_SUBJECT',
      );
      const history = (await api.request(
        `/subjects/${subject.id}/assignment-history?page=1&pageSize=25`,
        { token: tokens.NCC_MONITOR },
      )).value;
      invariant(
        assignmentHistoryContainsNscValue(history, 'B8B'),
        'NSC_HISTORY',
      );
      return {
        checks: [
          'MONITOR_NSC_WRITE_SUCCEEDED',
          'ASSIGNED_WORK_QUEUE_RETURNED_SUBJECT',
          'ASSIGNMENT_HISTORY_RECORDED',
        ],
      };
    });

    await runJourney('PERSONAL_SAVED_FILTER', async () => {
      const sidebar = (await api.request(
        '/saved-filters/sidebar?profileKey=subject-dashboard',
        { token: tokens.NCC_MONITOR },
      )).value;
      invariant(sidebar?.contract?.configuration?.versionNumber >= 1, 'SAVED_FILTER_CONTRACT');
      const created = (await api.request('/saved-filters', {
        method: 'POST',
        token: tokens.NCC_MONITOR,
        expected: [200, 201],
        json: {
          profileKey: 'subject-dashboard',
          name: `Batch 8B UAT ${Date.now()}`,
          description: 'Synthetic personal view; removed after acceptance',
          filters: [
            { key: 'subject_number', value: 'Z08-B8B' },
            { key: 'site', value: ['Z08'] },
          ],
          sortBy: 'stage1DueDate',
          sortOrder: 'asc',
          isDefault: false,
          displayOrder: 0,
        },
      })).value;
      invariant(typeof created?.id === 'string', 'SAVED_FILTER_REFERENCE');
      invariant(Number(created?.revision) === 1, 'SAVED_FILTER_REVISION');
      internal.savedFilter = { id: created.id, revision: created.revision };
      report.cleanup.savedFilterCreated = true;

      const ownerQuery = (await api.request(
        `/saved-filters/${created.id}/query/subjects`,
        {
          method: 'POST',
          token: tokens.NCC_MONITOR,
          json: { page: 1, pageSize: 10 },
        },
      )).value;
      invariant(listData(ownerQuery).length === expectedSubjectNumbers.length, 'SAVED_FILTER_QUERY_COUNT');
      await api.request(`/saved-filters/${created.id}`, {
        token: tokens.ADMIN,
        expected: [404],
      });
      return {
        checks: [
          'ACTIVE_FILTER_CONTRACT_RESOLVED',
          'MONITOR_PERSONAL_VIEW_CREATED',
          'PERSONAL_VIEW_QUERY_EXECUTED',
          'CROSS_OWNER_LOOKUP_HIDDEN',
        ],
      };
    });

    await runJourney('CURRENT_AND_SELECTED_EXPORT', async () => {
      const current = await api.request(
        `/export/subjects${query({ search: 'Z08-B8B', sort: 'subjectNumber:asc' })}`,
        { token: tokens.NCC_MONITOR, accept: 'text/csv' },
      );
      const currentRows = csvRows(current.text);
      invariant(currentRows.length === expectedSubjectNumbers.length, 'CURRENT_EXPORT_COUNT');
      invariant(
        expectedSubjectNumbers.every((number) => currentRows.some((row) => csvIdentifier(row) === number)),
        'CURRENT_EXPORT_IDENTITIES',
      );
      invariant(!Object.hasOwn(currentRows[0] ?? {}, 'fieldValues'), 'CURRENT_EXPORT_RAW_FIELDS');
      invariant(
        current.response.headers.get('cache-control')?.toLowerCase().includes('no-store'),
        'CURRENT_EXPORT_CACHE_CONTROL',
      );

      const selected = await api.request('/export/subjects/selection', {
        method: 'POST',
        token: tokens.NCC_MONITOR,
        accept: 'text/csv',
        expected: [200, 201],
        json: { subjectIds: [internal.subjects[1].id, internal.subjects[0].id] },
      });
      const selectedRows = csvRows(selected.text);
      invariant(selectedRows.length === expectedSubjectNumbers.length, 'SELECTED_EXPORT_COUNT');
      invariant(csvIdentifier(selectedRows[0]) === expectedSubjectNumbers[1], 'SELECTED_EXPORT_ORDER_FIRST');
      invariant(csvIdentifier(selectedRows[1]) === expectedSubjectNumbers[0], 'SELECTED_EXPORT_ORDER_SECOND');

      const saved = await api.request(
        `/saved-filters/${internal.savedFilter.id}/export/subjects`,
        { token: tokens.NCC_MONITOR, accept: 'text/csv' },
      );
      invariant(csvRows(saved.text).length === expectedSubjectNumbers.length, 'SAVED_EXPORT_COUNT');
      return {
        checks: [
          'CURRENT_RESULT_EXPORT_EXACT',
          'SELECTED_EXPORT_ORDER_PRESERVED',
          'SAVED_FILTER_EXPORT_EXACT',
          'EXPORT_CACHE_DISABLED',
          'RAW_FIELD_MAP_EXCLUDED',
        ],
        metrics: {
          currentRows: currentRows.length,
          selectedRows: selectedRows.length,
          savedFilterRows: csvRows(saved.text).length,
        },
      };
    });

    await runJourney('AUDIT_REDACTION_AND_PROVENANCE', async () => {
      const subject = internal.subjects[0];
      const history = (await api.request(
        `/subjects/${subject.id}/history?page=1&pageSize=25`,
        { token: tokens.ADMIN },
      )).value;
      invariant(listData(history).some((entry) => entry.action === 'MANUAL_FIELD_UPDATE'), 'SUBJECT_AUDIT_ACTION');
      const audit = (await api.request('/audit?take=100', { token: tokens.ADMIN })).value;
      invariant(Array.isArray(audit), 'AUDIT_COLLECTION');
      invariant(audit.length >= 1, 'AUDIT_COLLECTION_EMPTY');
      for (const entry of audit) {
        invariant(!Object.hasOwn(entry, 'beforeJson'), 'AUDIT_BEFORE_JSON_EXPOSED');
        invariant(!Object.hasOwn(entry, 'afterJson'), 'AUDIT_AFTER_JSON_EXPOSED');
        invariant(entry?.sensitiveDetails?.redacted === true, 'AUDIT_REDACTION_METADATA');
      }
      return {
        checks: [
          'MANUAL_FIELD_ACTION_AUDITED',
          'AUDIT_BEFORE_AFTER_REDACTED',
          'REDACTION_METADATA_PRESENT',
        ],
        metrics: { redactedEntriesChecked: audit.length },
      };
    });

    await runJourney('NEGATIVE_ROLE_BOUNDARIES', async () => {
      const subject = internal.subjects[0];
      await api.request('/import/batches', {
        token: tokens.NCC_MONITOR,
        expected: [403],
      });
      await api.request(`/subjects/${subject.id}/manual-fields`, {
        method: 'PATCH',
        token: tokens.READ_ONLY,
        json: {
          fields: [{ key: 'nsc', value: 'NO' }],
          reason: 'Expected role denial',
        },
        expected: [403],
      });
      await api.request('/export/subjects?search=Z08-B8B', {
        token: tokens.READ_ONLY,
        expected: [403],
      });
      await api.request('/audit?take=1', {
        token: tokens.NCC_MONITOR,
        expected: [403],
      });
      await api.request('/users?page=1&pageSize=1', {
        token: tokens.NCC_MONITOR,
        expected: [403],
      });
      await api.request(`/subjects/${subject.id}/manual-fields`, {
        method: 'PATCH',
        token: tokens.ADMIN,
        json: {
          fields: [{ key: 'ncc_comments', value: 'rejected' }],
          reason: 'Expected field-boundary denial',
        },
        expected: [400],
      });
      return {
        checks: [
          'MONITOR_IMPORT_DENIED',
          'READ_ONLY_NSC_WRITE_DENIED',
          'READ_ONLY_EXPORT_DENIED',
          'MONITOR_AUDIT_DENIED',
          'MONITOR_USER_ADMINISTRATION_DENIED',
          'NON_NSC_LOCAL_WRITE_DENIED',
        ],
      };
    });
  } catch (error) {
    primaryFailure = error;
    report.failure = {
      phase: activeJourney ?? 'INITIALIZATION',
      ...sanitizedFailure(error),
    };
  } finally {
    if (internal.managedAccount?.active) {
      try {
        const deactivated = (await api.request(
          `/users/${internal.managedAccount.id}/deactivate`,
          {
            method: 'POST',
            token: tokens.ADMIN,
            expected: [200, 201],
          },
        )).value;
        report.cleanup.managedAccountDeactivated = deactivated?.isActive === false;
        if (!report.cleanup.managedAccountDeactivated && !primaryFailure) {
          primaryFailure = new Stage1UatFailure('MANAGED_ACCOUNT_CLEANUP');
        }
      } catch (error) {
        report.cleanup.managedAccountDeactivated = false;
        if (!primaryFailure) primaryFailure = error;
      }
    } else if (!internal.managedAccount) {
      report.cleanup.managedAccountDeactivated = true;
    }
    if (internal.savedFilter) {
      try {
        const deleted = (await api.request(
          `/saved-filters/${internal.savedFilter.id}?expectedRevision=${internal.savedFilter.revision}`,
          {
            method: 'DELETE',
            token: tokens.NCC_MONITOR,
            expected: [200],
          },
        )).value;
        report.cleanup.savedFilterDeleted = deleted?.deleted === true;
        if (!report.cleanup.savedFilterDeleted && !primaryFailure) {
          primaryFailure = new Stage1UatFailure('SAVED_FILTER_CLEANUP');
        }
      } catch (error) {
        report.cleanup.savedFilterDeleted = false;
        if (!primaryFailure) primaryFailure = error;
      }
    } else {
      report.cleanup.savedFilterDeleted = true;
    }
    for (const key of Object.keys(tokens)) delete tokens[key];
    report.cleanup.accessTokensPersisted = false;
  }

  const completedIds = new Set(report.journeys
    .filter((journey) => journey.outcome === 'PASS')
    .map((journey) => journey.id));
  const everyJourneyPassed = manifest.journeys.every((journey) => completedIds.has(journey.id));
  report.overall = !primaryFailure
    && everyJourneyPassed
    && report.cleanup.savedFilterDeleted
    && report.cleanup.managedAccountDeactivated
    ? 'PASS'
    : 'FAILED';
  if (primaryFailure && !report.failure) {
    report.failure = {
      phase: 'CLEANUP',
      ...sanitizedFailure(primaryFailure),
    };
  }

  assertSanitizedReport(report, forbiddenReportValues);
  let reportPath = null;
  if (resolvedOptions.writeReport) {
    await mkdir(resolvedOptions.reportDirectory, { recursive: true });
    reportPath = resolve(
      resolvedOptions.reportDirectory,
      `stage1-business-uat-${reportTimestamp()}.json`,
    );
    await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, {
      encoding: 'utf8',
      mode: 0o600,
      flag: 'wx',
    });
  }
  return { report, reportPath };
}
