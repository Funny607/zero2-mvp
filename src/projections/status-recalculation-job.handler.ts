import { BadRequestException, Injectable } from '@nestjs/common';
import { BackgroundJob, JobStatus } from '@prisma/client';
import {
  getStatusRecalculationBatchSize,
  getStatusRecalculationConcurrency,
} from '../common/config/status-recalculation.config';
import { PrismaService } from '../prisma.service';
import { SubjectsService } from '../modules/subjects.service';
import { STAGE1_KEY } from './stage1-projection.persistence';

type StatusJobPayload = {
  stageKey?: unknown;
  asOf?: unknown;
};

@Injectable()
export class StatusRecalculationJobHandler {
  constructor(
    private readonly prisma: PrismaService,
    private readonly subjects: SubjectsService,
  ) {}

  async handle(
    job: BackgroundJob,
    heartbeat: (processed: number, total: number, failed: number) => Promise<void>,
  ) {
    const payload = (job.payloadJson ?? {}) as StatusJobPayload;
    if (payload.stageKey !== STAGE1_KEY) {
      throw new BadRequestException('Unsupported status-recalculation stage');
    }
    const asOf = new Date(String(payload.asOf ?? ''));
    if (Number.isNaN(asOf.getTime())) {
      throw new BadRequestException('Status-recalculation asOf is invalid');
    }

    const total = await this.prisma.subject.count();
    const batchSize = getStatusRecalculationBatchSize();
    const concurrency = getStatusRecalculationConcurrency();
    let cursor: string | undefined;
    let processed = 0;
    let continuePaging = true;

    while (continuePaging) {
      const subjects = await this.prisma.subject.findMany({
        where: cursor ? { id: { gt: cursor } } : {},
        orderBy: { id: 'asc' },
        take: batchSize,
        select: { id: true },
      });
      if (!subjects.length) break;

      let nextIndex = 0;
      const worker = async () => {
        while (nextIndex < subjects.length) {
          const index = nextIndex;
          nextIndex += 1;
          await this.subjects.recalculateStage1Projection(
            subjects[index].id,
            asOf,
          );
          processed += 1;
        }
      };
      const results = await Promise.allSettled(
        Array.from(
          { length: Math.min(concurrency, subjects.length) },
          () => worker(),
        ),
      );
      const failedWorker = results.find(
        (result): result is PromiseRejectedResult => result.status === 'rejected',
      );
      if (failedWorker) throw failedWorker.reason;
      cursor = subjects.at(-1)?.id;
      await heartbeat(processed, total, 0);
      continuePaging = subjects.length === batchSize;
    }

    return {
      status: JobStatus.SUCCESS,
      total,
      processed,
      failed: 0,
      stageKey: STAGE1_KEY,
      asOf,
    };
  }
}
