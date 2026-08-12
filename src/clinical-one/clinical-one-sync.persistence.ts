import { createHash } from 'crypto';
import { Injectable } from '@nestjs/common';
import {
  BackgroundJob,
  ClinicalOnePrivacyTransform,
  ClinicalOneSyncErrorPhase,
  ClinicalOneSyncExecution,
  JobStatus,
  ValueType,
} from '@prisma/client';
import { getClinicalOneSyncLeaseSeconds } from '../common/config/clinical-one-sync.config';
import { PrismaService } from '../prisma.service';
import { ClinicalOneConfigError, ClinicalOneSyncError } from './clinical-one.errors';
import {
  assertFieldKey,
  assertOracleId,
  ClinicalOneSnapshotObservationInput,
  ClinicalOneSubjectSnapshotInput,
  ClinicalOneSyncJobPayload,
} from './clinical-one-sync.types';
import {
  clinicalOneSensitiveObservationValueType,
  isClinicalOneSensitiveObservationKey,
} from './clinical-one-sensitive-source-fields';

const FORBIDDEN_FIELD_TOKENS = ['date_of_birth', 'dob', 'gender'];
const PRESENCE_ONLY_FIELD_TOKENS = ['oncologist', 'email', 'postcode', 'patient_state'];

type PreparedObservation = {
  sourceKey: string;
  fieldKey: string;
  sourceEventId: string | null;
  sourceEventInstance: number | null;
  sourceFormId: string | null;
  sourceFormSectionId: string | null;
  sourceItemId: string | null;
  repeatFormNumber: number | null;
  repeatSequenceNumber: number | null;
  valueType: ValueType;
  isPresent: boolean;
  privacyTransform: ClinicalOnePrivacyTransform;
  valueText: string | null;
  valueDate: Date | null;
  valueNumber: number | null;
  valueBoolean: boolean | null;
  verifiedStatus: string | null;
  operationType: string | null;
  sourceUpdatedAt: Date | null;
};

export interface ClinicalOneSyncRunCounters {
  discovered: number;
  processed: number;
  failed: number;
  changed: number;
  unchanged: number;
}

export interface ClinicalOneSyncRunContext {
  runId: string;
  cursorId: string;
  cursorBefore: Date | null;
  alreadyCovered: boolean;
}

function hash(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value), 'utf8').digest('hex');
}

function subjectReference(c1SubjectId: string): string {
  return createHash('sha256').update(c1SubjectId, 'utf8').digest('hex');
}

function validDate(value: Date | null | undefined): boolean {
  return value === null || value === undefined || !Number.isNaN(value.getTime());
}

function safeString(value: string | null | undefined, maximum: number): boolean {
  return value === null || value === undefined || Buffer.byteLength(value, 'utf8') <= maximum;
}

@Injectable()
export class ClinicalOneSyncPersistenceService {
  constructor(private readonly prisma: PrismaService) {}

  async startRun(
    job: BackgroundJob,
    payload: ClinicalOneSyncJobPayload,
    now = new Date(),
  ): Promise<ClinicalOneSyncRunContext> {
    const run = await this.prisma.clinicalOneSyncRun.findUnique({
      where: { jobId: job.id },
    });
    if (!run) throw new ClinicalOneSyncError('RUN_NOT_FOUND');
    if (
      run.studyId !== payload.studyId ||
      run.mode !== payload.mode ||
      run.source !== payload.source ||
      run.execution !== payload.execution ||
      run.trigger !== payload.trigger ||
      run.mappingVersion !== payload.mappingVersion ||
      run.windowStart.getTime() !== new Date(payload.windowStart).getTime() ||
      run.windowEnd.getTime() !== new Date(payload.windowEnd).getTime()
    ) {
      throw new ClinicalOneSyncError('RUN_PAYLOAD_MISMATCH');
    }

    const cursor = await this.prisma.clinicalOneSyncCursor.upsert({
      where: { studyId_mode: { studyId: payload.studyId, mode: payload.mode } },
      update: {},
      create: { studyId: payload.studyId, mode: payload.mode },
    });
    const leaseExpiresAt = new Date(
      now.getTime() + getClinicalOneSyncLeaseSeconds() * 1_000,
    );
    const acquired = await this.prisma.clinicalOneSyncCursor.updateMany({
      where: {
        id: cursor.id,
        OR: [
          { leaseJobId: null },
          { leaseExpiresAt: { lte: now } },
          { leaseJobId: job.id },
        ],
      },
      data: { leaseJobId: job.id, leaseExpiresAt },
    });
    if (acquired.count !== 1) throw new ClinicalOneSyncError('LEASE_BUSY');

    const windowEnd = new Date(payload.windowEnd);
    await this.prisma.clinicalOneSyncRun.update({
      where: { id: run.id },
      data: {
        status: JobStatus.RUNNING,
        cursorBefore: cursor.lastSuccessfulWindowEnd,
        cursorAfter: null,
        discoveredSubjects: 0,
        processedSubjects: 0,
        failedSubjects: 0,
        changedSnapshots: 0,
        unchangedSnapshots: 0,
        lastErrorCode: null,
        startedAt: now,
        finishedAt: null,
      },
    });
    return {
      runId: run.id,
      cursorId: cursor.id,
      cursorBefore: cursor.lastSuccessfulWindowEnd,
      alreadyCovered:
        payload.execution === ClinicalOneSyncExecution.INCREMENTAL &&
        cursor.lastSuccessfulWindowEnd !== null &&
        cursor.lastSuccessfulWindowEnd >= windowEnd,
    };
  }

