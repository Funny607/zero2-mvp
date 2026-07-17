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
    const [totalSubjects, complete, pending, missing, overdue, notApplicable, lastSync, lastImport] = await Promise.all([
      this.prisma.subject.count({ where }),
      this.prisma.subject.count({ where: { ...where, overallStatus: OverallStatus.COMPLETE } }),
      this.prisma.subject.count({ where: { ...where, overallStatus: OverallStatus.PENDING } }),
      this.prisma.subject.count({ where: { ...where, overallStatus: OverallStatus.MISSING } }),
      this.prisma.subject.count({ where: { ...where, overallStatus: OverallStatus.OVERDUE } }),
      this.prisma.subject.count({ where: { ...where, overallStatus: OverallStatus.NOT_APPLICABLE } }),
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
      // A newer file import must not be hidden by an older API sync job.
      lastSyncAt: newestCompletedAt(lastSync?.finishedAt, lastImport?.finishedAt),
    };
  }
}
