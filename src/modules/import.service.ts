import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { BackgroundJobType, FileType, JobStatus, Prisma } from '@prisma/client';
import { randomUUID } from 'crypto';
import { getJobMaxAttempts } from '../common/config/job.config';
import { RequestUser } from '../common/types/request-user.type';
import { PrismaService } from '../prisma.service';
import {
  FileStorageService,
  InspectedUpload,
} from '../storage/file-storage.service';
import { importErrorSummary } from '../common/utils/sensitive-record.util';

@Injectable()
export class ImportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly fileStorage: FileStorageService,
  ) {}

  async start(
    file: Express.Multer.File,
    mode: string | undefined,
    user: RequestUser,
  ) {
    if (!file) throw new BadRequestException('File is required');
    if (mode && mode.toLowerCase() !== 'async') {
      if (file.path) await this.fileStorage.discardPath(file.path);
      throw new BadRequestException(
        'Synchronous import is no longer supported; submit the job and poll its status',
      );
    }

    let fileType: FileType;
    let inspected: InspectedUpload;
    try {
      fileType = this.fileType(file.originalname || 'upload');
      inspected = await this.fileStorage.inspectUpload(file);
    } catch (error) {
      if (file.path) await this.fileStorage.discardPath(file.path);
      throw error;
    }
    const storedFileId = randomUUID();
    const jobId = randomUUID();
    const batchId = randomUUID();

    try {
      const [, job, batch] = await this.prisma.$transaction([
        this.prisma.storedFile.create({
          data: {
            id: storedFileId,
            ...inspected,
            createdById: user.id,
          },
        }),
        this.prisma.backgroundJob.create({
          data: {
            id: jobId,
            type: BackgroundJobType.IMPORT_CSV,
            status: JobStatus.PENDING,
            maxAttempts: getJobMaxAttempts(),
            requestedById: user.id,
            payloadJson: {
              importBatchId: batchId,
              storedFileId,
            } satisfies Prisma.InputJsonObject,
          },
        }),
        this.prisma.importBatch.create({
          data: {
            id: batchId,
            fileName: inspected.originalName,
            fileType,
            status: JobStatus.PENDING,
            importedById: user.id,
            storedFileId,
            jobId,
          },
        }),
      ]);

      return {
        ...batch,
        jobId: job.id,
        accepted: true,
        mode: 'ASYNC',
      };
    } catch (error) {
      await this.fileStorage.discardPath(file.path);
      throw error;
    }
  }

  listBatches() {
    return this.prisma.importBatch.findMany({
      orderBy: { startedAt: 'desc' },
      take: 50,
      include: {
        job: {
          select: {
            id: true,
            status: true,
            progressTotal: true,
            progressProcessed: true,
            progressFailed: true,
            attemptCount: true,
            maxAttempts: true,
            heartbeatAt: true,
          },
        },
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
    });
  }

  async getBatch(id: string) {
    const batch = await this.prisma.importBatch.findUnique({
      where: { id },
      include: {
        job: { include: { attempts: { orderBy: { attemptNumber: 'asc' } } } },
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
    });
    if (!batch) throw new NotFoundException('Import batch not found');
    return batch;
  }

  async getErrors(id: string) {
    await this.getBatch(id);
    const errors = await this.prisma.importError.findMany({
      where: { importBatchId: id },
      orderBy: { rowNumber: 'asc' },
      take: 500,
    });
    return errors.map(importErrorSummary);
  }

  async getErrorSensitiveDetails(
    importBatchId: string,
    errorId: string,
    user: RequestUser,
  ) {
    const error = await this.prisma.importError.findFirst({
      where: { id: errorId, importBatchId },
    });
    if (!error) throw new NotFoundException('Import error not found');

    await this.prisma.auditLog.create({
      data: {
        actorUserId: user.id,
        action: 'IMPORT_ERROR_SENSITIVE_DETAILS_VIEWED',
        entityType: 'ImportError',
        entityId: error.id,
        reason: 'Authorised user revealed a redacted import error source row',
      },
    });

    return {
      id: error.id,
      importBatchId: error.importBatchId,
      rowNumber: error.rowNumber,
      rawRow: error.rawRow,
    };
  }

  private fileType(name: string): FileType {
    if (name.toLowerCase().endsWith('.csv')) return FileType.CSV;
    throw new BadRequestException(
      'Only Clinical One CSV exports are supported',
    );
  }
}
