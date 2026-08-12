import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import {
  BackgroundJob,
  BackgroundJobType,
  WorkerRuntimeStatus,
} from '@prisma/client';
import { randomUUID } from 'crypto';
import { hostname } from 'os';
import {
  getWorkerInstanceId,
  getWorkerPollMs,
  validateWorkerHealthTiming,
} from '../common/config/job.config';
import { getClinicalOneSchedulerPollMs } from '../common/config/clinical-one-sync.config';
import { APPLICATION_VERSION } from '../common/constants/application.constants';
import { ImportJobHandler } from '../modules/import-job.handler';
import { ClinicalOneSyncJobHandler } from '../clinical-one/clinical-one-sync-job.handler';
import { StatusRecalculationJobHandler } from '../projections/status-recalculation-job.handler';
import {
  WorkerRegistration,
  WorkerRegistryService,
} from '../runtime/worker-registry.service';
import { JobQueueService } from './jobs.service';
import { SyncService } from '../modules/sync.service';

@Injectable()
export class WorkerService implements OnModuleDestroy {
  private readonly logger = new Logger(WorkerService.name);
  private readonly hostName = hostname();
  private readonly instanceId = getWorkerInstanceId(process.env, this.hostName);
  private readonly workerId = `${this.instanceId}:${process.pid}:${randomUUID().slice(0, 8)}`;
  private readonly healthTiming = validateWorkerHealthTiming();
  private readonly registration: WorkerRegistration = {
    instanceId: this.instanceId,
    workerId: this.workerId,
    hostName: this.hostName,
    processId: process.pid,
    applicationVersion: APPLICATION_VERSION,
    startedAt: new Date(),
  };
  private stopping = false;
  private nextScheduleCheckAt = 0;
  private nextClinicalOneScheduleCheckAt = 0;
  private runtimeStatus: WorkerRuntimeStatus = WorkerRuntimeStatus.STARTING;
  private currentJobId: string | null = null;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private heartbeatInFlight = false;
  private delayTimer: ReturnType<typeof setTimeout> | null = null;
  private releaseDelay: (() => void) | null = null;

  constructor(
    private readonly jobs: JobQueueService,
    private readonly importHandler: ImportJobHandler,
    private readonly statusHandler: StatusRecalculationJobHandler,
    private readonly registry: WorkerRegistryService,
    private readonly clinicalOneSyncHandler?: ClinicalOneSyncJobHandler,
    private readonly syncService?: SyncService,
  ) {}

  async run(): Promise<void> {
    await this.registry.register(this.registration);
    this.startHeartbeatLoop();
    try {
      const recovered = await this.jobs.recoverStaleJobs();
      this.logger.log(
        `Worker ${this.workerId} started; recovered ${recovered} stale job(s)`,
      );
      await this.setRuntimeStatus(WorkerRuntimeStatus.IDLE, null);
      while (!this.stopping) {
        await this.maybeScheduleStatusRecalculation();
        await this.maybeScheduleClinicalOneSync();
        let job: BackgroundJob | null = null;
        try {
          job = await this.jobs.claimNext(this.workerId);
        } catch (error) {
          this.logger.error('Failed to claim a background job', error);
          await this.delay(getWorkerPollMs());
          continue;
        }
        if (!job) {
          await this.delay(getWorkerPollMs());
          continue;
        }
        await this.setRuntimeStatus(WorkerRuntimeStatus.PROCESSING, job.id);
        try {
          await this.processClaimedJob(job);
        } finally {
          await this.setRuntimeStatus(WorkerRuntimeStatus.IDLE, null);
        }
      }
    } finally {
      this.stopHeartbeatLoop();
      try {
        await this.registry.stop(this.registration);
      } catch (error) {
        this.logger.error('Could not persist the worker stop heartbeat', error);
      }
    }
  }