  markDiscovered(runId: string, total: number) {
    return this.prisma.clinicalOneSyncRun.update({
      where: { id: runId },
      data: { discoveredSubjects: Math.max(0, total) },
    });
  }

  updateRunProgress(runId: string, counters: ClinicalOneSyncRunCounters) {
    return this.prisma.clinicalOneSyncRun.update({
      where: { id: runId },
      data: {
        discoveredSubjects: Math.max(0, counters.discovered),
        processedSubjects: Math.max(0, counters.processed),
        failedSubjects: Math.max(0, counters.failed),
        changedSnapshots: Math.max(0, counters.changed),
        unchangedSnapshots: Math.max(0, counters.unchanged),
      },
    });
  }

  async selectSubjectsForAttempt(
    jobId: string,
    attemptNumber: number,
    discoveredSubjectIds: string[],
  ): Promise<{ subjectIds: string[]; retrySelectionApplied: boolean }> {
    if (attemptNumber <= 1 || discoveredSubjectIds.length === 0) {
      return {
        subjectIds: discoveredSubjectIds,
        retrySelectionApplied: false,
      };
    }
    const previousSubjectErrors =
      await this.prisma.clinicalOneSyncErrorRecord.findMany({
        where: {
          run: { jobId },
          attemptNumber: attemptNumber - 1,
          subjectReference: { not: null },
        },
        select: { subjectReference: true, retryable: true },
      });
    if (previousSubjectErrors.length === 0) {
      return {
        subjectIds: discoveredSubjectIds,
        retrySelectionApplied: false,
      };
    }

    const retryabilityByReference = new Map<string, boolean>();
    for (const error of previousSubjectErrors) {
      if (!error.subjectReference) continue;
      retryabilityByReference.set(
        error.subjectReference,
        (retryabilityByReference.get(error.subjectReference) ?? true) &&
          error.retryable,
      );
    }
    return {
      subjectIds: discoveredSubjectIds.filter((c1SubjectId) =>
        retryabilityByReference.get(subjectReference(c1SubjectId)),
      ),
      retrySelectionApplied: true,
    };
  }

  async renewLease(cursorId: string, jobId: string, now = new Date()): Promise<void> {
    const renewed = await this.prisma.clinicalOneSyncCursor.updateMany({
      where: { id: cursorId, leaseJobId: jobId, leaseExpiresAt: { gt: now } },
      data: {
        leaseExpiresAt: new Date(
          now.getTime() + getClinicalOneSyncLeaseSeconds() * 1_000,
        ),
      },
    });
    if (renewed.count !== 1) throw new ClinicalOneSyncError('LEASE_LOST');
  }

