import { ClinicalOneSyncSource } from '@prisma/client';
import { getJobStaleAfterSeconds } from './job.config';
import {
  CLINICAL_ONE_MODES,
  ClinicalOneMode,
} from '../../clinical-one/clinical-one.types';
import { isClinicalOneScheduleInterval } from './clinical-one-schedule.constants';
import {
  isCustomerDeploymentProfile,
  ZERO2_CUSTOMER_MAPPING_VERSION,
} from './deployment-profile.config';

const ZERO2_STUDY_ID = '6CB2D67E502542918EEE047B62361193';
const ZERO2_DRAFT_MAPPING_VERSION = 'zero2-test-stage1-1.0.0.37-v1';
const ZERO2_FULL_SYNC_START_UTC = '2023-01-01T00:00:00.000Z';
const ORACLE_ID_PATTERN = /^[A-F0-9]{32}$/;
const MAPPING_VERSION_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/;
const CANONICAL_UTC_TIMESTAMP_PATTERN =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

export interface ClinicalOneControlPlaneDefaults {
  studyId: string;
  mode: ClinicalOneMode;
  source: ClinicalOneSyncSource;
  mappingVersion: string;
  scheduleEnabled: boolean;
  intervalMinutes: number;
  overlapSeconds: number;
  initialLookbackMinutes: number;
  maximumWindowMinutes: number;
  fullSyncStartUtc: Date;
  fullSyncWindowMinutes: number;
}

function integer(
  environment: NodeJS.ProcessEnv,
  name: string,
  fallback: number,
  minimum: number,
  maximum: number,
): number {
  const raw = environment[name]?.trim();
  const value = raw ? Number(raw) : fallback;
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) {
    throw new Error(`${name} must be an integer from ${minimum} to ${maximum}`);
  }
  return value;
}

function boolean(
  environment: NodeJS.ProcessEnv,
  name: string,
  fallback: boolean,
): boolean {
  const raw = environment[name]?.trim().toLowerCase();
  if (!raw) return fallback;
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  throw new Error(`${name} must be true or false`);
}

function canonicalUtcTimestamp(
  environment: NodeJS.ProcessEnv,
  name: string,
  fallback: string,
): Date {
  const raw = environment[name]?.trim() || fallback;
  const value = new Date(raw);
  if (
    !CANONICAL_UTC_TIMESTAMP_PATTERN.test(raw) ||
    Number.isNaN(value.getTime()) ||
    value.toISOString() !== raw
  ) {
    throw new Error(`${name} must be a canonical UTC timestamp`);
  }
  return value;
}

export function getClinicalOneControlPlaneDefaults(
  environment: NodeJS.ProcessEnv = process.env,
): ClinicalOneControlPlaneDefaults {
  const studyId =
    environment.C1_SYNC_STUDY_ID?.trim() ||
    environment.CLINICAL_ONE_STUDY_ID?.trim() ||
    ZERO2_STUDY_ID;
  if (!ORACLE_ID_PATTERN.test(studyId)) {
    throw new Error(
      'C1_SYNC_STUDY_ID must be a 32-character uppercase hexadecimal ID',
    );
  }

  const mode = (environment.C1_SYNC_MODE?.trim() ||
    environment.CLINICAL_ONE_MODE?.trim() ||
    'test') as ClinicalOneMode;
  if (!CLINICAL_ONE_MODES.includes(mode)) {
    throw new Error('C1_SYNC_MODE must be active, test, or training');
  }

  const sourceRaw =
    environment.C1_SYNC_SOURCE?.trim().toUpperCase() ||
    (environment.NODE_ENV === 'production' ? 'API' : 'FIXTURE');
  if (!Object.values(ClinicalOneSyncSource).includes(sourceRaw as ClinicalOneSyncSource)) {
    throw new Error('C1_SYNC_SOURCE must be FIXTURE or API');
  }
  const source = sourceRaw as ClinicalOneSyncSource;
  const mappingVersion =
    environment.C1_SYNC_MAPPING_VERSION?.trim() ||
    (source === ClinicalOneSyncSource.FIXTURE
      ? 'fixture-v1'
      : isCustomerDeploymentProfile(environment)
        ? ZERO2_CUSTOMER_MAPPING_VERSION
        : ZERO2_DRAFT_MAPPING_VERSION);
  if (!MAPPING_VERSION_PATTERN.test(mappingVersion)) {
    throw new Error('C1_SYNC_MAPPING_VERSION is invalid');
  }

  const intervalMinutes = integer(
    environment,
    'C1_SYNC_INTERVAL_MINUTES',
    60,
    10,
    60,
  );
  if (!isClinicalOneScheduleInterval(intervalMinutes)) {
    throw new Error('C1_SYNC_INTERVAL_MINUTES must be 10, 30, or 60');
  }

  return {
    studyId,
    mode,
    source,
    mappingVersion,
    scheduleEnabled: boolean(
      environment,
      'C1_SYNC_SCHEDULE_ENABLED',
      false,
    ),
    intervalMinutes,
    overlapSeconds: integer(
      environment,
      'C1_SYNC_OVERLAP_SECONDS',
      60,
      0,
      600,
    ),
    initialLookbackMinutes: integer(
      environment,
      'C1_SYNC_INITIAL_LOOKBACK_MINUTES',
      60,
      1,
      44_640,
    ),
    maximumWindowMinutes: integer(
      environment,
      'C1_SYNC_MAX_WINDOW_MINUTES',
      44_640,
      1,
      525_600,
    ),
    fullSyncStartUtc: canonicalUtcTimestamp(
      environment,
      'C1_SYNC_FULL_START_UTC',
      ZERO2_FULL_SYNC_START_UTC,
    ),
    fullSyncWindowMinutes: integer(
      environment,
      'C1_SYNC_FULL_WINDOW_MINUTES',
      44_640,
      1,
      44_640,
    ),
  };
}

export function getClinicalOneSchedulerPollMs(
  environment: NodeJS.ProcessEnv = process.env,
): number {
  return integer(environment, 'C1_SYNC_SCHEDULER_POLL_MS', 15_000, 1_000, 60_000);
}

export function getClinicalOneSyncLeaseSeconds(
  environment: NodeJS.ProcessEnv = process.env,
): number {
  const raw = environment.C1_SYNC_LEASE_SECONDS?.trim();
  const seconds = raw ? Number(raw) : 300;
  if (!Number.isSafeInteger(seconds) || seconds < 60 || seconds > 3_600) {
    throw new Error('C1_SYNC_LEASE_SECONDS must be an integer from 60 to 3600');
  }
  return seconds;
}

export function getClinicalOneSyncHeartbeatMs(
  environment: NodeJS.ProcessEnv = process.env,
): number {
  const expiryMs = Math.min(
    getClinicalOneSyncLeaseSeconds(environment) * 1_000,
    getJobStaleAfterSeconds(environment) * 1_000,
  );
  const safeDefault = Math.min(30_000, Math.floor(expiryMs / 3));
  const raw = environment.C1_SYNC_HEARTBEAT_MS?.trim();
  const milliseconds = raw ? Number(raw) : safeDefault;
  if (
    !Number.isSafeInteger(milliseconds) ||
    milliseconds < 1_000 ||
    milliseconds > 60_000 ||
    milliseconds * 2 >= expiryMs
  ) {
    throw new Error(
      'C1_SYNC_HEARTBEAT_MS must be an integer from 1000 to 60000 and less than half of both sync lease timeouts',
    );
  }
  return milliseconds;
}
