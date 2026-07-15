import { Injectable } from '@nestjs/common';
import { JobStatus, OverallStatus } from '@prisma/client';
import { PrismaService } from '../prisma.service';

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
      lastSyncAt: lastSync?.finishedAt ?? lastImport?.finishedAt ?? null,
    };
  }
}
