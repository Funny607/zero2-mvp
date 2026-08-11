import { ChildProcess, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import {
  ClinicalOneProbeCredentialError,
  installClinicalOneProbeCredentials,
} from '../src/clinical-one/clinical-one-probe-credentials';
import {
  buildClinicalOneApprovedSubjectUatReport,
  buildFailedClinicalOneApprovedSubjectUatReport,
  ClinicalOneApprovedSubjectUatReportInput,
} from '../src/clinical-one/clinical-one-approved-subject-uat-report';
import {
  buildClinicalOneUatReport,
  buildFailedClinicalOneUatReport,
  clinicalOneUatRunReference,
  CLINICAL_ONE_STAGE1_UAT_MAPPING,
  ClinicalOneUatCleanupState,
  ClinicalOneUatDashboardSummary,
  ClinicalOneUatReportInput,
  ClinicalOneUatRunEvidence,
} from '../src/clinical-one/clinical-one-uat-report';

const PROJECT_ROOT = resolve(process.cwd());
const ENV_PATH = resolve(PROJECT_ROOT, '.env');
const BASE_COMPOSE_PATH = resolve(PROJECT_ROOT, 'docker-compose.yml');
const APPROVED_SUBJECT_UAT_MODE_RAW =
  process.env.C1_APPROVED_SUBJECT_UAT_ACTIVE?.trim().toLowerCase() ?? '';
const APPROVED_SUBJECT_UAT_MODE = APPROVED_SUBJECT_UAT_MODE_RAW === 'true';
const UAT_COMPOSE_PATH = resolve(
  PROJECT_ROOT,
  APPROVED_SUBJECT_UAT_MODE
    ? 'docker-compose.c1-approved-subject-uat.yml'
    : 'docker-compose.c1-uat.yml',
);
const UAT_ACKNOWLEDGEMENT = APPROVED_SUBJECT_UAT_MODE
  ? 'RUN_ZERO2_APPROVED_SUBJECT_UAT'
  : 'RUN_ZERO2_TEST_UAT';
const SAFE_BASE_MAPPING = 'zero2-test-stage1-1.0.0.37-v1';
const ZERO2_STUDY_ID = '6CB2D67E502542918EEE047B62361193';
const ADMIN_EMAIL = 'admin@zero2.local';
const LOCAL_BIND_ADDRESSES = new Set(['127.0.0.1', 'localhost', '::1']);
const TERMINAL_JOB_STATUSES = new Set([
  'SUCCESS',
  'PARTIAL_SUCCESS',
  'FAILED',
  'CANCELLED',
]);
const SAFE_CODE_PATTERN = /^[A-Z0-9_]{1,120}$/;
const SUBJECT_NUMBER_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,99}$/;
const UAT_REPORT_DIRECTORY = resolve(
  PROJECT_ROOT,
  'reports',
  APPROVED_SUBJECT_UAT_MODE
    ? 'clinical-one-approved-subject-uat'
    : 'clinical-one-uat',
);

type JsonObject = Record<string, unknown>;
type EnvironmentMap = Record<string, string>;

interface UatSettings {
  apiBaseUrl: string;
  adminPassword: string;
  windowMinutes: number;
  timeoutSeconds: number;
}

interface OriginalControlState {
  mappingVersion: string;
  schedule: {
    enabled: boolean;
    intervalMinutes: number;
    overlapSeconds: number;
    initialLookbackMinutes: number;
  };
}

interface CursorCheckpoint {
  lastSuccessfulWindowEnd: string | null;
  lastSuccessfulRunId: string | null;
}

interface CommandOptions {
  captureStdout?: boolean;
  cleanup?: boolean;
  timeoutMs?: number;
}

interface CommandResult {
  stdout: string;
}

class ClinicalOneUatError extends Error {
  constructor(
    readonly phase: string,
    readonly code: string,
  ) {
    super(code);
    this.name = 'ClinicalOneUatError';
  }
}

let interrupted = false;
let activeChild: ChildProcess | null = null;
let accessToken = '';

function progress(message: string): void {
  process.stderr.write(
    `[${APPROVED_SUBJECT_UAT_MODE ? 'Batch7K' : 'Batch7I'}] ${message}\n`,
  );
}

function fail(phase: string, code: string): never {
  throw new ClinicalOneUatError(phase, code);
}

function configuredReportPath(): string | null {
  const raw = process.env.C1_UAT_REPORT_PATH?.trim();
  if (!raw) return null;
  const path = resolve(PROJECT_ROOT, raw);
  const child = relative(UAT_REPORT_DIRECTORY, path);
  if (
    !child ||
    isAbsolute(child) ||
    child.startsWith('..') ||
    !path.toLowerCase().endsWith('.json')
  ) {
    fail('PREFLIGHT', 'UAT_REPORT_PATH_INVALID');
  }
  return path;
}

function throwIfInterrupted(): void {
  if (interrupted) fail('INTERRUPTED', 'UAT_INTERRUPTED');
}

function parseEnv(source: string): EnvironmentMap {
  const parsed: EnvironmentMap = {};
  for (const rawLine of source.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const separator = line.indexOf('=');
    if (separator < 1) continue;
    const key = line.slice(0, separator).trim();
    let value = line.slice(separator + 1).trim();
    if (
      value.length >= 2 &&
      ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'")))
    ) {
      value = value.slice(1, -1);
    }
    parsed[key] = value;
  }
  return parsed;
}

function integerSetting(
  environment: NodeJS.ProcessEnv,
  name: string,
  fallback: number,
  minimum: number,
  maximum: number,
): number {
  const raw = environment[name]?.trim();
  const value = raw ? Number(raw) : fallback;
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) {
    fail('PREFLIGHT', `${name}_INVALID`);
  }
  return value;
}

function requiredEnvValue(environment: EnvironmentMap, key: string): string {
  const value = environment[key]?.trim();
  if (!value) fail('PREFLIGHT', `${key}_MISSING`);
  return value;
}