  async persistSnapshot(
    runId: string,
    payload: ClinicalOneSyncJobPayload,
    input: ClinicalOneSubjectSnapshotInput,
    capturedAt = new Date(),
  ): Promise<{ changed: boolean; snapshotId: string }> {
    const observations = this.prepareSnapshot(input);
    const snapshotChecksum = this.snapshotChecksum(input, observations);
    return this.prisma.$transaction(async (transaction) => {
      const key = {
        studyId: payload.studyId,
        mode: payload.mode,
        c1SubjectId: input.c1SubjectId,
      };
      const existing = await transaction.clinicalOneSubjectSnapshot.findUnique({
        where: { studyId_mode_c1SubjectId: key },
        select: { id: true, snapshotChecksum: true },
      });
      const changed = !existing || existing.snapshotChecksum !== snapshotChecksum;
      const snapshot = await transaction.clinicalOneSubjectSnapshot.upsert({
        where: { studyId_mode_c1SubjectId: key },
        create: {
          ...key,
          subjectNumber: input.subjectNumber,
          screeningNumber: input.screeningNumber ?? null,
          c1SiteId: input.c1SiteId ?? null,
          studyVersion: input.studyVersion,
          subjectState: input.subjectState,
          subjectStateDate: input.subjectStateDate ?? null,
          sourceUpdatedAt: input.sourceUpdatedAt ?? null,
          snapshotChecksum,
          capturedAt,
          lastSyncRunId: runId,
        },
        update: {
          subjectNumber: input.subjectNumber,
          screeningNumber: input.screeningNumber ?? null,
          c1SiteId: input.c1SiteId ?? null,
          studyVersion: input.studyVersion,
          subjectState: input.subjectState,
          subjectStateDate: input.subjectStateDate ?? null,
          sourceUpdatedAt: input.sourceUpdatedAt ?? null,
          snapshotChecksum,
          capturedAt,
          lastSyncRunId: runId,
        },
      });
      if (changed) {
        await transaction.clinicalOneSnapshotObservation.deleteMany({
          where: { snapshotId: snapshot.id },
        });
        if (observations.length > 0) {
          await transaction.clinicalOneSnapshotObservation.createMany({
            data: observations.map((observation) => ({
              snapshotId: snapshot.id,
              ...observation,
            })),
          });
        }
      }
      return { changed, snapshotId: snapshot.id };
    });
  }

  async completeRun(
    jobId: string,
    runId: string,
    cursorId: string,
    payload: ClinicalOneSyncJobPayload,
    counters: ClinicalOneSyncRunCounters,
    now = new Date(),
  ): Promise<void> {
    await this.prisma.$transaction(async (transaction) => {
      const cursor = await transaction.clinicalOneSyncCursor.findUnique({
        where: { id: cursorId },
      });
      if (!cursor || cursor.leaseJobId !== jobId) {
        throw new ClinicalOneSyncError('LEASE_LOST');
      }
      const requestedCursor = new Date(payload.windowEnd);
      const cursorAdvances =
        (payload.execution === ClinicalOneSyncExecution.INCREMENTAL ||
          payload.execution === ClinicalOneSyncExecution.FULL) &&
        (!cursor.lastSuccessfulWindowEnd || requestedCursor > cursor.lastSuccessfulWindowEnd);
      const cursorAfter = cursorAdvances
        ? requestedCursor
        : cursor.lastSuccessfulWindowEnd;
      const released = await transaction.clinicalOneSyncCursor.updateMany({
        where: { id: cursorId, leaseJobId: jobId },
        data: {
          ...(cursorAdvances
            ? {
                lastSuccessfulWindowEnd: requestedCursor,
                lastSuccessfulRunId: runId,
              }
            : {}),
          leaseJobId: null,
          leaseExpiresAt: null,
        },
      });
      if (released.count !== 1) throw new ClinicalOneSyncError('LEASE_LOST');
      await transaction.clinicalOneSyncRun.update({
        where: { id: runId },
        data: {
          status: JobStatus.SUCCESS,
          cursorAfter,
          discoveredSubjects: counters.discovered,
          processedSubjects: counters.processed,
          failedSubjects: counters.failed,
          changedSnapshots: counters.changed,
          unchangedSnapshots: counters.unchanged,
          lastErrorCode: null,
          finishedAt: now,
        },
      });
    });
  }

