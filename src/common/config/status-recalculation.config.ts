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

export function statusRecalculationEnabled(environment = process.env): boolean {
  const raw = environment.STATUS_RECALC_ENABLED?.trim().toLowerCase();
  if (!raw) return true;
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  throw new Error('STATUS_RECALC_ENABLED must be true or false');
}

export const getStatusRecalculationHour = (environment = process.env) =>
  integerSetting('STATUS_RECALC_LOCAL_HOUR', 0, 0, 23, environment);

export const getStatusRecalculationBatchSize = (environment = process.env) =>
  integerSetting('STATUS_RECALC_BATCH_SIZE', 100, 1, 1000, environment);

export const getStatusRecalculationConcurrency = (environment = process.env) =>
  integerSetting('STATUS_RECALC_CONCURRENCY', 4, 1, 16, environment);

export function getStatusRecalculationTimeZone(environment = process.env): string {
  const timeZone = environment.STATUS_RECALC_TIME_ZONE?.trim() || 'Australia/Sydney';
  try {
    new Intl.DateTimeFormat('en-AU', { timeZone }).format(new Date());
  } catch {
    throw new Error('STATUS_RECALC_TIME_ZONE must be a valid IANA time zone');
  }
  return timeZone;
}

export function statusRecalculationSlot(
  now = new Date(),
  environment = process.env,
): { due: boolean; dateKey: string } {
  const parts = new Intl.DateTimeFormat('en-AU', {
    timeZone: getStatusRecalculationTimeZone(environment),
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((item) => item.type === type)?.value ?? '';
  return {
    due: Number(part('hour')) >= getStatusRecalculationHour(environment),
    dateKey: `${part('year')}-${part('month')}-${part('day')}`,
  };
}
