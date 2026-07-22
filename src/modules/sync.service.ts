import { Injectable, NotImplementedException } from '@nestjs/common';
import { JobStatus } from '@prisma/client';
import { PrismaService } from '../prisma.service';
import { SubjectsService } from './subjects.service';
import { RequestUser } from '../common/types/request-user.type';

@Injectable()
export class SyncService {
  constructor(private readonly prisma: PrismaService, private readonly subjectsService: SubjectsService) {}

  async refresh(user: RequestUser, body: any) {
    const mockEnabled =
      process.env.NODE_ENV !== 'production' &&
      process.env.MOCK_C1_SYNC?.trim().toLowerCase() === 'true';
    if (!mockEnabled) {
      throw new NotImplementedException(
        'Clinical One automatic sync is not enabled. Use the approved CSV import path.',
      );
    }
    const job = await this.prisma.syncJob.create({
      data: { mode: body?.mode ?? 'mock', status: JobStatus.RUNNING, triggeredById: user.id, message: 'Mock C1 sync started' },
    });

    const mockRows = [
      { subjectNumber: 'Z08-0001', site: "Z08 - Women and Children's Hospital Adelaide Site", registrationDate: '2026-03-20', 'NCC Comments': 'Mock C1 sync comment 1' },
      { subjectNumber: 'Z08-0002', site: "Z08 - Women and Children's Hospital Adelaide Site", registrationDate: '2026-03-21', 'NCC Comments': 'Mock C1 sync comment 2' },
      { subjectNumber: 'Z08-0003', site: "Z08 - Women and Children's Hospital Adelaide Site", registrationDate: '2026-03-22', 'NCC Comments': 'Mock C1 sync comment 3' },
    ];

    for (const row of mockRows) {
      await this.subjectsService.upsertSubjectFromImport(row, user.id, undefined);
    }

    await this.prisma.syncLog.create({ data: { syncJobId: job.id, level: 'INFO', message: 'Mock sync imported 3 subjects' } });
    return this.prisma.syncJob.update({
      where: { id: job.id },
      data: { status: JobStatus.SUCCESS, totalEvents: mockRows.length, finishedAt: new Date(), message: 'Mock C1 sync complete' },
    });
  }

  jobs() {
    return this.prisma.syncJob.findMany({ orderBy: { startedAt: 'desc' }, take: 50 });
  }

  logs() {
    return this.prisma.syncLog.findMany({ orderBy: { createdAt: 'desc' }, take: 100 });
  }
}
