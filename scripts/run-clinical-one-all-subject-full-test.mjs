#!/usr/bin/env node

import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve } from 'node:path';

const ACKNOWLEDGEMENT = 'RUN_ZERO2_ALL_SUBJECT_FULL_SYNC_TEST';
const MAPPING_VERSION = 'zero2-test-stage1-1.0.0.37-v6';
const ADMIN_EMAIL = 'admin@zero2.local';
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '::1']);
const TERMINAL_STATUSES = new Set([
  'SUCCESS',
  'PARTIAL_SUCCESS',
  'FAILED',
  'CANCELLED',
]);
const RETAIN_DATA =
  process.env.C1_ALL_SUBJECT_RETAIN_DATA?.trim().toLowerCase() === 'true';
const REPORT_DIRECTORY = resolve(
  process.cwd(),
  'reports',
  RETAIN_DATA
    ? 'clinical-one-all-subject-persistent'
    : 'clinical-one-all-subject-full-test',
);

function required(name) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name}_REQUIRED`);
  return value;
}

function safePort() {
  const value = Number(process.env.API_PORT?.trim() || '3000');
  if (!Number.isSafeInteger(value) || value < 1 || value > 65_535) {
    throw new Error('API_PORT_INVALID');
  }
  return value;
}

function timeoutMs() {
  const seconds = Number(
    process.env.C1_ALL_SUBJECT_FULL_TIMEOUT_SECONDS?.trim() || '14400',
  );
  if (!Number.isSafeInteger(seconds) || seconds < 300 || seconds > 28_800) {
    throw new Error('ALL_SUBJECT_FULL_TIMEOUT_INVALID');
  }
  return seconds * 1_000;
}

function reportPath() {
  const raw = process.env.C1_ALL_SUBJECT_REPORT_PATH?.trim();
  const path = raw
    ? resolve(process.cwd(), raw)
    : resolve(
        REPORT_DIRECTORY,
        `all-subject-full-${new Date().toISOString().replace(/[-:.]/g, '')}.json`,
      );
  const child = relative(REPORT_DIRECTORY, path);
  if (
    !child ||
    isAbsolute(child) ||
    child.startsWith('..') ||
    !path.toLowerCase().endsWith('.json')
  ) {
    throw new Error('ALL_SUBJECT_REPORT_PATH_INVALID');
  }
  return path;
}

function safeCode(error, fallback = 'ALL_SUBJECT_FULL_TEST_FAILED') {
  const value = error instanceof Error ? error.message : '';
  const normalized = value
    .toUpperCase()
    .replace(/[^A-Z0-9_]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 160);
  return normalized || fallback;
}

function reference(value) {
  return createHash('sha256').update(String(value)).digest('hex').slice(0, 24);
}

function delay(milliseconds) {
  return new Promise((resolveDelay) => setTimeout(resolveDelay, milliseconds));
}

async function request(baseUrl, path, options = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    signal: AbortSignal.timeout(30_000),
    ...options,
    headers: {
      Accept: 'application/json',
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers ?? {}),
    },
  });
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    const message =
      body && typeof body === 'object' && typeof body.message === 'string'
        ? body.message
        : `HTTP_${response.status}`;
    throw new Error(`API_${response.status}_${message}`);
  }
  return body;
}

function counter(run, key) {
  const value = run?.[key];
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error('FULL_RUN_COUNTER_INVALID');
  }
  return value;
}

async function waitForFullSync(baseUrl, headers, runId) {
  const deadline = Date.now() + timeoutMs();
  let nextProgressAt = 0;
  let lastSignature = '';
  while (Date.now() < deadline) {
    const run = await request(baseUrl, `/sync/clinical-one/runs/${runId}`, {
      headers,
    });
    const progress = {
      outcome: 'ALL_SUBJECT_FULL_SYNC_PROGRESS',
      runStatus: run?.status,
      jobStatus: run?.job?.status,
      discoveredSubjects: run?.discoveredSubjects,
      processedSubjects: run?.processedSubjects,
      failedSubjects: run?.failedSubjects,
    };
    const signature = JSON.stringify(progress);
    if (signature !== lastSignature || Date.now() >= nextProgressAt) {
      process.stdout.write(`${signature}\n`);
      lastSignature = signature;
      nextProgressAt = Date.now() + 15_000;
    }
    if (
      TERMINAL_STATUSES.has(run?.status) &&
      TERMINAL_STATUSES.has(run?.job?.status)
    ) {
      return run;
    }
    await delay(1_000);
  }
  throw new Error('ALL_SUBJECT_FULL_SYNC_TIMEOUT');
}

async function writeReport(path, report) {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, `${JSON.stringify(report, null, 2)}\n`, {
    encoding: 'utf8',
    mode: 0o600,
  });
}

async function main() {
  const path = reportPath();
  const generatedAt = new Date().toISOString();
  let runEvidence = null;
  try {
    if (process.env.C1_ALL_SUBJECT_TEST_ACKNOWLEDGE !== ACKNOWLEDGEMENT) {
      throw new Error('ALL_SUBJECT_TEST_ACKNOWLEDGEMENT_REQUIRED');
    }
    const bindAddress = process.env.BIND_ADDRESS?.trim() || '127.0.0.1';
    if (!LOOPBACK.has(bindAddress)) throw new Error('LOOPBACK_BIND_REQUIRED');
    const baseUrl = `http://127.0.0.1:${safePort()}/api/v1`;
    const login = await request(baseUrl, '/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        email: ADMIN_EMAIL,
        password: required('DEMO_USER_PASSWORD'),
      }),
    });
    const token = login?.accessToken;
    const permissions = new Set(login?.user?.permissions ?? []);
    if (
      typeof token !== 'string' ||
      !permissions.has('sync:manage') ||
      !permissions.has('sync:trigger') ||
      !permissions.has('subject:read')
    ) {
      throw new Error('ALL_SUBJECT_TEST_ADMIN_SESSION_INVALID');
    }
    const headers = { Authorization: `Bearer ${token}` };

    await request(baseUrl, '/sync/clinical-one/mapping', {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ mappingVersion: MAPPING_VERSION }),
    });
    const status = await request(baseUrl, '/sync/clinical-one/status', {
      headers,
    });
    if (
      status?.configuration?.source !== 'API' ||
      status?.configuration?.mode !== 'test' ||
      status?.configuration?.mappingVersion !== MAPPING_VERSION ||
      status?.configuration?.schedule?.enabled !== false ||
      status?.configuration?.demonstrationScope?.active !== false ||
      status?.configuration?.demonstrationScope?.subjectLimit !== null ||
      status?.readiness?.runnable !== true ||
      status?.readiness?.uatAcceptance?.authorizations
        ?.manualFullTestSync !== true ||
      status?.readiness?.uatAcceptance?.authorizations?.productionSync !== false
    ) {
      throw new Error('ALL_SUBJECT_TEST_RUNTIME_NOT_READY');
    }

    const started = await request(baseUrl, '/sync/clinical-one/runs', {
      method: 'POST',
      headers,
      body: JSON.stringify({ execution: 'FULL' }),
    });
    const runId = started?.run?.id;
    if (typeof runId !== 'string') {
      throw new Error('FULL_RUN_REFERENCE_MISSING');
    }
    const run = await waitForFullSync(baseUrl, headers, runId);
    runEvidence = {
      reference: reference(runId),
      status: run?.status ?? null,
      jobStatus: run?.job?.status ?? null,
      source: run?.source ?? null,
      execution: run?.execution ?? null,
      trigger: run?.trigger ?? null,
      mappingVersion: run?.mappingVersion ?? null,
      discoveredSubjects: run?.discoveredSubjects ?? null,
      processedSubjects: run?.processedSubjects ?? null,
      failedSubjects: run?.failedSubjects ?? null,
      changedSnapshots: run?.changedSnapshots ?? null,
      unchangedSnapshots: run?.unchangedSnapshots ?? null,
      jobAttemptCount: run?.job?.attemptCount ?? null,
      safeErrorCodes: Array.isArray(run?.errors)
        ? [
            ...new Set(
              run.errors
                .map((entry) => entry?.errorCode)
                .filter(
                  (entry) =>
                    typeof entry === 'string' && /^[A-Z0-9_]{1,120}$/.test(entry),
                ),
            ),
          ]
        : [],
    };

    const discovered = counter(run, 'discoveredSubjects');
    const processed = counter(run, 'processedSubjects');
    const failed = counter(run, 'failedSubjects');
    const changed = counter(run, 'changedSnapshots');
    const unchanged = counter(run, 'unchangedSnapshots');
    if (
      run?.status !== 'SUCCESS' ||
      run?.job?.status !== 'SUCCESS' ||
      run?.source !== 'API' ||
      run?.execution !== 'FULL' ||
      run?.trigger !== 'MANUAL' ||
      run?.mappingVersion !== MAPPING_VERSION ||
      discovered < 2 ||
      processed !== discovered ||
      failed !== 0 ||
      changed + unchanged !== processed ||
      run?.job?.attemptCount !== 1
    ) {
      throw new Error('ALL_SUBJECT_FULL_SYNC_NOT_VERIFIED');
    }

    const subjects = await request(
      baseUrl,
      '/subjects?page=1&pageSize=1&sortBy=updatedAt&sortOrder=desc',
      { headers },
    );
    const projectedSubjects = subjects?.pagination?.total;
    if (!Number.isSafeInteger(projectedSubjects) || projectedSubjects !== discovered) {
      throw new Error('ALL_SUBJECT_PROJECTION_COUNT_MISMATCH');
    }

    const successfulOutcome = RETAIN_DATA
      ? 'PASS_PERSISTED'
      : 'PASS_PENDING_CLEANUP';
    const report = {
      reportVersion: 1,
      generatedAt,
      purpose: RETAIN_DATA
        ? 'ZERO2_TEST_ALL_CURRENT_SUBJECTS_FULL_SYNC_PERSISTENT_INSPECTION'
        : 'ZERO2_TEST_ALL_CURRENT_SUBJECTS_FULL_SYNC',
      source: 'CLINICAL_ONE_API',
      mode: 'test',
      mappingVersion: MAPPING_VERSION,
      subjectDiscovery: 'EC_DC_V6_CURRENT_SUBJECT_LIST',
      subjectScope: 'ALL_SUBJECTS_ACCESSIBLE_TO_THE_API_USER',
      mappedDataScope: 'ALL_FIELDS_CONFIGURED_BY_THE_PUBLISHED_V6_MAPPING',
      sensitiveDataIncluded: false,
      oneSubjectDemonstrationScopeActive: false,
      run: runEvidence,
      databaseProjection: {
        subjectRowsBeforeCleanup: projectedSubjects,
      },
      cleanup: {
        requiredAfterReport: !RETAIN_DATA,
        verified: RETAIN_DATA ? null : false,
      },
      retention: {
        requested: RETAIN_DATA,
        subjectRowsRetained: RETAIN_DATA,
        snapshotsRetained: RETAIN_DATA,
      },
      overall: successfulOutcome,
    };
    await writeReport(path, report);
    process.stdout.write(`${JSON.stringify({
      outcome: successfulOutcome,
      reportPath: path,
      discoveredSubjects: discovered,
      processedSubjects: processed,
      failedSubjects: failed,
      projectedSubjects,
      sensitiveDataPrinted: false,
    })}\n`);
    return path;
  } catch (error) {
    const failedOutcome = RETAIN_DATA
      ? 'FAIL_PERSISTED'
      : 'FAIL_PENDING_CLEANUP';
    await writeReport(path, {
      reportVersion: 1,
      generatedAt,
      purpose: RETAIN_DATA
        ? 'ZERO2_TEST_ALL_CURRENT_SUBJECTS_FULL_SYNC_PERSISTENT_INSPECTION'
        : 'ZERO2_TEST_ALL_CURRENT_SUBJECTS_FULL_SYNC',
      source: 'CLINICAL_ONE_API',
      mode: 'test',
      mappingVersion: MAPPING_VERSION,
      subjectDiscovery: 'EC_DC_V6_CURRENT_SUBJECT_LIST',
      sensitiveDataIncluded: false,
      run: runEvidence,
      cleanup: {
        requiredAfterReport: !RETAIN_DATA,
        verified: RETAIN_DATA ? null : false,
      },
      retention: {
        requested: RETAIN_DATA,
      },
      overall: failedOutcome,
      errorCode: safeCode(error),
    });
    process.stderr.write(`${JSON.stringify({
      outcome: failedOutcome,
      reportPath: path,
      code: safeCode(error),
      sensitiveDataPrinted: false,
    })}\n`);
    throw error;
  }
}

void main().catch(() => {
  process.exitCode = 2;
});