  async processClaimedJob(job: BackgroundJob): Promise<void> {
    try {
      switch (job.type) {
        case BackgroundJobType.IMPORT_CSV: {
          const batch = await this.importHandler.handle(
            job,
            (processed, total, failed) =>
              this.jobs.updateProgress(
                job.id,
                this.workerId,
                processed,
                total,
                failed,
              ),
          );
          await this.jobs.complete(job.id, this.workerId, batch.status, {
            total: batch.totalRows,
            processed: batch.totalRows,
            failed: batch.failedRows,
          });
          break;
        }
        case BackgroundJobType.RECALCULATE_STATUS: {
          const result = await this.statusHandler.handle(
            job,
            (processed, total, failed) =>
              this.jobs.updateProgress(
                job.id,
                this.workerId,
                processed,
                total,
                failed,
              ),
          );
          await this.jobs.complete(job.id, this.workerId, result.status, {
            total: result.total,
            processed: result.processed,
            failed: result.failed,
          });
          break;
        }
        case BackgroundJobType.C1_INCREMENTAL_SYNC: {
          if (!this.clinicalOneSyncHandler) {
            throw new Error('Clinical One sync handler is not configured');
          }
          const result = await this.clinicalOneSyncHandler.handle(
            job,
            (processed, total, failed) =>
              this.jobs.updateProgress(
                job.id,
                this.workerId,
                processed,
                total,
                failed,
              ),
          );
          await this.jobs.complete(job.id, this.workerId, result.status, {
            total: result.total,
            processed: result.processed,
            failed: result.failed,
          });
          break;
        }
        default:
          throw new Error(`Unsupported background job type: ${job.type}`);
      }
    } catch (error) {
      this.logger.error(`Background job ${job.id} failed`, error);
      try {
        await this.jobs.fail(job.id, this.workerId, error);
      } catch (failureError) {
        this.logger.error(
          `Could not persist failure state for background job ${job.id}`,
          failureError,
        );
      }
    }
  }

  stop() {
    this.stopping = true;
    this.releaseDelay?.();
  }

  onModuleDestroy() {
    this.stop();
  }

  private delay(milliseconds: number): Promise<void> {
    if (this.stopping) return Promise.resolve();
    return new Promise((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        if (this.delayTimer) clearTimeout(this.delayTimer);
        this.delayTimer = null;
        this.releaseDelay = null;
        resolve();
      };
      this.delayTimer = setTimeout(finish, milliseconds);
      this.releaseDelay = finish;
    });
  }

  private startHeartbeatLoop() {
    this.heartbeatTimer = setInterval(() => {
      void this.persistHeartbeat();
    }, this.healthTiming.heartbeatMs);
    this.heartbeatTimer.unref();
  }

  private stopHeartbeatLoop() {
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    this.heartbeatTimer = null;
    this.releaseDelay?.();
  }

  private async setRuntimeStatus(
    status: WorkerRuntimeStatus,
    currentJobId: string | null,
  ) {
    this.runtimeStatus = status;
    this.currentJobId = currentJobId;
    await this.persistHeartbeat();
  }

  private async persistHeartbeat() {
    if (this.heartbeatInFlight) return;
    this.heartbeatInFlight = true;
    try {
      const currentJobId = this.currentJobId;
      const [persisted, jobLeaseOwned] = await Promise.all([
        this.registry.heartbeat(
          this.registration,
          this.runtimeStatus,
          currentJobId,
        ),
        currentJobId
          ? this.jobs.heartbeatLease(currentJobId, this.workerId)
          : Promise.resolve(true),
      ]);
      if (!persisted || !jobLeaseOwned) {
        this.logger.warn(
          `Worker or job lease ownership was lost for instance ${this.instanceId}; stopping after the current job`,
        );
        this.stop();
      }
    } catch (error) {
      this.logger.error('Could not persist the worker heartbeat', error);
    } finally {
      this.heartbeatInFlight = false;
    }
  }

  private async maybeScheduleStatusRecalculation() {
    const now = Date.now();
    if (now < this.nextScheduleCheckAt) return;
    this.nextScheduleCheckAt = now + 60_000;
    try {
      await this.jobs.enqueueDailyStatusRecalculation(new Date(now));
    } catch (error) {
      this.logger.error('Could not schedule daily status recalculation', error);
    }
  }

  private async maybeScheduleClinicalOneSync() {
    if (!this.syncService) return;
    const now = Date.now();
    if (now < this.nextClinicalOneScheduleCheckAt) return;
    this.nextClinicalOneScheduleCheckAt =
      now + getClinicalOneSchedulerPollMs();
    try {
      await this.syncService.enqueueDueScheduledSync(new Date(now));
    } catch (error) {
      this.logger.error('Could not schedule Clinical One synchronization', error);
    }
  }
}