function assertSafeBaseEnvironment(environment: EnvironmentMap): UatSettings {
  const nodeEnvironment = requiredEnvValue(environment, 'NODE_ENV');
  if (!['development', 'test'].includes(nodeEnvironment)) {
    fail('PREFLIGHT', 'LOCAL_NON_PRODUCTION_ENVIRONMENT_REQUIRED');
  }
  const bindAddress = environment.BIND_ADDRESS?.trim() || '127.0.0.1';
  if (!LOCAL_BIND_ADDRESSES.has(bindAddress)) {
    fail('PREFLIGHT', 'LOOPBACK_BIND_ADDRESS_REQUIRED');
  }
  if (environment.C1_API_SYNC_ENABLED?.trim().toLowerCase() !== 'false') {
    fail('PREFLIGHT', 'BASE_API_GATE_MUST_BE_FALSE');
  }
  if (
    environment.C1_SYNC_SCHEDULE_ENABLED?.trim().toLowerCase() !== 'false'
  ) {
    fail('PREFLIGHT', 'BASE_SCHEDULE_MUST_BE_FALSE');
  }
  if (environment.C1_SYNC_SOURCE?.trim().toUpperCase() !== 'API') {
    fail('PREFLIGHT', 'BASE_SYNC_SOURCE_MUST_BE_API');
  }
  if (
    environment.C1_SYNC_MODE?.trim().toLowerCase() !== 'test' ||
    environment.CLINICAL_ONE_MODE?.trim().toLowerCase() !== 'test'
  ) {
    fail('PREFLIGHT', 'TEST_MODE_REQUIRED');
  }
  if (
    environment.C1_SYNC_STUDY_ID?.trim() !== ZERO2_STUDY_ID ||
    environment.CLINICAL_ONE_STUDY_ID?.trim() !== ZERO2_STUDY_ID
  ) {
    fail('PREFLIGHT', 'ZERO2_STUDY_CONTEXT_REQUIRED');
  }
  if (environment.C1_SYNC_MAPPING_VERSION?.trim() !== SAFE_BASE_MAPPING) {
    fail('PREFLIGHT', 'BASE_MAPPING_MUST_REMAIN_V1');
  }
  if (
    environment.CLINICAL_ONE_CLIENT_ID?.trim() ||
    environment.CLINICAL_ONE_CLIENT_SECRET?.trim() ||
    environment.C1_CREDENTIAL_FILE?.trim()
  ) {
    fail('PREFLIGHT', 'CREDENTIALS_MUST_NOT_BE_STORED_IN_ENV_FILE');
  }

  const adminPassword = requiredEnvValue(environment, 'DEMO_USER_PASSWORD');
  const apiPort = Number(environment.API_PORT?.trim() || '3000');
  if (!Number.isSafeInteger(apiPort) || apiPort < 1 || apiPort > 65_535) {
    fail('PREFLIGHT', 'API_PORT_INVALID');
  }
  return {
    apiBaseUrl: `http://127.0.0.1:${apiPort}/api/v1`,
    adminPassword,
    windowMinutes: integerSetting(
      process.env,
      'C1_UAT_WINDOW_MINUTES',
      10,
      2,
      60,
    ),
    timeoutSeconds: integerSetting(
      process.env,
      'C1_UAT_TIMEOUT_SECONDS',
      600,
      60,
      1_800,
    ),
  };
}

function jsonObject(value: unknown, phase = 'VALIDATION'): JsonObject {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    fail(phase, 'API_RESPONSE_INVALID');
  }
  return value as JsonObject;
}

function stringValue(
  source: JsonObject,
  key: string,
  phase = 'VALIDATION',
): string {
  const value = source[key];
  if (typeof value !== 'string' || value.length === 0) {
    fail(phase, 'API_RESPONSE_INVALID');
  }
  return value;
}

function nullableString(
  source: JsonObject,
  key: string,
  phase = 'VALIDATION',
): string | null {
  const value = source[key];
  if (value === null) return null;
  if (typeof value !== 'string' || value.length === 0) {
    fail(phase, 'API_RESPONSE_INVALID');
  }
  return value;
}

function safeInteger(
  source: JsonObject,
  key: string,
  phase = 'VALIDATION',
): number {
  const value = source[key];
  if (!Number.isSafeInteger(value) || (value as number) < 0) {
    fail(phase, 'API_RESPONSE_INVALID');
  }
  return value as number;
}

function booleanValue(
  source: JsonObject,
  key: string,
  phase = 'VALIDATION',
): boolean {
  const value = source[key];
  if (typeof value !== 'boolean') fail(phase, 'API_RESPONSE_INVALID');
  return value as boolean;
}

function safeFailureCode(value: unknown, fallback: string): string {
  return typeof value === 'string' && SAFE_CODE_PATTERN.test(value)
    ? value
    : fallback;
}

function delay(milliseconds: number, cleanup = false): Promise<void> {
  if (!cleanup) throwIfInterrupted();
  return new Promise((resolveDelay) => setTimeout(resolveDelay, milliseconds));
}

function runCommand(
  executable: string,
  args: string[],
  options: CommandOptions = {},
): Promise<CommandResult> {
  if (!options.cleanup) throwIfInterrupted();
  return new Promise((resolveCommand, rejectCommand) => {
    let stdout = '';
    let stderrBytes = 0;
    let timedOut = false;
    const child = spawn(executable, args, {
      cwd: PROJECT_ROOT,
      env: process.env,
      windowsHide: true,
      stdio: [
        'ignore',
        options.captureStdout ? 'pipe' : 'ignore',
        'pipe',
      ],
    });
    activeChild = child;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGTERM');
    }, options.timeoutMs ?? 120_000);
    timer.unref();

    child.stdout?.on('data', (chunk: Buffer | string) => {
      if (Buffer.byteLength(stdout, 'utf8') < 1_000_000) {
        stdout += String(chunk);
      }
    });
    child.stderr?.on('data', (chunk: Buffer | string) => {
      // Consume and bound stderr so subprocess output (including a provider
      // response) can never be relayed into the sanitized UAT report.
      stderrBytes = Math.min(
        1_000_001,
        stderrBytes + Buffer.byteLength(String(chunk), 'utf8'),
      );
    });
    child.on('error', () => {
      clearTimeout(timer);
      activeChild = null;
      rejectCommand(
        new ClinicalOneUatError('DOCKER', 'COMMAND_START_FAILED'),
      );
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      activeChild = null;
      if (timedOut) {
        rejectCommand(new ClinicalOneUatError('DOCKER', 'COMMAND_TIMEOUT'));
      } else if (code !== 0) {
        rejectCommand(
          new ClinicalOneUatError(
            'DOCKER',
            stderrBytes > 1_000_000
              ? 'COMMAND_FAILED_OUTPUT_LIMIT'
              : 'COMMAND_FAILED',
          ),
        );
      } else {
        resolveCommand({ stdout: stdout.trim() });
      }
    });
  });
}