  async failRun(
    jobId: string,
    errorCode: string,
    counters: ClinicalOneSyncRunCounters,
    now = new Date(),
  ): Promise<void> {
    const safeCode = /^[A-Z0-9_]{1,100}$/.test(errorCode)
      ? errorCode
      : 'SYNC_FAILED';
    await this.prisma.$transaction(async (transaction) => {
      const run = await transaction.clinicalOneSyncRun.findUnique({
        where: { jobId },
      });
      if (!run) return;
      await transaction.clinicalOneSyncRun.update({
        where: { id: run.id },
        data: {
          status: JobStatus.FAILED,
          discoveredSubjects: counters.discovered,
          processedSubjects: counters.processed,
          failedSubjects: counters.failed,
          changedSnapshots: counters.changed,
          unchangedSnapshots: counters.unchanged,
          lastErrorCode: safeCode,
          finishedAt: now,
        },
      });
      await transaction.clinicalOneSyncCursor.updateMany({
        where: { studyId: run.studyId, mode: run.mode, leaseJobId: jobId },
        data: { leaseJobId: null, leaseExpiresAt: null },
      });
    });
  }

  async recordError(
    jobId: string,
    attemptNumber: number,
    phase: ClinicalOneSyncErrorPhase,
    errorCode: string,
    options: {
      c1SubjectId?: string;
      retryable?: boolean;
    } = {},
  ): Promise<void> {
    const run = await this.prisma.clinicalOneSyncRun.findUnique({
      where: { jobId },
      select: { id: true },
    });
    if (!run) return;
    const safeCode = /^[A-Z0-9_]{1,100}$/.test(errorCode)
      ? errorCode
      : 'SYNC_FAILED';
    if (options.c1SubjectId) {
      assertOracleId(options.c1SubjectId, 'c1SubjectId');
    }
    await this.prisma.clinicalOneSyncErrorRecord.create({
      data: {
        runId: run.id,
        attemptNumber: Math.max(1, Math.trunc(attemptNumber)),
        phase,
        subjectReference: options.c1SubjectId
          ? subjectReference(options.c1SubjectId)
          : null,
        errorCode: safeCode,
        retryable: options.retryable ?? false,
      },
    });
  }

  private prepareSnapshot(input: ClinicalOneSubjectSnapshotInput): PreparedObservation[] {
    assertOracleId(input.c1SubjectId, 'c1SubjectId');
    assertOracleId(input.c1SiteId, 'c1SiteId');
    if (
      !safeString(input.subjectNumber, 500) ||
      input.subjectNumber.length === 0 ||
      !safeString(input.screeningNumber, 500) ||
      !safeString(input.studyVersion, 100) ||
      input.studyVersion.length === 0 ||
      !safeString(input.subjectState, 100) ||
      input.subjectState.length === 0 ||
      !validDate(input.subjectStateDate) ||
      !validDate(input.sourceUpdatedAt) ||
      !Array.isArray(input.observations)
    ) {
      throw new ClinicalOneConfigError('Clinical One mapped snapshot is invalid');
    }
    const prepared = input.observations.map((observation) =>
      this.prepareObservation(observation),
    );
    if (new Set(prepared.map((observation) => observation.sourceKey)).size !== prepared.length) {
      throw new ClinicalOneConfigError('Clinical One mapped snapshot contains duplicate sources');
    }
    return prepared.sort((left, right) => left.sourceKey.localeCompare(right.sourceKey));
  }

