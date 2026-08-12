import { Injectable } from '@nestjs/common';
import {
  BackgroundJob,
  BackgroundJobType,
  ClinicalOneSyncErrorPhase,
  JobStatus,
} from '@prisma/client';
import { isClinicalOneApiSyncEnabled } from '../common/config/clinical-one-api-source.config';
import { getClinicalOneSyncHeartbeatMs } from '../common/config/clinical-one-sync.config';
import { ApiClinicalOneSyncSource } from './api-clinical-one-sync.source';
import {
  ClinicalOneConfigError,
  ClinicalOneContractError,
  ClinicalOneRequestError,
  ClinicalOneSyncError,
} from './clinical-one.errors';
import { ClinicalOneSnapshotProjectionService } from './clinical-one-snapshot-projection.service';
import {
  ClinicalOneSyncPersistenceService,
  ClinicalOneSyncRunCounters,
} from './clinical-one-sync.persistence';
import {
  assertOracleId,
  parseClinicalOneSyncJobPayload,
  ClinicalOneSyncJobPayload,
  ClinicalOneSyncSourceAdapter,
} from './clinical-one-sync.types';
import { FixtureClinicalOneSyncSource } from './fixture-clinical-one-sync.source';

class ClinicalOneSyncHeartbeatLoop {
  private timer: NodeJS.Timeout | null = null;
  private pulseInFlight: Promise<void> | null = null;
  private failure: unknown = null;
  private stopped = false;

  constructor(
    private readonly performPulse: () => Promise<void>,
    private readonly intervalMs: number,
  ) {}

  start(): void {
    if (this.timer || this.stopped) return;
    this.timer = setInterval(() => {
      void this.pulse().catch(() => undefined);
    }, this.intervalMs);
    this.timer.unref();
  }

  async pulse(): Promise<void> {
    this.assertHealthy();
    if (this.stopped) return;
    if (!this.pulseInFlight) {
      this.pulseInFlight = this.performPulse()
        .catch((error: unknown) => {
          this.failure = error;
        })
        .finally(() => {
          this.pulseInFlight = null;
        });
    }
    await this.pulseInFlight;
    this.assertHealthy();
  }

  assertHealthy(): void {
    if (this.failure) throw this.failure;
  }

  async stop(throwOnFailure = true): Promise<void> {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    if (this.pulseInFlight) await this.pulseInFlight;
    if (throwOnFailure) this.assertHealthy();
  }
}

export interface ClinicalOneSyncJobResult {
  status: JobStatus;
  total: number;
  processed: number;
  failed: number;
  changed: number;
  unchanged: number;
}

@Injectable()
export class ClinicalOneSyncJobHandler {
  constructor(
    private readonly persistence: ClinicalOneSyncPersistenceService,
    private readonly fixtureSource: FixtureClinicalOneSyncSource,
    private readonly apiSource: ApiClinicalOneSyncSource,
    private readonly projection: ClinicalOneSnapshotProjectionService,
  ) {}