function compose(
  args: string[],
  options: CommandOptions & { uat?: boolean } = {},
): Promise<CommandResult> {
  const composeArgs = [
    'compose',
    '--project-directory',
    PROJECT_ROOT,
    '-f',
    BASE_COMPOSE_PATH,
  ];
  if (options.uat) composeArgs.push('-f', UAT_COMPOSE_PATH);
  composeArgs.push(...args);
  return runCommand('docker', composeArgs, options);
}

async function containerId(
  service: string,
  cleanup = false,
): Promise<string> {
  const result = await compose(['ps', '--all', '--quiet', service], {
    captureStdout: true,
    cleanup,
  });
  if (!result.stdout) fail('DOCKER', 'REQUIRED_CONTAINER_MISSING');
  return result.stdout.split(/\r?\n/)[0].trim();
}

async function containerState(
  service: string,
  cleanup = false,
): Promise<{ running: boolean; health: string }> {
  const id = await containerId(service, cleanup);
  const result = await runCommand(
    'docker',
    ['inspect', '--format', '{{json .State}}', id],
    { captureStdout: true, cleanup },
  );
  let state: JsonObject;
  try {
    state = jsonObject(JSON.parse(result.stdout), 'DOCKER');
  } catch (error) {
    if (error instanceof ClinicalOneUatError) throw error;
    fail('DOCKER', 'CONTAINER_STATE_INVALID');
  }
  const health = state.Health;
  const healthStatus =
    health && typeof health === 'object' && !Array.isArray(health)
      ? (health as JsonObject).Status
      : undefined;
  return {
    running: state.Status === 'running',
    health: typeof healthStatus === 'string' ? healthStatus : 'missing',
  };
}

async function requireExistingHealthyStack(): Promise<void> {
  await runCommand('docker', ['--version'], { captureStdout: true });
  await runCommand('docker', ['compose', 'version'], {
    captureStdout: true,
  });
  for (const service of ['db', 'api', 'worker']) {
    const state = await containerState(service);
    if (!state.running || state.health !== 'healthy') {
      fail('PREFLIGHT', 'EXISTING_LOCAL_STACK_NOT_HEALTHY');
    }
  }
}

async function waitForRuntimeHealthy(
  settings: UatSettings,
  cleanup = false,
): Promise<void> {
  const deadline = Date.now() + settings.timeoutSeconds * 1_000;
  while (Date.now() < deadline) {
    if (!cleanup) throwIfInterrupted();
    try {
      const [apiState, workerState] = await Promise.all([
        containerState('api', cleanup),
        containerState('worker', cleanup),
      ]);
      if (
        apiState.running &&
        apiState.health === 'healthy' &&
        workerState.running &&
        workerState.health === 'healthy'
      ) {
        const response = await fetch(`${settings.apiBaseUrl}/health/ready`, {
          headers: { Accept: 'application/json' },
          signal: AbortSignal.timeout(5_000),
        });
        if (response.ok) return;
      }
    } catch {
      // A container may be between removal and recreation; poll safely.
    }
    await delay(2_000, cleanup);
  }
  fail('DOCKER', cleanup ? 'BASE_RUNTIME_HEALTH_TIMEOUT' : 'UAT_RUNTIME_HEALTH_TIMEOUT');
}

async function refreshFailClosedRuntime(settings: UatSettings): Promise<void> {
  progress('Refreshing the fail-closed API and worker from the current source.');
  await compose(
    [
      'up',
      '--detach',
      '--build',
      '--no-deps',
      '--force-recreate',
      'api',
      'worker',
    ],
    { timeoutMs: settings.timeoutSeconds * 1_000 },
  );
  await waitForRuntimeHealthy(settings);
}

async function requestJson(
  settings: UatSettings,
  path: string,
  options: { method?: string; body?: JsonObject; authenticated?: boolean } = {},
): Promise<unknown> {
  throwIfInterrupted();
  const headers = new Headers({ Accept: 'application/json' });
  if (options.body) headers.set('Content-Type', 'application/json');
  if (options.authenticated !== false) {
    if (!accessToken) fail('API', 'AUTHENTICATION_REQUIRED');
    headers.set('Authorization', `Bearer ${accessToken}`);
  }
  let response: Response;
  try {
    response = await fetch(`${settings.apiBaseUrl}${path}`, {
      method: options.method ?? 'GET',
      headers,
      body: options.body ? JSON.stringify(options.body) : undefined,
      signal: AbortSignal.timeout(30_000),
    });
  } catch {
    fail('API', 'API_REQUEST_FAILED');
  }
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    fail('API', 'API_RESPONSE_NOT_JSON');
  }
  if (!response.ok) fail('API', `HTTP_${response.status}`);
  return payload;
}

async function login(settings: UatSettings): Promise<void> {
  accessToken = '';
  const response = jsonObject(
    await requestJson(settings, '/auth/login', {
      method: 'POST',
      authenticated: false,
      body: { email: ADMIN_EMAIL, password: settings.adminPassword },
    }),
    'AUTH',
  );
  accessToken = stringValue(response, 'accessToken', 'AUTH');
}

