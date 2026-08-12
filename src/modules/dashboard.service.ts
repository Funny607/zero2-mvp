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
      subjectsWithUnknownSite,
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
      this.prisma.subject.count({
        where: {
          ...where,
          OR: [{ siteId: null }, { site: { code: 'UNKNOWN' } }],
        },
      }),
      this.prisma.clinicalOneSyncRun.findFirst({
        where: { status: JobStatus.SUCCESS },
        orderBy: [{ finishedAt: 'desc' }, { id: 'desc' }],
        select: { finishedAt: true },
      }),
      this.prisma.syncJob.findFirst({ where: { status: JobStatus.SUCCESS }, orderBy: { finishedAt: 'desc' } }),
      this.prisma.importBatch.findFirst({ where: { status: { in: [JobStatus.SUCCESS, JobStatus.PARTIAL_SUCCESS] } }, orderBy: { finishedAt: 'desc' } }),
    ]);
    const latestClinicalOneSyncAt = newestCompletedAt(
      lastClinicalOneSync?.finishedAt,
      lastLegacySync?.finishedAt,
    );
    const latestCsvImportAt = lastImport?.finishedAt ?? null;
    const latestDataRefreshAt = newestCompletedAt(
      latestClinicalOneSyncAt,
      latestCsvImportAt,
    );
    return {
      totalSubjects,
      complete,
      pending,
      missing,
      overdue,
      notApplicable,
      subjectsWithUnknownSite,
      siteMappingComplete: subjectsWithUnknownSite === 0,
      latestClinicalOneSyncAt,
      latestCsvImportAt,
      latestDataRefreshAt,
      // Compatibility alias for older UAT/report consumers. Its explicit
      // meaning is now "latest data refresh", not "Clinical One sync".
      lastSyncAt: latestDataRefreshAt,
    };
  }
}