  private prepareObservation(input: ClinicalOneSnapshotObservationInput): PreparedObservation {
    assertFieldKey(input.fieldKey);
    assertOracleId(input.sourceEventId, 'sourceEventId');
    assertOracleId(input.sourceFormId, 'sourceFormId');
    assertOracleId(input.sourceFormSectionId, 'sourceFormSectionId');
    assertOracleId(input.sourceItemId, 'sourceItemId');
    for (const number of [
      input.sourceEventInstance,
      input.repeatFormNumber,
      input.repeatSequenceNumber,
    ]) {
      if (number !== null && number !== undefined && (!Number.isSafeInteger(number) || number < 1)) {
        throw new ClinicalOneConfigError('Clinical One repeat number is invalid');
      }
    }
    if (
      !Object.values(ValueType).includes(input.valueType) ||
      input.valueType === ValueType.JSON ||
      !Object.values(ClinicalOnePrivacyTransform).includes(input.privacyTransform) ||
      !validDate(input.valueDate) ||
      !validDate(input.sourceUpdatedAt) ||
      !safeString(input.valueText, 4_000) ||
      !safeString(input.verifiedStatus, 100) ||
      !safeString(input.operationType, 100)
    ) {
      throw new ClinicalOneConfigError('Clinical One mapped observation is invalid');
    }

    const normalizedKey = input.fieldKey.toLowerCase();
    const sensitiveValueType = clinicalOneSensitiveObservationValueType(
      input.fieldKey,
    );
    if (
      normalizedKey.startsWith('sensitive_') &&
      !isClinicalOneSensitiveObservationKey(input.fieldKey)
    ) {
      throw new ClinicalOneConfigError(
        'Clinical One sensitive field is not approved',
      );
    }
    if (
      FORBIDDEN_FIELD_TOKENS.some((token) => normalizedKey.includes(token)) &&
      !isClinicalOneSensitiveObservationKey(input.fieldKey)
    ) {
      throw new ClinicalOneConfigError('Clinical One field is forbidden by privacy policy');
    }
    if (
      PRESENCE_ONLY_FIELD_TOKENS.some((token) => normalizedKey.includes(token)) &&
      input.privacyTransform !== ClinicalOnePrivacyTransform.PRESENT_BOOLEAN &&
      !isClinicalOneSensitiveObservationKey(input.fieldKey)
    ) {
      throw new ClinicalOneConfigError('Clinical One field requires a presence-only transform');
    }
    if (
      sensitiveValueType &&
      (input.valueType !== sensitiveValueType ||
        input.privacyTransform !== ClinicalOnePrivacyTransform.NONE)
    ) {
      throw new ClinicalOneConfigError(
        'Clinical One sensitive field does not match the approved allowlist',
      );
    }

    const valueText = input.valueText ?? null;
    const valueDate = input.valueDate ?? null;
    const valueNumber = input.valueNumber ?? null;
    const valueBoolean = input.valueBoolean ?? null;
    const values = [valueText, valueDate, valueNumber, valueBoolean].filter(
      (value) => value !== null,
    );
    const matchingValue =
      (input.valueType === ValueType.TEXT || input.valueType === ValueType.STATUS)
        ? typeof valueText === 'string'
        : input.valueType === ValueType.DATE
          ? valueDate instanceof Date
          : input.valueType === ValueType.NUMBER
            ? typeof valueNumber === 'number' && Number.isFinite(valueNumber)
            : input.valueType === ValueType.BOOLEAN
              ? typeof valueBoolean === 'boolean'
              : false;
    if (
      (input.isPresent && (!matchingValue || values.length !== 1)) ||
      (!input.isPresent && values.length !== 0) ||
      (input.privacyTransform === ClinicalOnePrivacyTransform.PRESENT_BOOLEAN &&
        input.valueType !== ValueType.BOOLEAN)
    ) {
      throw new ClinicalOneConfigError('Clinical One mapped observation value is invalid');
    }

    const sourceIdentity = {
      fieldKey: input.fieldKey,
      sourceEventId: input.sourceEventId ?? null,
      sourceEventInstance: input.sourceEventInstance ?? null,
      sourceFormId: input.sourceFormId ?? null,
      sourceFormSectionId: input.sourceFormSectionId ?? null,
      sourceItemId: input.sourceItemId ?? null,
      repeatFormNumber: input.repeatFormNumber ?? null,
      repeatSequenceNumber: input.repeatSequenceNumber ?? null,
    };
    return {
      sourceKey: hash(sourceIdentity),
      ...sourceIdentity,
      valueType: input.valueType,
      isPresent: input.isPresent,
      privacyTransform: input.privacyTransform,
      valueText,
      valueDate,
      valueNumber,
      valueBoolean,
      verifiedStatus: input.verifiedStatus ?? null,
      operationType: input.operationType ?? null,
      sourceUpdatedAt: input.sourceUpdatedAt ?? null,
    };
  }

  private snapshotChecksum(
    input: ClinicalOneSubjectSnapshotInput,
    observations: PreparedObservation[],
  ): string {
    return hash({
      c1SubjectId: input.c1SubjectId,
      subjectNumber: input.subjectNumber,
      screeningNumber: input.screeningNumber ?? null,
      c1SiteId: input.c1SiteId ?? null,
      studyVersion: input.studyVersion,
      subjectState: input.subjectState,
      subjectStateDate: input.subjectStateDate?.toISOString() ?? null,
      observations: observations.map((observation) => ({
        ...observation,
        valueDate: observation.valueDate?.toISOString() ?? null,
        sourceUpdatedAt: undefined,
      })),
    });
  }
}