  async handle(
    job: BackgroundJob,
    heartbeat: (processed: number, total: number, failed: number) => Promise<void>,
  ): Promise<ClinicalOneSyncJobResult> {
    const counters: ClinicalOneSyncRunCounters = {
      discovered: 0,
      processed: 0,
      failed: 0,
      changed: 0,
      unchanged: 0,
    };
    let heartbeatLoop: ClinicalOneSyncHeartbeatLoop | null = null;
    const subjectFailures: Array<{ code: string; retryable: boolean }> = [];
    let source: ClinicalOneSyncSourceAdapter | null = null;
    let phase: ClinicalOneSyncErrorPhase = ClinicalOneSyncErrorPhase.RUN;
    const attemptNumber = Math.max(1, job.attemptCount || 1);
    try {
      if (job.type !== BackgroundJobType.C1_INCREMENTAL_SYNC) {
        throw new ClinicalOneSyncError('WRONG_JOB_TYPE');
      }
      const payload = parseClinicalOneSyncJobPayload(job.payloadJson);
      source = this.sourceFor(payload);
      const context = await this.persistence.startRun(job, payload);
      if (context.alreadyCovered) {
        await this.persistence.completeRun(
          job.id,
          context.runId,
          context.cursorId,
          payload,
          counters,
        );
        return this.result(counters);
      }

      await source.beginJob?.(payload);

      heartbeatLoop = this.createHeartbeatLoop(
        context.cursorId,
        job.id,
        counters,
        heartbeat,
      );
      heartbeatLoop.start();

      phase = ClinicalOneSyncErrorPhase.DISCOVERY;
      const discoveredSubjectIds = await source.discoverSubjectIds(payload);
      phase = ClinicalOneSyncErrorPhase.HEARTBEAT;
      heartbeatLoop.assertHealthy();
      phase = ClinicalOneSyncErrorPhase.DISCOVERY;
      if (!Array.isArray(discoveredSubjectIds)) {
        throw new ClinicalOneSyncError('INVALID_DISCOVERY_RESPONSE');
      }
      const normalizedSubjectIds: string[] = [];
      const seenSubjectIds = new Set<string>();
      for (const c1SubjectId of discoveredSubjectIds) {
        assertOracleId(c1SubjectId, 'c1SubjectId');
        if (!seenSubjectIds.has(c1SubjectId)) {
          seenSubjectIds.add(c1SubjectId);
          normalizedSubjectIds.push(c1SubjectId);
        }
      }
      const selection = await this.persistence.selectSubjectsForAttempt(
        job.id,
        attemptNumber,
        normalizedSubjectIds,
      );
      if (selection.retrySelectionApplied && selection.subjectIds.length === 0) {
        throw new ClinicalOneSyncError('NO_RETRYABLE_SUBJECTS', false);
      }
      const subjectIds = selection.subjectIds;
      counters.discovered = subjectIds.length;
      phase = ClinicalOneSyncErrorPhase.RUN;
      await this.persistence.markDiscovered(context.runId, subjectIds.length);
      phase = ClinicalOneSyncErrorPhase.HEARTBEAT;
      await heartbeatLoop.pulse();

      for (const c1SubjectId of subjectIds) {
        phase = ClinicalOneSyncErrorPhase.HEARTBEAT;
        heartbeatLoop.assertHealthy();
        try {
          phase = ClinicalOneSyncErrorPhase.SUBJECT_LOAD;
          const snapshot = await source.loadSubjectSnapshot(
            payload,
            c1SubjectId,
          );
          phase = ClinicalOneSyncErrorPhase.HEARTBEAT;
          heartbeatLoop.assertHealthy();
          phase = ClinicalOneSyncErrorPhase.SUBJECT_LOAD;
          if (snapshot.c1SubjectId !== c1SubjectId) {
            throw new ClinicalOneSyncError('SUBJECT_ID_MISMATCH');
          }
          phase = ClinicalOneSyncErrorPhase.SNAPSHOT_PERSIST;
          const stored = await this.persistence.persistSnapshot(
            context.runId,
            payload,
            snapshot,
          );
          phase = ClinicalOneSyncErrorPhase.PROJECTION;
          await this.projection.projectSnapshot(stored.snapshotId);
          phase = ClinicalOneSyncErrorPhase.HEARTBEAT;
          heartbeatLoop.assertHealthy();
          if (stored.changed) counters.changed += 1;
          else counters.unchanged += 1;
        } catch (error) {
          try {
            heartbeatLoop.assertHealthy();
          } catch (heartbeatError) {
            phase = ClinicalOneSyncErrorPhase.HEARTBEAT;
            throw heartbeatError;
          }
          const errorCode = this.errorCode(error, 'SUBJECT_SNAPSHOT_FAILED');
          const retryable = this.retryable(error);
          subjectFailures.push({ code: errorCode, retryable });
          await this.persistence.recordError(
            job.id,
            attemptNumber,
            phase,
            errorCode,
            {
              c1SubjectId,
              retryable,
            },
          );
          counters.failed += 1;
        }
        counters.processed += 1;
        phase = ClinicalOneSyncErrorPhase.RUN;
        await this.persistence.updateRunProgress(context.runId, counters);
        phase = ClinicalOneSyncErrorPhase.HEARTBEAT;
        await heartbeatLoop.pulse();
      }

      phase = ClinicalOneSyncErrorPhase.HEARTBEAT;
      await heartbeatLoop.stop();
      heartbeatLoop = null;
      if (counters.failed > 0) {
        phase = ClinicalOneSyncErrorPhase.RUN;
        const aggregate = this.aggregateSubjectFailures(subjectFailures);
        throw new ClinicalOneSyncError(aggregate.code, aggregate.retryable);
      }
      phase = ClinicalOneSyncErrorPhase.RUN;
      await this.persistence.completeRun(
        job.id,
        context.runId,
        context.cursorId,
        payload,
        counters,
      );
      return this.result(counters);
    } catch (error) {
      if (heartbeatLoop) {
        await heartbeatLoop.stop(false);
        heartbeatLoop = null;
      }
      const code = this.errorCode(error);
      const retryable = this.retryable(error);
      try {
        await this.persistence.recordError(
          job.id,
          attemptNumber,
          phase,
          code,
          { retryable },
        );
      } catch {
        // Error telemetry must not block the durable run state transition below.
      }
      try {
        await this.persistence.failRun(job.id, code, counters);
      } catch {
        // The worker still receives a sanitized failure and applies its retry policy.
      }
      throw new ClinicalOneSyncError(code, retryable);
    } finally {
      try {
        await source?.endJob?.();
      } catch {
        // Dropping credentials is best-effort and must not mask run outcome.
      }
    }
  }

  private createHeartbeatLoop(
    cursorId: string,
    jobId: string,
    counters: ClinicalOneSyncRunCounters,
    heartbeat: (processed: number, total: number, failed: number) => Promise<void>,
  ): ClinicalOneSyncHeartbeatLoop {
    return new ClinicalOneSyncHeartbeatLoop(async () => {
      try {
        await Promise.all([
          this.persistence.renewLease(cursorId, jobId),
          heartbeat(counters.processed, counters.discovered, counters.failed),
        ]);
      } catch (error) {
        if (error instanceof ClinicalOneSyncError) throw error;
        throw new ClinicalOneSyncError('HEARTBEAT_FAILED');
      }
    }, getClinicalOneSyncHeartbeatMs());
  }

