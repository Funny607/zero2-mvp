import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { auditSummary } from '../common/utils/sensitive-record.util';

const LOG_FORMAT = 'zero2-structured-operational-log.v1';

type LogFile = {
  name: string;
  mimeType: 'text/plain';
  sizeBytes: number;
  updatedAt: Date | string;
};

function scrubLogText(value: string | null | undefined): string | null {
  if (!value) return null;
  return value
    .slice(0, 4_000)
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [REDACTED]')
    .replace(
      /((?:client[_-]?secret|access[_-]?token|authorization|password)\s*[:=]\s*)[^\s,;}]+/gi,
      '$1[REDACTED]',
    );
}

function jsonLine(value: Record<string, unknown>): string {
  return JSON.stringify(value);
}

function logDocument(lines: Array<Record<string, unknown>>): string {
  return [
    `# ${LOG_FORMAT}`,
    '# Generated from durable ZERO2 database records. Sensitive snapshots and credentials are excluded.',
    ...lines.map(jsonLine),
    '',
  ].join('\n');
}

function fileFor(name: string, content: string, updatedAt: Date | string): LogFile {
  return {
    name,
    mimeType: 'text/plain',
    sizeBytes: Buffer.byteLength(content, 'utf8'),
    updatedAt,
  };
}

@Injectable()
export class EntityLogService {
  constructor(private readonly prisma: PrismaService) {}

  async auditDetail(id: string) {
    const entry = await this.auditRecord(id);
    const file = this.renderAuditRecord(entry);
    return {
      ...auditSummary(entry),
      actor: entry.actorUser
        ? {
            id: entry.actorUser.id,
            email: entry.actorUser.email,
            name: entry.actorUser.name,
          }
        : null,
      subject: entry.subject
        ? {
            id: entry.subject.id,
            subjectNumber: entry.subject.subjectNumber,
          }
        : null,
      details: {
        action: entry.action,
        entityType: entry.entityType,
        entityId: entry.entityId,
        reason: entry.reason,
        hasBeforeSnapshot: entry.beforeJson != null,
        hasAfterSnapshot: entry.afterJson != null,
      },
      logFolder: this.folder(
        `zero2://logs/audit/${entry.id}`,
        fileFor(this.auditFileName(entry.id), file, entry.createdAt),
      ),
    };
  }

  async auditFolder(id: string) {
    const entry = await this.auditRecord(id);
    const content = this.renderAuditRecord(entry);
    return this.folder(
      `zero2://logs/audit/${entry.id}`,
      fileFor(this.auditFileName(entry.id), content, entry.createdAt),
    );
  }

  async auditLog(id: string, fileName: string): Promise<string> {
    const entry = await this.auditRecord(id);
    if (fileName !== this.auditFileName(entry.id)) {
      throw new NotFoundException('Audit log file not found');
    }
    return this.renderAuditRecord(entry);
  }

  async jobFolder(id: string) {
    const job = await this.jobRecord(id);
    const content = this.renderJobRecord(job);
    return this.folder(
      `zero2://logs/background-jobs/${job.id}`,
      fileFor(this.jobFileName(job.id), content, job.finishedAt ?? job.createdAt),
    );
  }

  async jobLog(id: string, fileName: string): Promise<string> {
    const job = await this.jobRecord(id);
    if (fileName !== this.jobFileName(job.id)) {
      throw new NotFoundException('Background job log file not found');
    }
    return this.renderJobRecord(job);
  }

  private auditRecord(id: string) {
    return this.prisma.auditLog
      .findUnique({
        where: { id },
        include: {
          actorUser: { select: { id: true, email: true, name: true } },
          subject: { select: { id: true, subjectNumber: true } },
        },
      })
      .then((entry) => {
        if (!entry) throw new NotFoundException('Audit entry not found');
        return entry;
      });
  }

  private jobRecord(id: string) {
    return this.prisma.backgroundJob
      .findUnique({
        where: { id },
        include: {
          attempts: { orderBy: { attemptNumber: 'asc' } },
          importBatch: {
            select: {
              id: true,
              fileName: true,
              status: true,
              totalRows: true,
              insertedRows: true,
              updatedRows: true,
              failedRows: true,
              startedAt: true,
              finishedAt: true,
            },
          },
          c1SyncRun: {
            include: {
              errors: { orderBy: [{ attemptNumber: 'asc' }, { createdAt: 'asc' }] },
            },
          },
        },
      })
      .then((job) => {
        if (!job) throw new NotFoundException('Background job not found');
        return job;
      });
  }

