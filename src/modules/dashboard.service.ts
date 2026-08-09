import { Injectable } from '@nestjs/common';
import { JobStatus, OverallStatus } from '@prisma/client';
import { PrismaService } from '../prisma.service';

export function newestCompletedAt(
  ...values: Array<Date | null | undefined>
): Date | null {
  return values.reduce<Date | null>((latest, value) => {
    if (!value) return latest;
    if (!latest || value.getTime() > latest.getTime()) return value;
    return latest;
  }, null);
}

@Injectable()
export class DashboardService {
  constructor(private readonly prisma: PrismaService) {}

  async summary() {
    const where = { isHidden: false };
    const [
      totalSubjects,
      complete,
      pending,
      missing,
      overdue,
      notApplicable,
      lastClinicalOneSync,
      lastLegacySync,
      lastImport,
    ] = await Promise.all([
      this.prisma.subject.count({ where }),
      this.prisma.subject.count({ where: { ...where, overallStatus: OverallStatus.COMPLETE } }),
      this.prisma.subject.count({ where: { ...where, overallStatus: OverallStatus.PENDING } }),
      this.prisma.subject.count({ where: { ...where, overallStatus: OverallStatus.MISSING } }),
      this.prisma.subject.count({ where: { ...where, overallStatus: OverallStatus.OVERDUE } }),
      this.prisma.subject.count({ where: { ...where, overallStatus: OverallStatus.NOT_APPLICABLE } }),
      this.prisma.clinicalOneSyncRun.findFirst({
        where: { status: JobStatus.SUCCESS },
        orderBy: [{ finishedAt: 'desc' }, { id: 'desc' }],
        select: { finishedAt: true },
      }),
      this.prisma.syncJob.findFirst({ where: { status: JobStatus.SUCCESS }, orderBy: { finishedAt: 'desc' } }),
      this.prisma.importBatch.findFirst({ where: { status: { in: [JobStatus.SUCCESS, JobStatus.PARTIAL_SUCCESS] } }, orderBy: { finishedAt: 'desc' } }),
    ]);
    return {
      totalSubjects,
      complete,
      pending,
      missing,
      overdue,
      notApplicable,
      // Keep old imports/sync jobs visible while also reporting the durable
      // Clinical One control-plane run introduced after the legacy SyncJob.
      lastSyncAt: newestCompletedAt(
        lastClinicalOneSync?.finishedAt,
        lastLegacySync?.finishedAt,
        lastImport?.finishedAt,
      ),
    };
  }
}
