#!/usr/bin/env node

const ACKNOWLEDGEMENT = 'ENABLE_ZERO2_LIVE_DEMO_SYNC';
const MAPPING_VERSION = 'zero2-test-stage1-1.0.0.37-v6';
const ADMIN_EMAIL = 'admin@zero2.local';
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '::1']);
const TERMINAL_STATUSES = new Set([
  'SUCCESS',
  'PARTIAL_SUCCESS',
  'FAILED',
  'CANCELLED',
]);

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

function fullSyncTimeoutMs() {
  const seconds = Number(
    process.env.C1_LIVE_DEMO_FULL_TIMEOUT_SECONDS?.trim() || '3600',
  );
  if (!Number.isSafeInteger(seconds) || seconds < 30 || seconds > 7_200) {
    throw new Error('LIVE_DEMO_FULL_TIMEOUT_INVALID');
  }
  return seconds * 1_000;
}

function delay(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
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
  let body = null;
  try {
    body = await response.json();
  } catch {
    // Error details are intentionally normalized below.
  }
  if (!response.ok) {
    const code = body && typeof body === 'object' && typeof body.message === 'string'
      ? body.message.replace(/[^A-Za-z0-9_ (),.-]/g, '').slice(0, 200)
      : `HTTP_${response.status}`;
    throw new Error(`LIVE_DEMO_ACTIVATION_FAILED_${response.status}_${code}`);
  }
  return body;
}

async function waitForSuccessfulFullSync(baseUrl, headers, runId) {
  const deadline = Date.now() + fullSyncTimeoutMs();
  let nextProgressAt = 0;
  let lastProgressSignature = '';
  while (Date.now() < deadline) {
    const run = await request(baseUrl, `/sync/clinical-one/runs/${runId}`, {
      headers,
    });
    const runStatus = run?.status;
    const jobStatus = run?.job?.status;
    const progress = {
      outcome: 'LIVE_DEMO_FULL_SYNC_PROGRESS',
      runStatus,
      jobStatus,
      discoveredSubjects: run?.discoveredSubjects,
      processedSubjects: run?.processedSubjects,
      failedSubjects: run?.failedSubjects,
    };
    const progressSignature = JSON.stringify(progress);
    if (
      progressSignature !== lastProgressSignature ||
      Date.now() >= nextProgressAt
    ) {
      process.stdout.write(`${progressSignature}\n`);
      lastProgressSignature = progressSignature;
      nextProgressAt = Date.now() + 15_000;
    }
    if (
      TERMINAL_STATUSES.has(runStatus) &&
      TERMINAL_STATUSES.has(jobStatus)
    ) {
      if (runStatus !== 'SUCCESS' || jobStatus !== 'SUCCESS') {
        const codes = [
          run?.lastErrorCode,
          run?.job?.lastError,
          ...(Array.isArray(run?.errors)
            ? run.errors.map((error) => error?.errorCode)
            : []),
        ]
          .filter(
            (code) =>
              typeof code === 'string' && /^[A-Z0-9_]{1,100}$/.test(code),
          )
          .filter((code, index, values) => values.indexOf(code) === index);
        throw new Error(
          `LIVE_DEMO_FULL_SYNC_FAILED${codes.length > 0 ? `_${codes.join('_')}` : ''}`,
        );
      }
      const discovered = run?.discoveredSubjects;
      const processed = run?.processedSubjects;
      const failed = run?.failedSubjects;
      const changed = run?.changedSnapshots;
      const unchanged = run?.unchangedSnapshots;
      if (
        !Number.isSafeInteger(discovered) ||
        !Number.isSafeInteger(processed) ||
        !Number.isSafeInteger(failed) ||
        !Number.isSafeInteger(changed) ||
        !Number.isSafeInteger(unchanged) ||
        discovered < 1 ||
        processed !== discovered ||
        failed !== 0 ||
        changed + unchanged !== processed
      ) {
        throw new Error('LIVE_DEMO_REAL_SUBJECT_SYNC_NOT_VERIFIED');
      }
      return { run, processedSubjects: processed };
    }
    await delay(1_000);
  }
  throw new Error('LIVE_DEMO_FULL_SYNC_TIMEOUT');
}

