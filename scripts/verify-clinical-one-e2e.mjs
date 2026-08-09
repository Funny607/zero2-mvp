const baseUrl = (process.env.ZERO2_E2E_BASE_URL || 'http://localhost:3000/api/v1').replace(
  /\/$/,
  '',
);
const adminEmail = process.env.ZERO2_E2E_ADMIN_EMAIL || 'admin@zero2.local';
const adminPassword =
  process.env.ZERO2_E2E_ADMIN_PASSWORD ||
  process.env.DEMO_USER_PASSWORD ||
  'Password123!';
const timeoutSeconds = Number(process.env.ZERO2_E2E_TIMEOUT_SECONDS || '180');

if (!Number.isSafeInteger(timeoutSeconds) || timeoutSeconds < 30 || timeoutSeconds > 900) {
  throw new Error('ZERO2_E2E_TIMEOUT_SECONDS must be an integer from 30 to 900');
}

let accessToken = '';

async function request(path, options = {}) {
  const headers = new Headers(options.headers);
  headers.set('Accept', 'application/json');
  if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`);
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const response = await fetch(`${baseUrl}${path}`, { ...options, headers });
  const contentType = response.headers.get('content-type') || '';
  const payload = contentType.includes('json') ? await response.json() : await response.text();
  if (!response.ok) {
    const detail =
      payload && typeof payload === 'object' && typeof payload.detail === 'string'
        ? payload.detail
        : `HTTP ${response.status}`;
    throw new Error(`${options.method || 'GET'} ${path} failed: ${detail}`);
  }
  return payload;
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function delay(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function waitForJob(jobId) {
  const deadline = Date.now() + timeoutSeconds * 1_000;
  while (Date.now() < deadline) {
    const job = await request(`/jobs/${jobId}`);
    if (['SUCCESS', 'PARTIAL_SUCCESS'].includes(job.status)) return job;
    if (['FAILED', 'CANCELLED'].includes(job.status)) {
      throw new Error(`Background job ${jobId} ended as ${job.status}: ${job.lastError || 'no error code'}`);
    }
    await delay(500);
  }
  throw new Error(`Background job ${jobId} did not finish within ${timeoutSeconds} seconds`);
}

async function waitForScheduledRun(after) {
  const deadline = Date.now() + timeoutSeconds * 1_000;
  while (Date.now() < deadline) {
    const runs = await request('/sync/clinical-one/runs?trigger=SCHEDULED&page=1&pageSize=10');
    const run = runs.data.find((candidate) => new Date(candidate.createdAt) >= after);
    if (run) return run;
    await delay(500);
  }
  throw new Error(`A scheduled sync was not queued within ${timeoutSeconds} seconds`);
}

async function setSchedule(enabled) {
  return request('/sync/clinical-one/schedule', {
    method: 'PATCH',
    body: JSON.stringify({
      enabled,
      intervalMinutes: 10,
      overlapSeconds: 60,
      initialLookbackMinutes: 60,
    }),
  });
}

async function main() {
  const login = await request('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: adminEmail, password: adminPassword }),
  });
  accessToken = login.accessToken;
  assert(accessToken, 'Admin login did not return an access token');

  const initialStatus = await request('/sync/clinical-one/status');
  assert(initialStatus.configuration.source === 'FIXTURE', 'E2E stack is not using FIXTURE source');
  assert(initialStatus.readiness.runnable === true, 'Fixture sync profile is not runnable');
  await setSchedule(false);

  const mappings = await request('/sync/clinical-one/mappings');
  const selectedMapping = mappings.data.find((mapping) => mapping.selected === true);
  assert(selectedMapping, 'No selected immutable Clinical One mapping was reported');
  await request('/sync/clinical-one/mapping', {
    method: 'PATCH',
    body: JSON.stringify({ mappingVersion: selectedMapping.mappingVersion }),
  });

  const full = await request('/sync/clinical-one/runs', {
    method: 'POST',
    body: JSON.stringify({ execution: 'FULL' }),
  });
  await waitForJob(full.job.id);

  const fullDetail = await request(`/sync/clinical-one/runs/${full.run.id}`);
  assert(fullDetail.execution === 'FULL', 'Full sync run was not persisted as FULL');
  assert(fullDetail.job.attempts.length >= 1, 'Full sync attempt history is missing');
  assert(fullDetail.errors.length === 0, 'Successful full sync unexpectedly recorded errors');

  await delay(1_100);
  const incremental = await request('/sync/clinical-one/runs', {
    method: 'POST',
    body: JSON.stringify({ execution: 'INCREMENTAL' }),
  });
  await waitForJob(incremental.job.id);

  const afterIncremental = await request('/sync/clinical-one/status');
  assert(
    afterIncremental.cursor?.lastSuccessfulWindowEnd,
    'Incremental success did not advance the durable cursor',
  );
  assert(
    afterIncremental.latestSuccessfulRun?.processedSubjects === 3,
    'All fixture subjects were not processed',
  );

  const subjects = await request('/subjects?search=MOCK-ZERO2-0001&page=1&pageSize=10');
  assert(
    subjects.data.some((subject) => subject.subjectNumber === 'MOCK-ZERO2-0001'),
    'Snapshot was not projected into the subject dashboard model',
  );

  const firstRun = incremental.run;
  const reprocessBody = {
    execution: 'REPROCESS',
    windowStart: firstRun.windowStart,
    windowEnd: firstRun.windowEnd,
  };
  const reprocess = await request(`/sync/clinical-one/runs/${firstRun.id}/reprocess`, {
    method: 'POST',
  });
  await waitForJob(reprocess.job.id);
  const repeated = await request('/sync/clinical-one/runs', {
    method: 'POST',
    body: JSON.stringify(reprocessBody),
  });
  assert(
    repeated.job.id === reprocess.job.id,
    'Identical reprocess requests did not reuse the durable dedupe identity',
  );

  await delay(1_100);
  const scheduleEnabledAt = new Date();
  await setSchedule(true);
  const scheduledRun = await waitForScheduledRun(scheduleEnabledAt);
  await waitForJob(scheduledRun.jobId);
  await setSchedule(false);

  const finalStatus = await request('/sync/clinical-one/status');
  assert(finalStatus.configuration.schedule.enabled === false, 'E2E schedule cleanup failed');
  assert(finalStatus.cursor?.leaseActive === false, 'Clinical One cursor lease was not released');
  assert(
    finalStatus.latestSuccessfulRun?.trigger === 'SCHEDULED',
    'Automatic scheduler did not complete a durable run',
  );

  console.log('Clinical One Docker/PostgreSQL E2E verification passed.');
  console.log(`Full job: ${full.job.id}`);
  console.log(`Incremental job: ${incremental.job.id}`);
  console.log(`Reprocess job: ${reprocess.job.id}`);
  console.log(`Scheduled job: ${scheduledRun.jobId}`);
}

main().catch(async (error) => {
  try {
    if (accessToken) await setSchedule(false);
  } catch {
    // Preserve the original verification failure.
  }
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
