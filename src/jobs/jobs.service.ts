import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  BackgroundJob,
  BackgroundJobType,
  ClinicalOneSyncExecution,
  ClinicalOneSyncSource,
  JobStatus,
  Prisma,
  WorkerRuntimeStatus,
} from '@prisma/client';
import { Permission, ROLE_PERMISSIONS } from '../common/auth/permission';
import {
  getJobMaxAttempts,
  getJobRetryDelaySeconds,
  getJobStaleAfterSeconds,
  getWorkerHealthStaleAfterSeconds,
} from '../common/config/job.config';
import { isClinicalOneApiSyncEnabled } from '../common/config/clinical-one-api-source.config';
import {
  statusRecalculationEnabled,
  statusRecalculationSlot,
} from '../common/config/status-recalculation.config';
import { RequestUser } from '../common/types/request-user.type';
import { PrismaService } from '../prisma.service';
import {
  clinicalOneSyncPayloadJson,
  ClinicalOneSyncTrigger,
  parseClinicalOneSyncJobPayload,
} from '../clinical-one/clinical-one-sync.types';
import { ClinicalOneMode } from '../clinical-one/clinical-one.types';
import { ClinicalOneSyncError } from '../clinical-one/clinical-one.errors';
import { ClinicalOneUatAcceptanceProvider } from '../clinical-one/clinical-one-uat-acceptance.provider';
import { JobListQueryDto } from './job-query.dto';

const TERMINAL_JOB_STATUSES = new Set<JobStatus>([
  JobStatus.SUCCESS,
  JobStatus.PARTIAL_SUCCESS,
  JobStatus.FAILED,
  JobStatus.CANCELLED,
]);