function dashboardSummary(value: unknown): ClinicalOneUatDashboardSummary {
  const source = jsonObject(value);
  return {
    totalSubjects: safeInteger(source, 'totalSubjects'),
    complete: safeInteger(source, 'complete'),
    pending: safeInteger(source, 'pending'),
    missing: safeInteger(source, 'missing'),
    overdue: safeInteger(source, 'overdue'),
    notApplicable: safeInteger(source, 'notApplicable'),
    lastSyncAt: nullableString(source, 'lastSyncAt'),
  };
}

function controlState(value: unknown): OriginalControlState {
  const status = jsonObject(value);
  const configuration = jsonObject(status.configuration);
  const schedule = jsonObject(configuration.schedule);
  return {
    mappingVersion: stringValue(configuration, 'mappingVersion'),
    schedule: {
      enabled: booleanValue(schedule, 'enabled'),
      intervalMinutes: safeInteger(schedule, 'intervalMinutes'),
      overlapSeconds: safeInteger(schedule, 'overlapSeconds'),
      initialLookbackMinutes: safeInteger(schedule, 'initialLookbackMinutes'),
    },
  };
}

function cursorCheckpoint(
  statusValue: unknown,
  phase = 'VALIDATION',
): CursorCheckpoint {
  const status = jsonObject(statusValue, phase);
  if (status.cursor === null) {
    return {
      lastSuccessfulWindowEnd: null,
      lastSuccessfulRunId: null,
    };
  }
  const cursor = jsonObject(status.cursor, phase);
  return {
    lastSuccessfulWindowEnd: nullableString(
      cursor,
      'lastSuccessfulWindowEnd',
      phase,
    ),
    lastSuccessfulRunId: nullableString(
      cursor,
      'lastSuccessfulRunId',
      phase,
    ),
  };
}

function cursorCheckpointsEqual(
  before: CursorCheckpoint,
  after: CursorCheckpoint,
): boolean {
  return (
    before.lastSuccessfulWindowEnd === after.lastSuccessfulWindowEnd &&
    before.lastSuccessfulRunId === after.lastSuccessfulRunId
  );
}

function assertCursorLeaseIdle(statusValue: unknown): void {
  const status = jsonObject(statusValue, 'PREFLIGHT');
  if (status.activeRun !== null) fail('PREFLIGHT', 'ACTIVE_SYNC_RUN_PRESENT');
  if (status.cursor === null) return;
  const cursor = jsonObject(status.cursor, 'PREFLIGHT');
  if (booleanValue(cursor, 'leaseActive', 'PREFLIGHT')) {
    fail('PREFLIGHT', 'ACTIVE_SYNC_LEASE_PRESENT');
  }
}

function assertCursorWithinWindow(
  statusValue: unknown,
  windowMinutes: number,
): void {
  assertCursorLeaseIdle(statusValue);
  const status = jsonObject(statusValue, 'PREFLIGHT');
  if (status.cursor === null) return;
  const cursor = jsonObject(status.cursor, 'PREFLIGHT');
  const raw = cursor.lastSuccessfulWindowEnd;
  if (raw === null) return;
  if (typeof raw !== 'string') fail('PREFLIGHT', 'CURSOR_INVALID');
  const cursorTime = Date.parse(raw);
  if (!Number.isFinite(cursorTime)) fail('PREFLIGHT', 'CURSOR_INVALID');
  const ageMs = Date.now() - cursorTime;
  if (ageMs < -5_000) fail('PREFLIGHT', 'CURSOR_IN_FUTURE');
  // Keep one minute of orchestration margin so API recreation cannot silently
  // turn a nominally bounded incremental run into a broader window.
  if (ageMs > (windowMinutes - 1) * 60_000) {
    fail('PREFLIGHT', 'CURSOR_OUTSIDE_UAT_WINDOW');
  }
}

function assertBasePreflight(statusValue: unknown): OriginalControlState {
  const status = jsonObject(statusValue, 'PREFLIGHT');
  const configuration = jsonObject(status.configuration, 'PREFLIGHT');
  const readiness = jsonObject(status.readiness, 'PREFLIGHT');
  if (
    configuration.source !== 'API' ||
    configuration.mode !== 'test' ||
    booleanValue(readiness, 'apiGateEnabled', 'PREFLIGHT') ||
    status.activeRun !== null
  ) {
    fail('PREFLIGHT', 'BASE_CONTROL_PLANE_NOT_FAIL_CLOSED');
  }
  const original = controlState(status);
  if (original.schedule.enabled) {
    fail('PREFLIGHT', 'AUTOMATIC_SCHEDULE_MUST_BE_DISABLED');
  }
  return original;
}

async function assertBackgroundQueueIdle(settings: UatSettings): Promise<void> {
  for (const status of ['PENDING', 'RUNNING', 'RETRY_WAIT']) {
    const response = jsonObject(
      await requestJson(settings, `/jobs?status=${status}&page=1&pageSize=1`),
      'PREFLIGHT',
    );
    const pagination = jsonObject(response.pagination, 'PREFLIGHT');
    if (safeInteger(pagination, 'total', 'PREFLIGHT') !== 0) {
      fail('PREFLIGHT', 'BACKGROUND_QUEUE_NOT_IDLE');
    }
  }
}

function assertPublishedMapping(value: unknown): void {
  const mapping = jsonObject(value, 'PREFLIGHT');
  if (
    mapping.mappingVersion !==
      CLINICAL_ONE_STAGE1_UAT_MAPPING.mappingVersion ||
    mapping.fingerprint !== CLINICAL_ONE_STAGE1_UAT_MAPPING.fingerprint ||
    mapping.status !== CLINICAL_ONE_STAGE1_UAT_MAPPING.status ||
    mapping.studyId !== ZERO2_STUDY_ID ||
    mapping.mode !== 'test' ||
    !Array.isArray(mapping.activationBlockers) ||
    mapping.activationBlockers.length !== 0
  ) {
    fail('PREFLIGHT', 'PUBLISHED_V6_MAPPING_MISMATCH');
  }
}