  private sourceFor(
    payload: ClinicalOneSyncJobPayload,
  ): ClinicalOneSyncSourceAdapter {
    if (payload.source === this.fixtureSource.source) {
      if (process.env.NODE_ENV === 'production') {
        throw new ClinicalOneSyncError('FIXTURE_SOURCE_DISABLED');
      }
      return this.fixtureSource;
    }
    if (payload.source === this.apiSource.source) {
      if (!isClinicalOneApiSyncEnabled()) {
        throw new ClinicalOneSyncError('API_SOURCE_NOT_ENABLED');
      }
      return this.apiSource;
    }
    throw new ClinicalOneSyncError('UNSUPPORTED_SYNC_SOURCE');
  }

  private result(counters: ClinicalOneSyncRunCounters): ClinicalOneSyncJobResult {
    return {
      status: JobStatus.SUCCESS,
      total: counters.discovered,
      processed: counters.processed,
      failed: counters.failed,
      changed: counters.changed,
      unchanged: counters.unchanged,
    };
  }

  private errorCode(error: unknown, fallback = 'SYNC_FAILED'): string {
    if (error instanceof ClinicalOneSyncError) return error.code;
    if (error instanceof ClinicalOneConfigError) return 'INVALID_SYNC_CONTRACT';
    if (error instanceof ClinicalOneContractError) {
      const endpoint = error.endpoint
        .toUpperCase()
        .replace(/[^A-Z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 40);
      const contractCode =
        error.contractCode && /^[A-Z0-9_]{1,80}$/.test(error.contractCode)
          ? error.contractCode
          : endpoint;
      const diagnostic = contractCode ? `_${contractCode}` : '';
      return `C1_CONTRACT_INVALID${diagnostic}`.slice(0, 100);
    }
    if (error instanceof ClinicalOneRequestError) {
      const diagnostic =
        error.diagnosticCode && /^[A-Z0-9_]{1,80}$/.test(error.diagnosticCode)
          ? `_${error.diagnosticCode}`
          : '';
      if (error.oracleCode) {
        const normalized = error.oracleCode
          .toUpperCase()
          .replace(/[^A-Z0-9]+/g, '_')
          .replace(/^_+|_+$/g, '')
          .slice(0, 80);
        if (normalized) return `C1_${normalized}${diagnostic}`.slice(0, 100);
      }
      return error.status
        ? `C1_HTTP_${error.status}${diagnostic}`.slice(0, 100)
        : `C1_REQUEST_FAILED${diagnostic}`.slice(0, 100);
    }
    return fallback;
  }

  private retryable(error: unknown): boolean {
    if (error instanceof ClinicalOneRequestError) return error.retryable;
    if (
      error instanceof ClinicalOneConfigError ||
      error instanceof ClinicalOneContractError
    ) {
      return false;
    }
    if (error instanceof ClinicalOneSyncError) {
      if (!error.retryable) return false;
      if (error.code.startsWith('C1_CONTRACT_INVALID')) return false;
      return ![
        'API_SOURCE_NOT_ENABLED',
        'AUTOMATIC_SCHEDULE_NOT_APPROVED',
        'CLIENT_CONTEXT_MISMATCH',
        'CONTROLLED_UAT_CONFIGURATION_INVALID',
        'FIXTURE_SOURCE_DISABLED',
        'INVALID_SYNC_CONTRACT',
        'MAPPING_MODE_MISMATCH',
        'MAPPING_NOT_PUBLISHED',
        'MAPPING_STUDY_MISMATCH',
        'RUN_PAYLOAD_MISMATCH',
        'SUBJECT_ID_MISMATCH',
        'SYNC_EXECUTION_NOT_ACCEPTED',
        'UAT_ACCEPTANCE_INVALID',
        'UAT_ACCEPTANCE_NOT_CONFIGURED',
        'UNMAPPED_STUDY_VERSION',
        'UNSUPPORTED_SYNC_SOURCE',
        'WRONG_JOB_TYPE',
        'WRONG_SYNC_SOURCE',
      ].includes(error.code);
    }
    return true;
  }

  private aggregateSubjectFailures(
    failures: Array<{ code: string; retryable: boolean }>,
  ): { code: string; retryable: boolean } {
    if (failures.length === 1) return failures[0];
    const retryableCount = failures.filter((failure) => failure.retryable).length;
    if (retryableCount === failures.length) {
      return { code: 'SUBJECT_FAILURES_RETRYABLE', retryable: true };
    }
    if (retryableCount === 0) {
      return { code: 'SUBJECT_FAILURES_NON_RETRYABLE', retryable: false };
    }
    // A whole-job retry would replay non-retryable subjects, so mixed sets are
    // terminal. Every subject-level record still retains its own retry flag.
    return { code: 'SUBJECT_FAILURES_MIXED', retryable: false };
  }
}
