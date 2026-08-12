import type { ApiC1Status } from './new-ui-types';

export const CLINICAL_ONE_SCHEDULE_INTERVALS = [10, 30, 60] as const;

export type ClinicalOneRuntimeState =
  | 'UNAVAILABLE'
  | 'READY'
  | 'SAFELY_DISABLED'
  | 'BLOCKED';

function readinessCodes(status?: ApiC1Status | null): Set<string> {
  const readiness = status?.readiness;
  return new Set([
    ...(readiness?.activationBlockers ?? []),
    ...(readiness?.reasons ?? []),
    ...(readiness?.codes ?? []),
  ]);
}

export function clinicalOneAwaitingCredentials(
  status?: ApiC1Status | null,
): boolean {
  if (!status || status.readiness?.runnable) return false;
  return (
    status.readiness?.credentialsConfigured === false &&
    readinessCodes(status).has('CREDENTIALS_NOT_CONFIGURED')
  );
}

/** Separates intentional standby from a broken runtime for status display only. */
export function clinicalOneRuntimeState(
  status?: ApiC1Status | null,
): ClinicalOneRuntimeState {
  if (!status) return 'UNAVAILABLE';
  if (status.readiness?.runnable ?? status.readiness?.ready ?? false) {
    return 'READY';
  }

  const source = status.configuration?.source ?? status.source;
  const schedule = status.configuration?.schedule ?? status.schedule;
  const codes = readinessCodes(status);
  const intentionallyFailClosed =
    source === 'API' &&
    status.readiness?.apiGateEnabled === false &&
    schedule?.enabled !== true &&
    codes.has('API_SOURCE_NOT_ENABLED') &&
    !codes.has('API_GATE_CONFIGURATION_INVALID') &&
    !status.activeRun;

  return intentionallyFailClosed ? 'SAFELY_DISABLED' : 'BLOCKED';
}
