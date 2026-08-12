function integerSetting(
  name: string,
  fallback: number,
  minimum: number,
  maximum: number,
  environment = process.env,
): number {
  const raw = environment[name]?.trim();
  if (!raw) return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < minimum || value > maximum) {
    throw new Error(`${name} must be an integer between ${minimum} and ${maximum}`);
  }
  return value;
}

export const getWorkerPollMs = (environment = process.env) =>
  integerSetting('WORKER_POLL_MS', 1000, 250, 60_000, environment);

export const getWorkerHeartbeatMs = (environment = process.env) =>
  integerSetting('WORKER_HEARTBEAT_MS', 5000, 1000, 60_000, environment);

export const getWorkerHealthStaleAfterSeconds = (environment = process.env) =>
  integerSetting(
    'WORKER_HEALTH_STALE_AFTER_SECONDS',
    20,
    5,
    300,
    environment,
  );

export function getWorkerInstanceId(
  environment = process.env,
  fallback = '',
): string {
  const instanceId = environment.WORKER_INSTANCE_ID?.trim() || fallback.trim();
  if (!instanceId) return '';
  if (Buffer.byteLength(instanceId, 'utf8') > 200) {
    throw new Error('WORKER_INSTANCE_ID must be at most 200 UTF-8 bytes');
  }
  return instanceId;
}

export function validateWorkerHealthTiming(environment = process.env) {
  const heartbeatMs = getWorkerHeartbeatMs(environment);
  const staleAfterSeconds = getWorkerHealthStaleAfterSeconds(environment);
  if (staleAfterSeconds * 1000 < heartbeatMs * 2) {
    throw new Error(
      'WORKER_HEALTH_STALE_AFTER_SECONDS must be at least twice WORKER_HEARTBEAT_MS',
    );
  }
  return { heartbeatMs, staleAfterSeconds };
}

export const getJobStaleAfterSeconds = (environment = process.env) =>
  integerSetting('JOB_STALE_AFTER_SECONDS', 300, 30, 86_400, environment);

export const getJobMaxAttempts = (environment = process.env) =>
  integerSetting('JOB_MAX_ATTEMPTS', 3, 1, 10, environment);

export const getJobRetryDelaySeconds = (environment = process.env) =>
  integerSetting('JOB_RETRY_DELAY_SECONDS', 10, 1, 3600, environment);

export const getImportTransactionTimeoutMs = (environment = process.env) =>
  integerSetting(
    'IMPORT_TRANSACTION_TIMEOUT_MS',
    10 * 60 * 1000,
    30_000,
    60 * 60 * 1000,
    environment,
  );