async function verifySensitiveApiProjection(baseUrl, headers) {
  const pageSize = 100;
  let page = 1;
  while (true) {
    const subjects = await request(
      baseUrl,
      `/subjects?page=${page}&pageSize=${pageSize}&sortBy=updatedAt&sortOrder=desc`,
      { headers },
    );
    const rows = Array.isArray(subjects?.data) ? subjects.data : [];
    for (const subject of rows) {
      if (typeof subject?.id !== 'string') continue;
      const profile = await request(
        baseUrl,
        `/subjects/${subject.id}/sensitive-source-fields`,
        { headers },
      );
      const populatedFieldCount = Array.isArray(profile?.fields)
        ? profile.fields.filter(
            (field) =>
              typeof field?.value === 'string' && field.value.length > 0,
          ).length
        : 0;
      if (
        profile?.sourceMode === 'CLINICAL_ONE_API' &&
        profile?.mappingVersion === MAPPING_VERSION &&
        populatedFieldCount > 0
      ) {
        return populatedFieldCount;
      }
    }
    const totalPages = subjects?.pagination?.totalPages;
    if (
      !Number.isSafeInteger(totalPages) ||
      totalPages < 1 ||
      page >= totalPages ||
      rows.length < pageSize
    ) {
      break;
    }
    page += 1;
  }
  throw new Error('LIVE_DEMO_SENSITIVE_API_PROJECTION_NOT_VERIFIED');
}

async function main() {
  if (process.env.C1_LIVE_DEMO_ACKNOWLEDGE !== ACKNOWLEDGEMENT) {
    throw new Error('LIVE_DEMO_ACKNOWLEDGEMENT_REQUIRED');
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
    !permissions.has('sync:trigger')
  ) {
    throw new Error('LIVE_DEMO_ADMIN_SESSION_INVALID');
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
    status?.configuration?.mappingVersion !== MAPPING_VERSION ||
    status?.configuration?.demonstrationScope?.active !== true ||
    status?.configuration?.demonstrationScope?.subjectLimit !== 1 ||
    status?.readiness?.runnable !== true
  ) {
    throw new Error('LIVE_DEMO_RUNTIME_NOT_READY');
  }
  const full = await request(baseUrl, '/sync/clinical-one/runs', {
    method: 'POST',
    headers,
    body: JSON.stringify({ execution: 'FULL' }),
  });
  const fullRunId = full?.run?.id;
  if (typeof fullRunId !== 'string') {
    throw new Error('LIVE_DEMO_FULL_RUN_REFERENCE_MISSING');
  }
  const completed = await waitForSuccessfulFullSync(
    baseUrl,
    headers,
    fullRunId,
  );
  const populatedSensitiveFieldCount = await verifySensitiveApiProjection(
    baseUrl,
    headers,
  );
  const schedule = await request(baseUrl, '/sync/clinical-one/schedule', {
    method: 'PATCH',
    headers,
    body: JSON.stringify({
      enabled: true,
      intervalMinutes: 60,
      overlapSeconds: 60,
      initialLookbackMinutes: 60,
    }),
  });
  if (schedule?.configuration?.schedule?.enabled !== true) {
    throw new Error('LIVE_DEMO_AUTOMATIC_SCHEDULE_NOT_VERIFIED');
  }
  const finalStatus = await request(baseUrl, '/sync/clinical-one/status', {
    headers,
  });
  if (
    finalStatus?.configuration?.mappingVersion !== MAPPING_VERSION ||
    finalStatus?.configuration?.schedule?.enabled !== true ||
    finalStatus?.readiness?.runnable !== true
  ) {
    throw new Error('LIVE_DEMO_FINAL_RUNTIME_NOT_READY');
  }
  process.stdout.write(`${JSON.stringify({
    outcome: 'LIVE_DEMO_SYNC_ENABLED',
    source: 'API',
    mappingVersion: MAPPING_VERSION,
    demonstrationScope: 'APPROVED_TEST_SUBJECT',
    subjectLimit: 1,
    fullSyncCompleted: true,
    processedSubjects: completed.processedSubjects,
    sensitiveSourceProjectionVerified: true,
    populatedSensitiveFieldCount,
    automaticScheduleEnabled: true,
    sensitiveValuesPrinted: false,
  }, null, 2)}\n`);
}

void main().catch((error) => {
  const code = error instanceof Error
    ? error.message.replace(/[^A-Za-z0-9_ (),.-]/g, '').slice(0, 240)
    : 'LIVE_DEMO_ACTIVATION_FAILED';
  process.stderr.write(`${JSON.stringify({ outcome: 'FAILED', code })}\n`);
  process.exitCode = 2;
});