async function patchSchedule(
  settings: UatSettings,
  schedule: OriginalControlState['schedule'],
): Promise<void> {
  await requestJson(settings, '/sync/clinical-one/schedule', {
    method: 'PATCH',
    body: schedule,
  });
}

async function patchMapping(
  settings: UatSettings,
  mappingVersion: string,
): Promise<void> {
  await requestJson(settings, '/sync/clinical-one/mapping', {
    method: 'PATCH',
    body: { mappingVersion },
  });
}

function assertUatRuntime(
  statusValue: unknown,
  approvedSubjectMode = false,
): void {
  const status = jsonObject(statusValue, 'UAT_RUNTIME');
  const configuration = jsonObject(status.configuration, 'UAT_RUNTIME');
  const schedule = jsonObject(configuration.schedule, 'UAT_RUNTIME');
  const readiness = jsonObject(status.readiness, 'UAT_RUNTIME');
  const uatAcceptance = jsonObject(
    readiness.uatAcceptance,
    'UAT_RUNTIME',
  );
  const authorizations = jsonObject(
    uatAcceptance.authorizations,
    'UAT_RUNTIME',
  );
  const executionAuthorizationValid = approvedSubjectMode
    ? authorizations.manualIncrementalTestSync === false &&
      authorizations.manualReprocessTestSync === true
    : authorizations.manualIncrementalTestSync === true &&
      authorizations.manualReprocessTestSync === false;
  if (
    configuration.source !== 'API' ||
    configuration.mode !== 'test' ||
    configuration.mappingVersion !==
      CLINICAL_ONE_STAGE1_UAT_MAPPING.mappingVersion ||
    schedule.enabled !== false ||
    readiness.runnable !== true ||
    readiness.apiGateEnabled !== true ||
    readiness.clientConfigurationReady !== true ||
    readiness.mappingStatus !== 'PUBLISHED' ||
    uatAcceptance.accepted !== true ||
    uatAcceptance.controlledUat !== true ||
    executionAuthorizationValid !== true ||
    authorizations.manualFullTestSync !== false ||
    authorizations.automaticTestSync !== false ||
    authorizations.productionSync !== false ||
    !Array.isArray(readiness.activationBlockers) ||
    readiness.activationBlockers.length !== 0 ||
    status.activeRun !== null
  ) {
    fail('UAT_RUNTIME', 'UAT_RUNTIME_NOT_READY');
  }
}

async function waitForRun(
  settings: UatSettings,
  runId: string,
): Promise<JsonObject> {
  const deadline = Date.now() + settings.timeoutSeconds * 1_000;
  while (Date.now() < deadline) {
    throwIfInterrupted();
    const run = jsonObject(
      await requestJson(settings, `/sync/clinical-one/runs/${runId}`),
      'RUN',
    );
    const job = jsonObject(run.job, 'RUN');
    const runStatus = stringValue(run, 'status', 'RUN');
    const jobStatus = stringValue(job, 'status', 'RUN');
    if (
      TERMINAL_JOB_STATUSES.has(runStatus) &&
      TERMINAL_JOB_STATUSES.has(jobStatus)
    ) {
      if (runStatus !== 'SUCCESS' || jobStatus !== 'SUCCESS') {
        fail(
          'RUN',
          safeFailureCode(run.lastErrorCode, 'SYNC_RUN_FAILED'),
        );
      }
      return run;
    }
    await delay(1_000);
  }
  fail('RUN', 'SYNC_RUN_TIMEOUT');
}

function runEvidence(runId: string, runValue: JsonObject): ClinicalOneUatRunEvidence {
  const job = jsonObject(runValue.job, 'VALIDATION');
  const errors = runValue.errors;
  if (!Array.isArray(errors)) fail('VALIDATION', 'RUN_ERRORS_INVALID');
  return {
    runReference: clinicalOneUatRunReference(runId),
    status: stringValue(runValue, 'status'),
    source: stringValue(runValue, 'source'),
    execution: stringValue(runValue, 'execution'),
    trigger: stringValue(runValue, 'trigger'),
    mappingVersion: stringValue(runValue, 'mappingVersion'),
    windowStart: stringValue(runValue, 'windowStart'),
    windowEnd: stringValue(runValue, 'windowEnd'),
    finishedAt: nullableString(runValue, 'finishedAt'),
    discoveredSubjects: safeInteger(runValue, 'discoveredSubjects'),
    processedSubjects: safeInteger(runValue, 'processedSubjects'),
    failedSubjects: safeInteger(runValue, 'failedSubjects'),
    changedSnapshots: safeInteger(runValue, 'changedSnapshots'),
    unchangedSnapshots: safeInteger(runValue, 'unchangedSnapshots'),
    jobAttemptCount: safeInteger(job, 'attemptCount'),
    errorRecordCount: errors.length,
  };
}

function auditEvidence(
  value: unknown,
  startedAt: Date,
  jobId: string,
): {
  enqueue: boolean;
  mapping: boolean;
  schedule: boolean;
} {
  if (!Array.isArray(value)) fail('VALIDATION', 'AUDIT_RESPONSE_INVALID');
  const recent = value.filter((entry) => {
    const record = jsonObject(entry);
    const createdAt = Date.parse(stringValue(record, 'createdAt'));
    return Number.isFinite(createdAt) && createdAt >= startedAt.getTime() - 1_000;
  });
  const matches = (action: string, entityId?: string) =>
    recent.some((entry) => {
      const record = jsonObject(entry);
      return (
        record.action === action &&
        (entityId === undefined || record.entityId === entityId)
      );
    });
  return {
    enqueue: matches('C1_SYNC_ENQUEUE', jobId),
    mapping: matches('C1_SYNC_MAPPING_UPDATED'),
    schedule: matches('C1_SYNC_SCHEDULE_UPDATED'),
  };
}

