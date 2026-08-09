import type { ApiC1Run, ApiC1Status } from './new-ui-types';

export const CLINICAL_ONE_SCHEDULE_INTERVALS = [10, 30, 60] as const;

export type ClinicalOneAction =
  | 'MANUAL_INCREMENTAL'
  | 'MANUAL_FULL'
  | 'MANUAL_REPROCESS'
  | 'AUTOMATIC_SCHEDULE'
  | 'PRODUCTION';

export type ClinicalOneActionCapability = {
  allowed: boolean;
  reason: string | null;
};

export type ClinicalOneRuntimeState =
  | 'UNAVAILABLE'
  | 'READY'
  | 'SAFELY_DISABLED'
  | 'BLOCKED';

export type ClinicalOneActionCapabilities = Record<
  ClinicalOneAction,
  ClinicalOneActionCapability
>;

function blocked(reason: string): ClinicalOneActionCapability {
  return { allowed: false, reason };
}

function allowed(): ClinicalOneActionCapability {
  return { allowed: true, reason: null };
}

function readinessCodes(status?: ApiC1Status | null): Set<string> {
  const readiness = status?.readiness;
  return new Set([
    ...(readiness?.activationBlockers ?? []),
    ...(readiness?.reasons ?? []),
    ...(readiness?.codes ?? []),
  ]);
}

/**
 * Separates an intentionally fail-closed local runtime from a broken runtime.
 * Actions remain blocked in both cases; this function only controls honest UI
 * presentation. A malformed API-gate configuration is never treated as safe
 * standby.
 */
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

function baseReadinessReason(status?: ApiC1Status | null): string | null {
  if (!status) return 'Clinical One status has not been loaded.';
  const readiness = status.readiness;
  if (readiness?.runnable ?? readiness?.ready ?? false) return null;
  const reason = [
    ...(readiness?.activationBlockers ?? []),
    ...(readiness?.reasons ?? []),
    ...(readiness?.codes ?? []),
  ][0];
  return reason
    ? `Clinical One is not ready (${reason}).`
    : 'Clinical One is not ready.';
}

export function clinicalOneActionCapabilities(
  status?: ApiC1Status | null,
): ClinicalOneActionCapabilities {
  const baseReason = baseReadinessReason(status);
  if (baseReason) {
    const capability = blocked(baseReason);
    return {
      MANUAL_INCREMENTAL: capability,
      MANUAL_FULL: capability,
      MANUAL_REPROCESS: capability,
      AUTOMATIC_SCHEDULE: capability,
      PRODUCTION: capability,
    };
  }

  const source = status?.configuration?.source ?? status?.source;
  if (source === 'FIXTURE') {
    return {
      MANUAL_INCREMENTAL: allowed(),
      MANUAL_FULL: allowed(),
      MANUAL_REPROCESS: allowed(),
      AUTOMATIC_SCHEDULE: allowed(),
      PRODUCTION: blocked('Production Clinical One sync is not applicable to the fixture source.'),
    };
  }
  if (source !== 'API') {
    const capability = blocked('Clinical One source is missing or unsupported.');
    return {
      MANUAL_INCREMENTAL: capability,
      MANUAL_FULL: capability,
      MANUAL_REPROCESS: capability,
      AUTOMATIC_SCHEDULE: capability,
      PRODUCTION: capability,
    };
  }

  const authorizations =
    status?.readiness?.uatAcceptance?.authorizations;
  const capability = (approved: boolean | undefined, reason: string) =>
    approved ? allowed() : blocked(reason);

  return {
    MANUAL_INCREMENTAL: capability(
      authorizations?.manualIncrementalTestSync,
      'Manual incremental TEST sync has not been accepted.',
    ),
    MANUAL_FULL: capability(
      authorizations?.manualFullTestSync,
      'Manual full TEST sync has not been accepted.',
    ),
    MANUAL_REPROCESS: capability(
      authorizations?.manualReprocessTestSync,
      'Manual reprocess TEST sync has not been accepted.',
    ),
    AUTOMATIC_SCHEDULE: capability(
      authorizations?.automaticTestSync,
      'Automatic TEST sync has not been approved.',
    ),
    PRODUCTION: capability(
      authorizations?.productionSync,
      'Production Clinical One sync has not been approved.',
    ),
  };
}

export function clinicalOneRetryCapability(
  status: ApiC1Status | null | undefined,
  run: ApiC1Run,
): ClinicalOneActionCapability {
  const capabilities = clinicalOneActionCapabilities(status);
  if (run.trigger === 'SCHEDULED') return capabilities.AUTOMATIC_SCHEDULE;
  if (run.execution === 'FULL') return capabilities.MANUAL_FULL;
  if (run.execution === 'REPROCESS') return capabilities.MANUAL_REPROCESS;
  return capabilities.MANUAL_INCREMENTAL;
}
