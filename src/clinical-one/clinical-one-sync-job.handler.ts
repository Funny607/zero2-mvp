import { Injectable } from '@nestjs/common';
import { BackgroundJob, BackgroundJobType, JobStatus } from '@prisma/client';
import { isClinicalOneApiSyncEnabled } from '../common/config/clinical-one-api-source.config';
import { getClinicalOneSyncHeartbeatMs } from '../common/config/clinical-one-sync.config';
import { ApiClinicalOneSyncSource } from './api-clinical-one-sync.source';
import { ClinicalOneConfigError, ClinicalOneSyncError } from './clinical-one.errors';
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
    let subjectFailureCode: string | null = null;
    try {
      if (job.type !== BackgroundJobType.C1_INCREMENTAL_SYNC) {
        throw new ClinicalOneSyncError('WRONG_JOB_TYPE');
      }
      const payload = parseClinicalOneSyncJobPayload(job.payloadJson);
      const source = this.sourceFor(payload);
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

      heartbeatLoop = this.createHeartbeatLoop(
        context.cursorId,
        job.id,
        counters,
        heartbeat,
      );
      heartbeatLoop.start();

      const discoveredSubjectIds = await source.discoverSubjectIds(payload);
      heartbeatLoop.assertHealthy();
      if (!Array.isArray(discoveredSubjectIds)) {
        throw new ClinicalOneSyncError('INVALID_DISCOVERY_RESPONSE');
      }
      const subjectIds: string[] = [];
      const seenSubjectIds = new Set<string>();
      for (const c1SubjectId of discoveredSubjectIds) {
        assertOracleId(c1SubjectId, 'c1SubjectId');
        if (!seenSubjectIds.has(c1SubjectId)) {
          seenSubjectIds.add(c1SubjectId);
          subjectIds.push(c1SubjectId);
        }
      }
      counters.discovered = subjectIds.length;
      await this.persistence.markDiscovered(context.runId, subjectIds.length);
      await heartbeatLoop.pulse();

      for (const c1SubjectId of subjectIds) {
        heartbeatLoop.assertHealthy();
        try {
          const snapshot = await source.loadSubjectSnapshot(
            payload,
            c1SubjectId,
          );
          heartbeatLoop.assertHealthy();
          if (snapshot.c1SubjectId !== c1SubjectId) {
            throw new ClinicalOneSyncError('SUBJECT_ID_MISMATCH');
          }
          const stored = await this.persistence.persistSnapshot(
            context.runId,
            payload,
            snapshot,
          );
          await this.projection.projectSnapshot(stored.snapshotId);
          heartbeatLoop.assertHealthy();
          if (stored.changed) counters.changed += 1;
          else counters.unchanged += 1;
        } catch (error) {
          heartbeatLoop.assertHealthy();
          if (!subjectFailureCode) {
            subjectFailureCode =
              error instanceof ClinicalOneSyncError
                ? error.code
                : 'SUBJECT_SNAPSHOT_FAILED';
          }
          counters.failed += 1;
        }
        counters.processed += 1;
        await this.persistence.updateRunProgress(context.runId, counters);
        await heartbeatLoop.pulse();
      }

      await heartbeatLoop.stop();
      heartbeatLoop = null;
      if (counters.failed > 0) {
        throw new ClinicalOneSyncError(
          subjectFailureCode ?? 'SUBJECT_SNAPSHOT_FAILED',
        );
      }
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
      try {
        await this.persistence.failRun(job.id, code, counters);
      } catch {
        // The worker still receives a sanitized failure and applies its retry policy.
      }
      throw new ClinicalOneSyncError(code);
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

  private errorCode(error: unknown): string {
    if (error instanceof ClinicalOneSyncError) return error.code;
    if (error instanceof ClinicalOneConfigError) return 'INVALID_SYNC_CONTRACT';
    return 'SYNC_FAILED';
  }
}