async function inspectBaseContainerEnvironment(
  service: string,
): Promise<boolean> {
  const id = await containerId(service, true);
  const result = await runCommand(
    'docker',
    ['inspect', '--format', '{{json .Config.Env}}', id],
    { captureStdout: true, cleanup: true },
  );
  let entries: unknown;
  try {
    entries = JSON.parse(result.stdout);
  } catch {
    return false;
  }
  if (!Array.isArray(entries)) return false;
  const environment = new Map<string, string>();
  for (const entry of entries) {
    if (typeof entry !== 'string') return false;
    const separator = entry.indexOf('=');
    if (separator < 1) continue;
    environment.set(entry.slice(0, separator), entry.slice(separator + 1));
  }
  return (
    (environment.get('CLINICAL_ONE_CLIENT_ID') ?? '') === '' &&
    (environment.get('CLINICAL_ONE_CLIENT_SECRET') ?? '') === '' &&
    environment.get('C1_API_SYNC_ENABLED') === 'false' &&
    environment.get('C1_SYNC_SCHEDULE_ENABLED') === 'false' &&
    environment.get('C1_SYNC_MAPPING_VERSION') === SAFE_BASE_MAPPING &&
    environment.get('C1_UAT_ACTIVE') !== 'true' &&
    environment.get('C1_APPROVED_SUBJECT_UAT_ACTIVE') !== 'true' &&
    (environment.get('C1_UAT_APPROVED_SUBJECT_NUMBER') ?? '') === ''
  );
}

async function cleanupRuntime(
  settings: UatSettings | null,
  original: OriginalControlState | null,
  runtimeAttempted: boolean,
  stackConfirmed: boolean,
  controlMutated: boolean,
  cleanup: ClinicalOneUatCleanupState,
): Promise<void> {
  if (!settings || !stackConfirmed) return;
  progress('Restoring the fail-closed base runtime.');
  try {
    if (runtimeAttempted) {
      await compose(
        [
          'up',
          '--detach',
          '--no-deps',
          '--force-recreate',
          'api',
          'worker',
        ],
        {
          cleanup: true,
          timeoutMs: settings.timeoutSeconds * 1_000,
        },
      );
    }
    await waitForRuntimeHealthy(settings, true);
    accessToken = '';
    await loginForCleanup(settings);

    if (controlMutated && original) {
      await patchScheduleForCleanup(settings, {
        enabled: false,
        intervalMinutes: original.schedule.intervalMinutes,
        overlapSeconds: original.schedule.overlapSeconds,
        initialLookbackMinutes: original.schedule.initialLookbackMinutes,
      });
      const current = jsonObject(
        await requestJsonForCleanup(settings, '/sync/clinical-one/status'),
        'CLEANUP',
      );
      if (current.activeRun === null) {
        await patchMappingForCleanup(settings, original.mappingVersion);
      }
    }

    const status = jsonObject(
      await requestJsonForCleanup(settings, '/sync/clinical-one/status'),
      'CLEANUP',
    );
    const restored = controlState(status);
    const readiness = jsonObject(status.readiness, 'CLEANUP');
    const [apiSafe, workerSafe] = await Promise.all([
      inspectBaseContainerEnvironment('api'),
      inspectBaseContainerEnvironment('worker'),
    ]);
    cleanup.containerCredentialsRemoved = apiSafe && workerSafe;
    cleanup.apiGateDisabled =
      apiSafe &&
      workerSafe &&
      booleanValue(readiness, 'apiGateEnabled', 'CLEANUP') === false;
    cleanup.scheduleDisabled = restored.schedule.enabled === false;
    cleanup.mappingRestored =
      original !== null && restored.mappingVersion === original.mappingVersion;
  } catch {
    // Cleanup outcomes stay false and are reported without relaying raw output.
  } finally {
    accessToken = '';
  }
}

async function requestJsonForCleanup(
  settings: UatSettings,
  path: string,
  options: { method?: string; body?: JsonObject; authenticated?: boolean } = {},
): Promise<unknown> {
  const wasInterrupted = interrupted;
  interrupted = false;
  try {
    return await requestJson(settings, path, options);
  } finally {
    interrupted = wasInterrupted;
  }
}

async function loginForCleanup(settings: UatSettings): Promise<void> {
  accessToken = '';
  const response = jsonObject(
    await requestJsonForCleanup(settings, '/auth/login', {
      method: 'POST',
      authenticated: false,
      body: { email: ADMIN_EMAIL, password: settings.adminPassword },
    }),
    'CLEANUP',
  );
  accessToken = stringValue(response, 'accessToken', 'CLEANUP');
}

function patchScheduleForCleanup(
  settings: UatSettings,
  schedule: OriginalControlState['schedule'],
): Promise<unknown> {
  return requestJsonForCleanup(settings, '/sync/clinical-one/schedule', {
    method: 'PATCH',
    body: schedule,
  });
}

function patchMappingForCleanup(
  settings: UatSettings,
  mappingVersion: string,
): Promise<unknown> {
  return requestJsonForCleanup(settings, '/sync/clinical-one/mapping', {
    method: 'PATCH',
    body: { mappingVersion },
  });
}

function restoreSensitiveEnvironment(original: {
  clientId: string | undefined;
  clientSecret: string | undefined;
  approvedSubjectUatActive: string | undefined;
  approvedSubjectNumber: string | undefined;
}): boolean {
  if (original.clientId === undefined) delete process.env.CLINICAL_ONE_CLIENT_ID;
  else process.env.CLINICAL_ONE_CLIENT_ID = original.clientId;
  if (original.clientSecret === undefined) {
    delete process.env.CLINICAL_ONE_CLIENT_SECRET;
  } else {
    process.env.CLINICAL_ONE_CLIENT_SECRET = original.clientSecret;
  }
  if (original.approvedSubjectUatActive === undefined) {
    delete process.env.C1_APPROVED_SUBJECT_UAT_ACTIVE;
  } else {
    process.env.C1_APPROVED_SUBJECT_UAT_ACTIVE =
      original.approvedSubjectUatActive;
  }
  if (original.approvedSubjectNumber === undefined) {
    delete process.env.C1_UAT_APPROVED_SUBJECT_NUMBER;
  } else {
    process.env.C1_UAT_APPROVED_SUBJECT_NUMBER =
      original.approvedSubjectNumber;
  }
  return (
    process.env.CLINICAL_ONE_CLIENT_ID === original.clientId &&
    process.env.CLINICAL_ONE_CLIENT_SECRET === original.clientSecret &&
    process.env.C1_APPROVED_SUBJECT_UAT_ACTIVE ===
      original.approvedSubjectUatActive &&
    process.env.C1_UAT_APPROVED_SUBJECT_NUMBER ===
      original.approvedSubjectNumber
  );
}

