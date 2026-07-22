import { Injectable, NotFoundException } from '@nestjs/common';
import { BackgroundJob, JobStatus } from '@prisma/client';
import { PrismaService } from '../prisma.service';
import { FileStorageService } from '../storage/file-storage.service';
import { ImportProcessorService } from './import-processor.service';

@Injectable()
export class ImportJobHandler {
  constructor(
    private readonly prisma: PrismaService,
    private readonly fileStorage: FileStorageService,
    private readonly processor: ImportProcessorService,
  ) {}

  async handle(
    job: BackgroundJob,
    heartbeat: (processed: number, total: number, failed: number) => Promise<void>,
  ) {
    const batch = await this.prisma.importBatch.findUnique({
      where: { jobId: job.id },
      include: { storedFile: true },
    });
    if (!batch?.storedFile) {
      throw new NotFoundException('Import batch or stored file not found');
    }

    await this.prisma.$transaction([
      this.prisma.importError.deleteMany({ where: { importBatchId: batch.id } }),
      this.prisma.importBatch.update({
        where: { id: batch.id },
        data: {
          status: JobStatus.RUNNING,
          totalRows: 0,
          insertedRows: 0,
          updatedRows: 0,
          failedRows: 0,
          finishedAt: null,
        },
      }),
    ]);

    const filePath = this.fileStorage.resolveStorageKey(batch.storedFile.storageKey);
    return this.processor.processFile(
      batch.id,
      filePath,
      batch.fileName,
      batch.fileType,
      batch.importedById,
      ({ processed, total, failed }) => heartbeat(processed, total, failed),
    );
  }
}
