import {
  ClinicalOnePrivacyTransform,
  ClinicalOneSyncExecution,
  ClinicalOneSyncSource,
  Prisma,
  ValueType,
} from '@prisma/client';
import { ClinicalOneConfigError } from './clinical-one.errors';
import { CLINICAL_ONE_MODES, ClinicalOneMode } from './clinical-one.types';

const ORACLE_ID_PATTERN = /^[A-F0-9]{32}$/;
const MAPPING_VERSION_PATTERN = /^[A-Za-z0-9._:-]{1,200}$/;
const FIELD_KEY_PATTERN = /^[a-z0-9][a-z0-9_.-]{0,127}$/;

export type ClinicalOneSyncTrigger = 'MANUAL' | 'SCHEDULED';

export interface ClinicalOneSyncJobPayload {
  studyId: string;
  mode: ClinicalOneMode;
  source: ClinicalOneSyncSource;
  execution: ClinicalOneSyncExecution;
  trigger: ClinicalOneSyncTrigger;
  mappingVersion: string;
  windowStart: string;
  windowEnd: string;
}

export interface ClinicalOneSnapshotObservationInput {
  fieldKey: string;
  sourceEventId?: string | null;
  sourceEventInstance?: number | null;
  sourceFormId?: string | null;
  sourceFormSectionId?: string | null;
  sourceItemId?: string | null;
  repeatFormNumber?: number | null;
  repeatSequenceNumber?: number | null;
  valueType: ValueType;
  isPresent: boolean;
  privacyTransform: ClinicalOnePrivacyTransform;
  valueText?: string | null;
  valueDate?: Date | null;
  valueNumber?: number | null;
  valueBoolean?: boolean | null;
  verifiedStatus?: string | null;
  operationType?: string | null;
  sourceUpdatedAt?: Date | null;
}

export interface ClinicalOneSubjectSnapshotInput {
  c1SubjectId: string;
  subjectNumber: string;
  screeningNumber?: string | null;
  c1SiteId?: string | null;
  studyVersion: string;
  subjectState: string;
  subjectStateDate?: Date | null;
  sourceUpdatedAt?: Date | null;
  observations: ClinicalOneSnapshotObservationInput[];
}

export interface ClinicalOneSyncSourceAdapter {
  readonly source: ClinicalOneSyncSource;
  beginJob?(payload: ClinicalOneSyncJobPayload): Promise<void> | void;
  endJob?(): Promise<void> | void;
  discoverSubjectIds(payload: ClinicalOneSyncJobPayload): Promise<string[]>;
  loadSubjectSnapshot(
    payload: ClinicalOneSyncJobPayload,
    c1SubjectId: string,
  ): Promise<ClinicalOneSubjectSnapshotInput>;
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new ClinicalOneConfigError('Clinical One sync job payload is invalid');
  }
  return value as Record<string, unknown>;
}

function requiredString(source: Record<string, unknown>, key: string): string {
  const value = source[key];
  if (typeof value !== 'string' || value.length === 0) {
    throw new ClinicalOneConfigError('Clinical One sync job payload is invalid');
  }
  return value;
}

export function parseClinicalOneSyncJobPayload(value: unknown): ClinicalOneSyncJobPayload {
  const source = record(value);
  const studyId = requiredString(source, 'studyId');
  const mode = requiredString(source, 'mode') as ClinicalOneMode;
  const syncSource = requiredString(source, 'source') as ClinicalOneSyncSource;
  const execution = (source.execution === undefined
    ? ClinicalOneSyncExecution.INCREMENTAL
    : source.execution) as ClinicalOneSyncExecution;
  const trigger = requiredString(source, 'trigger') as ClinicalOneSyncTrigger;
  const mappingVersion = requiredString(source, 'mappingVersion');
  const windowStart = requiredString(source, 'windowStart');
  const windowEnd = requiredString(source, 'windowEnd');
  const startDate = new Date(windowStart);
  const endDate = new Date(windowEnd);

  if (
    !ORACLE_ID_PATTERN.test(studyId) ||
    !CLINICAL_ONE_MODES.includes(mode) ||
    !Object.values(ClinicalOneSyncSource).includes(syncSource) ||
    !Object.values(ClinicalOneSyncExecution).includes(execution) ||
    !['MANUAL', 'SCHEDULED'].includes(trigger) ||
    !MAPPING_VERSION_PATTERN.test(mappingVersion) ||
    Number.isNaN(startDate.getTime()) ||
    Number.isNaN(endDate.getTime()) ||
    endDate < startDate
  ) {
    throw new ClinicalOneConfigError('Clinical One sync job payload is invalid');
  }

  return {
    studyId,
    mode,
    source: syncSource,
    execution,
    trigger,
    mappingVersion,
    windowStart: startDate.toISOString(),
    windowEnd: endDate.toISOString(),
  };
}

export function clinicalOneSyncPayloadJson(
  payload: ClinicalOneSyncJobPayload,
): Prisma.InputJsonObject {
  return {
    studyId: payload.studyId,
    mode: payload.mode,
    source: payload.source,
    execution: payload.execution,
    trigger: payload.trigger,
    mappingVersion: payload.mappingVersion,
    windowStart: payload.windowStart,
    windowEnd: payload.windowEnd,
  };
}

export function assertOracleId(value: unknown, name: string): asserts value is string | null | undefined {
  if (
    value !== null &&
    value !== undefined &&
    (typeof value !== 'string' || !ORACLE_ID_PATTERN.test(value))
  ) {
    throw new ClinicalOneConfigError(`${name} is not a valid Clinical One ID`);
  }
}

export function assertFieldKey(value: string): void {
  if (!FIELD_KEY_PATTERN.test(value)) {
    throw new ClinicalOneConfigError('Clinical One mapped field key is invalid');
  }
}