function normalizedFailure(error: unknown): { phase: string; code: string } {
  if (error instanceof ClinicalOneUatError) {
    return {
      phase: safeFailureCode(error.phase, 'UAT'),
      code: safeFailureCode(error.code, 'UAT_FAILED'),
    };
  }
  if (error instanceof ClinicalOneProbeCredentialError) {
    return { phase: 'CREDENTIALS', code: error.code };
  }
  return { phase: 'UAT', code: 'UNEXPECTED_FAILURE' };
}

async function execute(): Promise<void> {
  const cleanup: ClinicalOneUatCleanupState = {
    apiGateDisabled: false,
    scheduleDisabled: false,
    mappingRestored: false,
    containerCredentialsRemoved: false,
    processCredentialsRestored: false,
  };
  const originalSensitiveEnvironment = {
    clientId: process.env.CLINICAL_ONE_CLIENT_ID,
    clientSecret: process.env.CLINICAL_ONE_CLIENT_SECRET,
    approvedSubjectUatActive:
      process.env.C1_APPROVED_SUBJECT_UAT_ACTIVE,
    approvedSubjectNumber:
      process.env.C1_UAT_APPROVED_SUBJECT_NUMBER,
  };
  let settings: UatSettings | null = null;
  let originalControl: OriginalControlState | null = null;
  let runtimeAttempted = false;
  let stackConfirmed = false;
  let controlMutated = false;
  let reportInput: ClinicalOneUatReportInput | null = null;
  let approvedSubjectReportInput:
    | ClinicalOneApprovedSubjectUatReportInput
    | null = null;
  let cursorBefore: CursorCheckpoint | null = null;
  let failure: unknown = null;
  let reportPath: string | null = null;

  try {
    if (
      APPROVED_SUBJECT_UAT_MODE_RAW &&
      !['false', 'true'].includes(APPROVED_SUBJECT_UAT_MODE_RAW)
    ) {
      fail('PREFLIGHT', 'APPROVED_SUBJECT_UAT_FLAG_INVALID');
    }
    const approvedSubjectNumber =
      process.env.C1_UAT_APPROVED_SUBJECT_NUMBER?.trim() ?? '';
    if (APPROVED_SUBJECT_UAT_MODE) {
      if (!SUBJECT_NUMBER_PATTERN.test(approvedSubjectNumber)) {
        fail('PREFLIGHT', 'APPROVED_SUBJECT_UAT_CONFIGURATION_INVALID');
      }
    } else if (approvedSubjectNumber) {
      fail('PREFLIGHT', 'APPROVED_SUBJECT_SELECTOR_NOT_ALLOWED');
    }
    if (process.env.C1_UAT_ACKNOWLEDGE !== UAT_ACKNOWLEDGEMENT) {
      fail('PREFLIGHT', 'EXPLICIT_UAT_ACKNOWLEDGEMENT_REQUIRED');
    }
    reportPath = configuredReportPath();
    if (reportPath && existsSync(reportPath)) {
      fail('PREFLIGHT', 'UAT_REPORT_ALREADY_EXISTS');
    }
    if (
      !existsSync(ENV_PATH) ||
      !existsSync(BASE_COMPOSE_PATH) ||
      !existsSync(UAT_COMPOSE_PATH)
    ) {
      fail('PREFLIGHT', 'UAT_PROJECT_FILES_MISSING');
    }
    settings = assertSafeBaseEnvironment(
      parseEnv(await readFile(ENV_PATH, 'utf8')),
    );
    const credentialSource = await installClinicalOneProbeCredentials(
      process.env,
      { repositoryRoot: PROJECT_ROOT },
    );
    if (credentialSource !== 'EXTERNAL_JSON') {
      fail('CREDENTIALS', 'EXTERNAL_CREDENTIAL_FILE_REQUIRED');
    }

    progress('Checking the existing local fail-closed stack.');
    await requireExistingHealthyStack();
    stackConfirmed = true;
    // A source archive can be overlaid while healthy containers still run an
    // older image. Refresh only API and worker with the base fail-closed
    // environment before asking them to validate the published UAT mapping.
    runtimeAttempted = true;
    await refreshFailClosedRuntime(settings);
    await login(settings);
    const preflightStatus = await requestJson(
      settings,
      '/sync/clinical-one/status',
    );
    originalControl = assertBasePreflight(preflightStatus);
    cursorBefore = cursorCheckpoint(preflightStatus, 'PREFLIGHT');
    if (APPROVED_SUBJECT_UAT_MODE) {
      assertCursorLeaseIdle(preflightStatus);
    } else {
      assertCursorWithinWindow(preflightStatus, settings.windowMinutes);
    }
    await assertBackgroundQueueIdle(settings);
    await assertPublishedMapping(
      await requestJson(
        settings,
        `/sync/clinical-one/mappings/${CLINICAL_ONE_STAGE1_UAT_MAPPING.mappingVersion}`,
      ),
    );
    const dashboardBefore = dashboardSummary(
      await requestJson(settings, '/dashboard/summary'),
    );

    const uatStartedAt = new Date();
    progress('Selecting published v6 with automatic scheduling disabled.');
    await patchSchedule(settings, {
      enabled: false,
      intervalMinutes: originalControl.schedule.intervalMinutes,
      overlapSeconds: 0,
      initialLookbackMinutes: settings.windowMinutes,
    });
    controlMutated = true;
    await patchMapping(
      settings,
      CLINICAL_ONE_STAGE1_UAT_MAPPING.mappingVersion,
    );

    progress('Starting the temporary API-enabled UAT runtime.');
    runtimeAttempted = true;
    await compose(
      [
        'up',
        '--detach',
        '--build',
        '--no-deps',
        '--force-recreate',
        'api',
        'worker',
      ],
      {
        uat: true,
        timeoutMs: settings.timeoutSeconds * 1_000,
      },
    );
    await waitForRuntimeHealthy(settings);
    await login(settings);
    const readyStatus = await requestJson(
      settings,
      '/sync/clinical-one/status',
    );
    assertUatRuntime(readyStatus, APPROVED_SUBJECT_UAT_MODE);
    if (APPROVED_SUBJECT_UAT_MODE) {
      assertCursorLeaseIdle(readyStatus);
    } else {
      assertCursorWithinWindow(readyStatus, settings.windowMinutes);
    }
    await assertBackgroundQueueIdle(settings);

    progress(
      APPROVED_SUBJECT_UAT_MODE
        ? 'Running one bounded manual approved-subject reprocess.'
        : 'Running one bounded manual incremental synchronization.',
    );
    const reprocessWindowEnd = new Date(
      Math.floor(Date.now() / 1_000) * 1_000,
    );
    const reprocessWindowStart = new Date(
      reprocessWindowEnd.getTime() - 60_000,
    );
    const trigger = jsonObject(
      await requestJson(settings, '/sync/clinical-one/runs', {
        method: 'POST',
        body: APPROVED_SUBJECT_UAT_MODE
          ? {
              execution: 'REPROCESS',
              windowStart: reprocessWindowStart.toISOString(),
              windowEnd: reprocessWindowEnd.toISOString(),
            }
          : { execution: 'INCREMENTAL' },
      }),
      'RUN',
    );
    const triggerJob = jsonObject(trigger.job, 'RUN');
    const triggerRun = jsonObject(trigger.run, 'RUN');
    const jobId = stringValue(triggerJob, 'id', 'RUN');
    const runId = stringValue(triggerRun, 'id', 'RUN');
    const completedRun = await waitForRun(settings, runId);
    const evidence = runEvidence(runId, completedRun);
    const afterStatus = jsonObject(
      await requestJson(settings, '/sync/clinical-one/status'),
    );
    const cursorAfter = cursorCheckpoint(afterStatus);
    const cursor =
      afterStatus.cursor === null ? null : jsonObject(afterStatus.cursor);
    const cursorCommitted =
      cursor !== null &&
      cursor.lastSuccessfulRunId === runId &&
      cursor.lastSuccessfulWindowEnd === evidence.windowEnd;
    const dashboardAfter = dashboardSummary(
      await requestJson(settings, '/dashboard/summary'),
    );
    const audits = auditEvidence(
      await requestJson(settings, '/audit?take=100'),
      uatStartedAt,
      jobId,
    );
    if (APPROVED_SUBJECT_UAT_MODE) {
      approvedSubjectReportInput = {
        maximumWindowMinutes: settings.windowMinutes,
        mappingVerified: true,
        runtimeReady: true,
        scheduleDisabledDuringRun: true,
        approvedSubjectSelected: true,
        cursorUnchanged:
          cursorBefore !== null &&
          cursorCheckpointsEqual(cursorBefore, cursorAfter),
        enqueueAuditRecorded: audits.enqueue,
        mappingAuditRecorded: audits.mapping,
        scheduleAuditRecorded: audits.schedule,
        run: evidence,
        dashboardBefore,
        dashboardAfter,
        cleanup,
      };
    } else {
      reportInput = {
        maximumWindowMinutes: settings.windowMinutes,
        mappingVerified: true,
        runtimeReady: true,
        scheduleDisabledDuringRun: true,
        cursorCommitted,
        enqueueAuditRecorded: audits.enqueue,
        mappingAuditRecorded: audits.mapping,
        scheduleAuditRecorded: audits.schedule,
        run: evidence,
        dashboardBefore,
        dashboardAfter,
        cleanup,
      };
    }
  } catch (error) {
    failure = error;
  } finally {
    await cleanupRuntime(
      settings,
      originalControl,
      runtimeAttempted,
      stackConfirmed,
      controlMutated,
      cleanup,
    );
    cleanup.processCredentialsRestored =
      restoreSensitiveEnvironment(originalSensitiveEnvironment);
  }

  const report = APPROVED_SUBJECT_UAT_MODE
    ? failure === null && approvedSubjectReportInput
      ? buildClinicalOneApprovedSubjectUatReport({
          ...approvedSubjectReportInput,
          cleanup,
        })
      : buildFailedClinicalOneApprovedSubjectUatReport({
          ...normalizedFailure(failure),
          cleanup,
        })
    : failure === null && reportInput
      ? buildClinicalOneUatReport({ ...reportInput, cleanup })
      : buildFailedClinicalOneUatReport({
          ...normalizedFailure(failure),
          cleanup,
        });
  const serializedReport = `${JSON.stringify(report, null, 2)}\n`;
  let reportWritten = reportPath === null;
  if (reportPath) {
    try {
      await mkdir(dirname(reportPath), { recursive: true, mode: 0o700 });
      await writeFile(reportPath, serializedReport, {
        encoding: 'utf8',
        flag: 'wx',
        mode: 0o600,
      });
      reportWritten = true;
      progress(
        `Sanitized report written to ${relative(PROJECT_ROOT, reportPath)}.`,
      );
    } catch {
      progress('Sanitized report could not be written (UAT_REPORT_WRITE_FAILED).');
    }
  }
  process.stdout.write(serializedReport);
  if (!reportWritten) {
    process.exitCode = 2;
  } else if (report.overall === 'PASS') {
    process.exitCode = 0;
  } else if (
    !APPROVED_SUBJECT_UAT_MODE &&
    report.overall === 'INCOMPLETE_NO_SUBJECTS'
  ) {
    process.exitCode = 3;
  } else {
    process.exitCode = 2;
  }
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    interrupted = true;
    progress('Interrupt received; cleanup is starting.');
    activeChild?.kill('SIGTERM');
  });
}

void execute();