  private renderAuditRecord(
    entry: Awaited<ReturnType<EntityLogService['auditRecord']>>,
  ): string {
    return logDocument([
      {
        timestamp: new Date(entry.createdAt).toISOString(),
        level: 'INFO',
        event: 'AUDIT_EVENT',
        auditId: entry.id,
        action: entry.action,
        actorUserId: entry.actorUserId,
        actorEmail: entry.actorUser?.email ?? null,
        subjectId: entry.subjectId,
        subjectNumber: entry.subject?.subjectNumber ?? null,
        entityType: entry.entityType,
        entityId: entry.entityId,
        reason: scrubLogText(entry.reason),
        sensitiveSnapshotsExcluded: true,
        hasBeforeSnapshot: entry.beforeJson != null,
        hasAfterSnapshot: entry.afterJson != null,
      },
    ]);
  }

  private renderJobRecord(
    job: Awaited<ReturnType<EntityLogService['jobRecord']>>,
  ): string {
    const lines: Array<Record<string, unknown>> = [
      {
        timestamp: new Date(job.createdAt).toISOString(),
        level: 'INFO',
        event: 'BACKGROUND_JOB_CREATED',
        jobId: job.id,
        type: job.type,
        status: job.status,
        requestedById: job.requestedById,
        progress: {
          total: job.progressTotal,
          processed: job.progressProcessed,
          failed: job.progressFailed,
        },
        attemptCount: job.attemptCount,
        maxAttempts: job.maxAttempts,
      },
      ...job.attempts.map((attempt) => ({
        timestamp: new Date(attempt.startedAt).toISOString(),
        level: attempt.status === 'FAILED' ? 'ERROR' : 'INFO',
        event: 'BACKGROUND_JOB_ATTEMPT',
        jobId: job.id,
        attemptNumber: attempt.attemptNumber,
        status: attempt.status,
        workerId: attempt.workerId,
        startedAt: attempt.startedAt,
        heartbeatAt: attempt.heartbeatAt,
        finishedAt: attempt.finishedAt,
        error: scrubLogText(attempt.errorMessage),
      })),
    ];

    if (job.importBatch) {
      lines.push({
        timestamp: new Date(
          job.importBatch.finishedAt ?? job.importBatch.startedAt ?? job.createdAt,
        ).toISOString(),
        level: job.importBatch.failedRows > 0 ? 'WARNING' : 'INFO',
        event: 'IMPORT_BATCH_SUMMARY',
        jobId: job.id,
        batchId: job.importBatch.id,
        fileName: job.importBatch.fileName,
        status: job.importBatch.status,
        totalRows: job.importBatch.totalRows,
        insertedRows: job.importBatch.insertedRows,
        updatedRows: job.importBatch.updatedRows,
        failedRows: job.importBatch.failedRows,
      });
    }

    if (job.c1SyncRun) {
      const run = job.c1SyncRun;
      lines.push({
        timestamp: new Date(run.finishedAt ?? run.startedAt ?? run.createdAt).toISOString(),
        level: run.status === 'FAILED' ? 'ERROR' : 'INFO',
        event: 'CLINICAL_ONE_SYNC_SUMMARY',
        jobId: job.id,
        runId: run.id,
        source: run.source,
        execution: run.execution,
        trigger: run.trigger,
        mappingVersion: run.mappingVersion,
        status: run.status,
        windowStart: run.windowStart,
        windowEnd: run.windowEnd,
        discoveredSubjects: run.discoveredSubjects,
        processedSubjects: run.processedSubjects,
        failedSubjects: run.failedSubjects,
        changedSnapshots: run.changedSnapshots,
        unchangedSnapshots: run.unchangedSnapshots,
        lastErrorCode: run.lastErrorCode,
      });
      for (const error of run.errors) {
        lines.push({
          timestamp: new Date(error.createdAt).toISOString(),
          level: 'ERROR',
          event: 'CLINICAL_ONE_SYNC_ERROR',
          jobId: job.id,
          runId: run.id,
          attemptNumber: error.attemptNumber,
          phase: error.phase,
          errorCode: error.errorCode,
          retryable: error.retryable,
          subjectReferenceExcluded: true,
        });
      }
    }

    lines.push({
      timestamp: new Date(job.finishedAt ?? job.createdAt).toISOString(),
      level: job.status === 'FAILED' ? 'ERROR' : 'INFO',
      event: 'BACKGROUND_JOB_CURRENT_STATE',
      jobId: job.id,
      status: job.status,
      startedAt: job.startedAt,
      heartbeatAt: job.heartbeatAt,
      finishedAt: job.finishedAt,
      lastError: scrubLogText(job.lastError),
    });

    return logDocument(lines);
  }

  private folder(path: string, file: LogFile) {
    return {
      kind: 'VIRTUAL_READ_ONLY' as const,
      path,
      files: [file],
    };
  }

  private auditFileName(id: string): string {
    return `audit-${id}.log`;
  }

  private jobFileName(id: string): string {
    return `background-job-${id}.log`;
  }
}