@Injectable()
export class JobQueueService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional()
    private readonly uatAcceptanceProvider?: ClinicalOneUatAcceptanceProvider,
  ) {}

  async list(query: JobListQueryDto) {
    const where = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.type ? { type: query.type } : {}),
    };
    const [total, jobs] = await Promise.all([
      this.prisma.backgroundJob.count({ where }),
      this.prisma.backgroundJob.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        include: {
          importBatch: {
            select: {
              id: true,
              fileName: true,
              status: true,
              totalRows: true,
              insertedRows: true,
              updatedRows: true,
              failedRows: true,
            },
          },
          c1SyncRun: true,
        },
      }),
    ]);
    return {
      data: jobs,
      pagination: {
        page: query.page,
        pageSize: query.pageSize,
        total,
        totalPages: Math.ceil(total / query.pageSize),
      },
    };
  }

  async get(id: string) {
    const job = await this.prisma.backgroundJob.findUnique({
      where: { id },
      include: {
        attempts: { orderBy: { attemptNumber: 'asc' } },
        importBatch: {
          include: {
            storedFile: {
              select: {
                id: true,
                originalName: true,
                sizeBytes: true,
                sha256: true,
                createdAt: true,
              },
            },
          },
        },
        c1SyncRun: true,
      },
    });
    if (!job) throw new NotFoundException('Background job not found');
    return job;
  }

  enqueueStatusRecalculation(options: {
    requestedBy?: RequestUser | null;
    asOf: Date;
    stageKey?: 'stage1';
    dedupeKey?: string;
  }) {
    const stageKey = options.stageKey ?? 'stage1';
    return this.prisma.$transaction(async (transaction) => {
      const data = {
        type: BackgroundJobType.RECALCULATE_STATUS,
        status: JobStatus.PENDING,
        maxAttempts: getJobMaxAttempts(),
        requestedById: options.requestedBy?.id ?? null,
        dedupeKey: options.dedupeKey ?? null,
        payloadJson: {
          stageKey,
          asOf: options.asOf.toISOString(),
        } satisfies Prisma.InputJsonObject,
      };
      const job = options.dedupeKey
        ? await transaction.backgroundJob.upsert({
            where: { dedupeKey: options.dedupeKey },
            update: {},
            create: data,
          })
        : await transaction.backgroundJob.create({ data });

      if (options.requestedBy) {
        await transaction.auditLog.create({
          data: {
            actorUserId: options.requestedBy.id,
            action: 'STATUS_RECALCULATION_ENQUEUE',
            entityType: 'BackgroundJob',
            entityId: job.id,
            afterJson: { stageKey, asOf: options.asOf.toISOString() },
          },
        });
      }
      return job;
    });
  }

  enqueueClinicalOneSync(options: {
    requestedBy?: RequestUser | null;
    studyId: string;
    mode: ClinicalOneMode;
    windowStart: Date;
    windowEnd: Date;
    mappingVersion?: string;
    execution?: ClinicalOneSyncExecution;
    trigger?: ClinicalOneSyncTrigger;
    source?: ClinicalOneSyncSource;
    rejectWhenActive?: boolean;
  }) {
    const source = options.source ?? ClinicalOneSyncSource.FIXTURE;
    if (
      source === ClinicalOneSyncSource.API &&
      !isClinicalOneApiSyncEnabled()
    ) {
      throw new BadRequestException(
        'Clinical One API sync source is not enabled',
      );
    }
    if (
      source === ClinicalOneSyncSource.FIXTURE &&
      process.env.NODE_ENV === 'production'
    ) {
      throw new BadRequestException('Clinical One fixture sync is disabled in production');
    }
    const payload = parseClinicalOneSyncJobPayload({
      studyId: options.studyId,
      mode: options.mode,
      source,
      execution: options.execution ?? ClinicalOneSyncExecution.INCREMENTAL,
      trigger: options.trigger ?? 'MANUAL',
      mappingVersion: options.mappingVersion ?? 'fixture-v1',
      windowStart: options.windowStart.toISOString(),
      windowEnd: options.windowEnd.toISOString(),
    });
    const dedupeKey = `c1:${payload.execution}:${payload.source}:${payload.studyId}:${payload.mode}:${payload.windowStart}:${payload.windowEnd}:${payload.mappingVersion}`;

    return this.prisma.$transaction(async (transaction) => {
      const lockKey = `clinical-one-active-job:${payload.studyId}:${payload.mode}`;
      await transaction.$queryRaw`
        SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))::text
      `;
      const activeJob = await transaction.backgroundJob.findFirst({
        where: {
          type: BackgroundJobType.C1_INCREMENTAL_SYNC,
          status: {
            in: [JobStatus.PENDING, JobStatus.RUNNING, JobStatus.RETRY_WAIT],
          },
          c1SyncRun: {
            is: { studyId: payload.studyId, mode: payload.mode },
          },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      });
      if (activeJob) {
        if (options.rejectWhenActive) {
          throw new ConflictException(
            'A Clinical One sync is already queued or running',
          );
        }
        return activeJob;
      }
      const job = await transaction.backgroundJob.upsert({
        where: { dedupeKey },
        update: {},
        create: {
          type: BackgroundJobType.C1_INCREMENTAL_SYNC,
          status: JobStatus.PENDING,
          maxAttempts: getJobMaxAttempts(),
          requestedById: options.requestedBy?.id ?? null,
          dedupeKey,
          payloadJson: clinicalOneSyncPayloadJson(payload),
        },
      });
      await transaction.clinicalOneSyncRun.upsert({
        where: { jobId: job.id },
        update: {},
        create: {
          jobId: job.id,
          studyId: payload.studyId,
          mode: payload.mode,
          source: payload.source,
          execution: payload.execution,
          trigger: payload.trigger,
          mappingVersion: payload.mappingVersion,
          status: job.status,
          windowStart: new Date(payload.windowStart),
          windowEnd: new Date(payload.windowEnd),
        },
      });
      if (options.requestedBy) {
        await transaction.auditLog.create({
          data: {
            actorUserId: options.requestedBy.id,
            action: 'C1_SYNC_ENQUEUE',
            entityType: 'BackgroundJob',
            entityId: job.id,
            afterJson: {
              source: payload.source,
              execution: payload.execution,
              studyId: payload.studyId,
              mode: payload.mode,
              trigger: payload.trigger,
              mappingVersion: payload.mappingVersion,
              windowStart: payload.windowStart,
              windowEnd: payload.windowEnd,
            },
          },
        });
      }
      return job;
    });
  }

  enqueueDailyStatusRecalculation(now = new Date()) {
    if (!statusRecalculationEnabled()) return Promise.resolve(null);
    const slot = statusRecalculationSlot(now);
    if (!slot.due) return Promise.resolve(null);
    return this.enqueueStatusRecalculation({
      asOf: now,
      stageKey: 'stage1',
      dedupeKey: `daily-status:stage1:${slot.dateKey}`,
    });
  }

  claimNext(workerId: string): Promise<BackgroundJob | null> {
    return this.prisma.$transaction(async (transaction) => {
      const jobs = await transaction.$queryRaw<BackgroundJob[]>`
        WITH candidate AS (
          SELECT "id"
          FROM "BackgroundJob"
          WHERE "status" IN ('PENDING'::"JobStatus", 'RETRY_WAIT'::"JobStatus")
            AND "availableAt" <= CURRENT_TIMESTAMP
          ORDER BY "priority" DESC, "createdAt" ASC
          FOR UPDATE SKIP LOCKED
          LIMIT 1
        )
        UPDATE "BackgroundJob" AS job
        SET "status" = 'RUNNING'::"JobStatus",
            "lockedAt" = CURRENT_TIMESTAMP,
            "lockedBy" = ${workerId},
            "heartbeatAt" = CURRENT_TIMESTAMP,
            "startedAt" = COALESCE(job."startedAt", CURRENT_TIMESTAMP),
            "attemptCount" = job."attemptCount" + 1,
            "finishedAt" = NULL
        FROM candidate
        WHERE job."id" = candidate."id"
        RETURNING job.*
      `;
      const job = jobs[0];
      if (!job) return null;
      await transaction.jobAttempt.create({
        data: {
          jobId: job.id,
          attemptNumber: job.attemptCount,
          workerId,
          status: JobStatus.RUNNING,
        },
      });
      await transaction.importBatch.updateMany({
        where: { jobId: job.id },
        data: { status: JobStatus.RUNNING, finishedAt: null },
      });
      return job;
    });
  }

  async updateProgress(
    jobId: string,
    workerId: string,
    processed: number,
    total: number,
    failed: number,
  ) {
    const now = new Date();
    const job = await this.prisma.backgroundJob.findUnique({
      where: { id: jobId },
      select: { attemptCount: true },
    });
    if (!job) throw new NotFoundException('Background job not found');
    const updated = await this.prisma.backgroundJob.updateMany({
      where: { id: jobId, status: JobStatus.RUNNING, lockedBy: workerId },
      data: {
        progressProcessed: Math.max(0, processed),
        progressTotal: Math.max(0, total, processed),
        progressFailed: Math.max(0, failed),
        heartbeatAt: now,
      },
    });
    if (updated.count === 0) {
      throw new Error('Job lease was lost while updating progress');
    }
    await this.prisma.jobAttempt.updateMany({
      where: {
        jobId,
        attemptNumber: job.attemptCount,
        status: JobStatus.RUNNING,
      },
      data: { heartbeatAt: now },
    });
  }

  async heartbeatLease(jobId: string, workerId: string): Promise<boolean> {
    const now = new Date();
    const updated = await this.prisma.backgroundJob.updateMany({
      where: { id: jobId, status: JobStatus.RUNNING, lockedBy: workerId },
      data: { heartbeatAt: now },
    });
    if (updated.count === 0) return false;
    await this.prisma.jobAttempt.updateMany({
      where: {
        jobId,
        workerId,
        status: JobStatus.RUNNING,
      },
      data: { heartbeatAt: now },
    });
    return true;
  }

  async complete(
    jobId: string,
    workerId: string,
    status: JobStatus,
    progress: { total: number; processed: number; failed: number },
  ) {
    if (!TERMINAL_JOB_STATUSES.has(status)) {
      throw new BadRequestException('Job completion requires a terminal status');
    }
    const now = new Date();
    return this.prisma.$transaction(async (transaction) => {
      const current = await transaction.backgroundJob.findUnique({
        where: { id: jobId },
      });
      if (!current) throw new NotFoundException('Background job not found');
      if (current.status !== JobStatus.RUNNING || current.lockedBy !== workerId) {
        throw new Error('Job lease was lost before completion');
      }
      const job = await transaction.backgroundJob.update({
        where: { id: jobId },
        data: {
          status,
          progressTotal: Math.max(progress.total, progress.processed),
          progressProcessed: progress.processed,
          progressFailed: progress.failed,
          heartbeatAt: now,
          lockedAt: null,
          lockedBy: null,
          finishedAt: now,
          lastError: status === JobStatus.FAILED
            ? 'Import failed; inspect the import batch error records'
            : null,
        },
      });
      await transaction.jobAttempt.updateMany({
        where: {
          jobId,
          attemptNumber: current.attemptCount,
          status: JobStatus.RUNNING,
        },
        data: { status, heartbeatAt: now, finishedAt: now },
      });
      await transaction.importBatch.updateMany({
        where: { jobId },
        data: { status, finishedAt: now },
      });
      await transaction.clinicalOneSyncRun.updateMany({
        where: { jobId },
        data: {
          status,
          finishedAt: now,
          lastErrorCode: status === JobStatus.FAILED ? 'JOB_COMPLETION_FAILED' : null,
        },
      });
      return job;
    });
  }

  async fail(jobId: string, workerId: string, error: unknown) {
    const errorMessage = this.errorMessage(error);
    const now = new Date();
    return this.prisma.$transaction(async (transaction) => {
      const current = await transaction.backgroundJob.findUnique({
        where: { id: jobId },
      });
      if (!current) throw new NotFoundException('Background job not found');
      if (current.status !== JobStatus.RUNNING || current.lockedBy !== workerId) {
        throw new Error('Job lease was lost before failure handling');
      }
      const retryable =
        !(error instanceof ClinicalOneSyncError) || error.retryable;
      const shouldRetry =
        retryable && current.attemptCount < current.maxAttempts;
      const status = shouldRetry ? JobStatus.RETRY_WAIT : JobStatus.FAILED;
      const retryDelay = Math.min(
        3600,
        getJobRetryDelaySeconds() * 2 ** Math.max(0, current.attemptCount - 1),
      );
      const availableAt = shouldRetry
        ? new Date(now.getTime() + retryDelay * 1000)
        : now;
      const job = await transaction.backgroundJob.update({
        where: { id: jobId },
        data: {
          status,
          availableAt,
          lockedAt: null,
          lockedBy: null,
          heartbeatAt: now,
          finishedAt: shouldRetry ? null : now,
          lastError: errorMessage,
        },
      });
      await transaction.jobAttempt.updateMany({
        where: {
          jobId,
          attemptNumber: current.attemptCount,
          status: JobStatus.RUNNING,
        },
        data: {
          status: JobStatus.FAILED,
          heartbeatAt: now,
          finishedAt: now,
          errorMessage,
        },
      });
      await transaction.importBatch.updateMany({
        where: { jobId },
        data: {
          status: shouldRetry ? JobStatus.PENDING : JobStatus.FAILED,
          finishedAt: shouldRetry ? null : now,
        },
      });
      const c1Run = await transaction.clinicalOneSyncRun.findUnique({
        where: { jobId },
        select: { id: true, lastErrorCode: true },
      });
      if (c1Run) {
        await transaction.clinicalOneSyncRun.update({
          where: { id: c1Run.id },
          data: {
            status: JobStatus.FAILED,
            finishedAt: now,
            lastErrorCode: c1Run.lastErrorCode ?? 'WORKER_ATTEMPT_FAILED',
          },
        });
      }
      await transaction.clinicalOneSyncCursor.updateMany({
        where: { leaseJobId: jobId },
        data: { leaseJobId: null, leaseExpiresAt: null },
      });
      return job;
    });
  }

  async recoverStaleJobs(): Promise<number> {
    const cutoff = new Date(
      Date.now() - getJobStaleAfterSeconds() * 1000,
    );
    const workerCutoff = new Date(
      Date.now() - getWorkerHealthStaleAfterSeconds() * 1000,
    );
    const staleJobs = await this.prisma.backgroundJob.findMany({
      where: {
        status: JobStatus.RUNNING,
        OR: [
          { heartbeatAt: { lt: cutoff } },
          { heartbeatAt: null, lockedAt: { lt: cutoff } },
        ],
      },
    });
    let recovered = 0;
    for (const job of staleJobs) {
      const changed = await this.recoverStaleJob(job, cutoff, workerCutoff);
      if (changed) recovered += 1;
    }
    return recovered;
  }

  async retry(id: string, user: RequestUser) {
    return this.prisma.$transaction(async (transaction) => {
      const current = await transaction.backgroundJob.findUnique({ where: { id } });
      if (!current) throw new NotFoundException('Background job not found');
      this.assertRetryPermission(current.type, user);
      if (
        current.status !== JobStatus.FAILED &&
        current.status !== JobStatus.CANCELLED
      ) {
        throw new BadRequestException('Only failed or cancelled jobs can be retried');
      }
      if (current.type === BackgroundJobType.C1_INCREMENTAL_SYNC) {
        const payload = parseClinicalOneSyncJobPayload(current.payloadJson);
        const lockKey = `clinical-one-active-job:${payload.studyId}:${payload.mode}`;
        await transaction.$queryRaw`
          SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))::text::text
        `;
        const activeJob = await transaction.backgroundJob.findFirst({
          where: {
            id: { not: current.id },
            type: BackgroundJobType.C1_INCREMENTAL_SYNC,
            status: {
              in: [JobStatus.PENDING, JobStatus.RUNNING, JobStatus.RETRY_WAIT],
            },
            c1SyncRun: {
              is: { studyId: payload.studyId, mode: payload.mode },
            },
          },
          select: { id: true },
        });
        if (activeJob) {
          throw new ConflictException(
            'A Clinical One sync is already queued or running',
          );
        }
        if (payload.source === ClinicalOneSyncSource.API) {
          if (!this.uatAcceptanceProvider) {
            throw new ServiceUnavailableException(
              'Clinical One UAT acceptance is unavailable (UAT_ACCEPTANCE_INVALID)',
            );
          }
          try {
            await this.uatAcceptanceProvider.assertAuthorized(payload);
          } catch (error) {
            const code =
              error instanceof ClinicalOneSyncError
                ? error.code
                : 'UAT_ACCEPTANCE_INVALID';
            throw new ServiceUnavailableException(
              `Clinical One retry is not accepted (${code})`,
            );
          }
        }
      }
      const job = await transaction.backgroundJob.update({
        where: { id },
        data: {
          status: JobStatus.PENDING,
          availableAt: new Date(),
          maxAttempts: Math.max(
            current.maxAttempts,
            current.attemptCount + getJobMaxAttempts(),
          ),
          lockedAt: null,
          lockedBy: null,
          heartbeatAt: null,
          finishedAt: null,
          lastError: null,
        },
      });
      await transaction.importBatch.updateMany({
        where: { jobId: id },
        data: { status: JobStatus.PENDING, finishedAt: null },
      });
      await transaction.clinicalOneSyncRun.updateMany({
        where: { jobId: id },
        data: {
          status: JobStatus.PENDING,
          finishedAt: null,
          lastErrorCode: null,
        },
      });
      await transaction.clinicalOneSyncCursor.updateMany({
        where: { leaseJobId: id },
        data: { leaseJobId: null, leaseExpiresAt: null },
      });
      await transaction.auditLog.create({
        data: {
          actorUserId: user.id,
          action: 'BACKGROUND_JOB_RETRY',
          entityType: 'BackgroundJob',
          entityId: id,
          beforeJson: { status: current.status },
          afterJson: { status: job.status },
        },
      });
      return job;
    });
  }

  private recoverStaleJob(
    job: BackgroundJob,
    cutoff: Date,
    workerCutoff: Date,
  ): Promise<boolean> {
    const retry = job.attemptCount < job.maxAttempts;
    const status = retry ? JobStatus.RETRY_WAIT : JobStatus.FAILED;
    const now = new Date();
    return this.prisma.$transaction(async (transaction) => {
      if (job.lockedBy) {
        const liveOwner = await transaction.workerHeartbeat.findFirst({
          where: {
            workerId: job.lockedBy,
            currentJobId: job.id,
            status: WorkerRuntimeStatus.PROCESSING,
            stoppedAt: null,
            heartbeatAt: { gte: workerCutoff },
          },
          select: { instanceId: true },
        });
        if (liveOwner) return false;
      }
      const changed = await transaction.backgroundJob.updateMany({
        where: {
          id: job.id,
          status: JobStatus.RUNNING,
          lockedBy: job.lockedBy,
          OR: [
            { heartbeatAt: { lt: cutoff } },
            { heartbeatAt: null, lockedAt: { lt: cutoff } },
          ],
        },
        data: {
          status,
          availableAt: now,
          lockedAt: null,
          lockedBy: null,
          finishedAt: retry ? null : now,
          lastError: 'Worker heartbeat expired; job lease recovered',
        },
      });
      if (changed.count === 0) return false;
      await transaction.jobAttempt.updateMany({
        where: {
          jobId: job.id,
          attemptNumber: job.attemptCount,
          status: JobStatus.RUNNING,
        },
        data: {
          status: JobStatus.FAILED,
          finishedAt: now,
          errorMessage: 'Worker heartbeat expired',
        },
      });
      await transaction.importBatch.updateMany({
        where: { jobId: job.id },
        data: {
          status: retry ? JobStatus.PENDING : JobStatus.FAILED,
          finishedAt: retry ? null : now,
        },
      });
      await transaction.clinicalOneSyncRun.updateMany({
        where: { jobId: job.id },
        data: {
          status: JobStatus.FAILED,
          finishedAt: now,
          lastErrorCode: 'WORKER_LEASE_EXPIRED',
        },
      });
      await transaction.clinicalOneSyncCursor.updateMany({
        where: { leaseJobId: job.id },
        data: { leaseJobId: null, leaseExpiresAt: null },
      });
      return true;
    });
  }

  private errorMessage(error: unknown): string {
    const message = error instanceof Error ? error.message : String(error);
    return (message || 'Unknown background job error').slice(0, 4000);
  }

  private assertRetryPermission(type: BackgroundJobType, user: RequestUser): void {
    const requiredPermission =
      type === BackgroundJobType.C1_INCREMENTAL_SYNC
        ? Permission.SYNC_TRIGGER
        : type === BackgroundJobType.RECALCULATE_STATUS
          ? Permission.STATUS_MANAGE
          : Permission.IMPORT_MANAGE;
    const granted = ROLE_PERMISSIONS[user.role] ?? [];
    if (!granted.includes(requiredPermission)) {
      throw new ForbiddenException('Insufficient permission to retry this job type');
    }
  }
}
