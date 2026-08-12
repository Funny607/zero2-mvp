import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { JobStatus, OverallStatus, Prisma, TrafficLight } from '@prisma/client';
import { makeTypedValue, readTypedValue } from '../common/utils/value.util';
import { RequestUser } from '../common/types/request-user.type';
import { makeJsonSafeRow } from '../modules/c1-import-mapping';
import { PrismaService } from '../prisma.service';
import { ReportListQueryDto } from './reports.dto';
import {
  calculateStage2Status,
  projectStage2DraftReports,
  STAGE2_DRAFT_RULE_VERSION,
  STAGE2_KEY,
  Stage2DraftField,
  Stage2DraftReport,
} from './stage2-draft.projection';

type DatabaseClient = PrismaService | Prisma.TransactionClient;

const REPORT_INCLUDE: Prisma.ReportInstanceInclude = {
  subject: { select: { id: true, subjectNumber: true } },
  fields: {
    where: { isDashboardVisible: true },
    orderBy: [{ displayOrder: 'asc' }, { fieldKey: 'asc' }],
  },
};

function isoOrNull(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function typedColumns(field: Stage2DraftField) {
  const typed = makeTypedValue(field.valueType, field.value);
  return {
    valueText: null,
    valueDate: null,
    valueNumber: null,
    valueBoolean: null,
    valueJson: Prisma.DbNull,
    ...typed,
  };
}

function reportSummary(report: {
  sourceKey: string;
  reportType: string;
  repeatInstance: string;
  overallStatus: OverallStatus;
  sourceChecksum: string;
}) {
  return {
    sourceKey: report.sourceKey,
    reportType: report.reportType,
    repeatInstance: report.repeatInstance,
    overallStatus: report.overallStatus,
    sourceChecksum: report.sourceChecksum,
  };
}

function mapReportField(field: any) {
  const value = readTypedValue(field);
  return {
    key: field.fieldKey,
    sourceFieldId: field.sourceFieldId ?? null,
    label: field.label,
    sourceType: field.sourceType,
    valueType: field.valueType,
    value: value instanceof Date ? isoOrNull(value) : value,
    status: field.fieldStatus,
    required: field.isRequired,
    editable: false,
    displayOrder: field.displayOrder,
    sourceRawEventId: field.sourceRawEventId ?? null,
    sourceUpdatedAt: isoOrNull(field.sourceUpdatedAt),
    ruleVersion: field.ruleVersion,
  };
}

@Injectable()
export class ReportsService {
  constructor(private readonly prisma: PrismaService) {}

  async listForSubject(subjectId: string, query: ReportListQueryDto) {
    const subject = await this.prisma.subject.findUnique({
      where: { id: subjectId },
      select: { id: true, subjectNumber: true },
    });
    if (!subject) throw new NotFoundException('Subject not found');

    const where: Prisma.ReportInstanceWhereInput = {
      subjectId,
      ...(query.reportType
        ? { reportType: { contains: query.reportType.trim(), mode: 'insensitive' } }
        : {}),
      ...(query.status ? { overallStatus: query.status } : {}),
      ...(query.pendingFollowUp === undefined
        ? {}
        : { pendingFollowUp: query.pendingFollowUp }),
    };
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 25;
    const [total, subjectReportCount, reports, persistedStage] =
      await this.prisma.$transaction([
        this.prisma.reportInstance.count({ where }),
        this.prisma.reportInstance.count({ where: { subjectId } }),
        this.prisma.reportInstance.findMany({
          where,
          include: REPORT_INCLUDE,
          orderBy: [
            { issueDate: { sort: 'desc', nulls: 'last' } },
            { reportType: 'asc' },
            { repeatInstance: 'asc' },
          ],
          skip: (page - 1) * pageSize,
          take: pageSize,
        }),
        this.prisma.subjectStageStatus.findUnique({
          where: { subjectId_stageKey: { subjectId, stageKey: STAGE2_KEY } },
        }),
      ]);
    const emptyStage = calculateStage2Status([]);
    const stage = persistedStage ?? {
      subjectId,
      stageKey: STAGE2_KEY,
      overallStatus: emptyStage.overallStatus,
      trafficLight: emptyStage.trafficLight,
      missingCount: emptyStage.missingCount,
      pendingCount: emptyStage.pendingCount,
      completeCount: emptyStage.completeCount,
      overdueCount: emptyStage.overdueCount,
      notApplicableCount: emptyStage.notApplicableCount,
      requiredCount: emptyStage.requiredCount,
      dueDate: null,
      fieldStatusesJson: emptyStage.fieldStatuses,
      calculatedAt: null,
      ruleVersion: STAGE2_DRAFT_RULE_VERSION,
    };

    return {
      subject,
      stage,
      emptyState:
        subjectReportCount === 0 ? OverallStatus.NOT_APPLICABLE : null,
      subjectReportCount,
      clinicalFieldsReadOnly: true,
      data: reports.map((report) => this.mapReport(report)),
      pagination: {
        page,
        pageSize,
        total,
        totalPages: Math.ceil(total / pageSize),
      },
    };
  }

  async detail(reportId: string) {
    const report = await this.prisma.reportInstance.findUnique({
      where: { id: reportId },
      include: REPORT_INCLUDE,
    });
    if (!report) throw new NotFoundException('Report instance not found');
    return {
      clinicalFieldsReadOnly: true,
      report: this.mapReport(report),
    };
  }

  async rebuildSubject(subjectId: string, user: RequestUser) {
    const requestedAt = new Date();
    return this.projectLockedRows({
      subjectWhere: { id: subjectId },
      notFoundMessage: 'Subject not found',
      user,
      asOf: requestedAt,
      loadRows: (tx, subject) => this.loadStoredRows(tx, subject.id),
    });
  }

  async projectC1Rows(
    subjectNumber: string,
    rows: any[],
    user?: RequestUser,
    asOf = new Date(),
    database?: Prisma.TransactionClient,
  ) {
    return this.projectLockedRows({
      subjectWhere: { subjectNumber },
      notFoundMessage: 'Subject not found after C1 import',
      user,
      asOf,
      loadRows: async () => rows,
    }, database);
  }

  private projectLockedRows(options: {
    subjectWhere: Prisma.SubjectWhereUniqueInput;
    notFoundMessage: string;
    user?: RequestUser;
    asOf: Date;
    loadRows: (
      tx: Prisma.TransactionClient,
      subject: { id: string; subjectNumber: string },
    ) => Promise<any[]>;
  }, database?: Prisma.TransactionClient) {
    const project = async (tx: Prisma.TransactionClient) => {
        const subject = await tx.subject.findUnique({
          where: options.subjectWhere,
          select: { id: true, subjectNumber: true },
        });
        if (!subject) {
          throw new NotFoundException(options.notFoundMessage);
        }
        await this.lockSubject(tx, subject.id);
        const rows = await options.loadRows(tx, subject);
        const drafts = projectStage2DraftReports(rows);
        const stage = calculateStage2Status(drafts);
        const { asOf, user } = options;

        const currentStage = await tx.subjectStageStatus.findUnique({
          where: {
            subjectId_stageKey: { subjectId: subject.id, stageKey: STAGE2_KEY },
          },
        });
        if (
          currentStage?.calculatedAt &&
          currentStage.calculatedAt.getTime() >= asOf.getTime()
        ) {
          const reportCount = await tx.reportInstance.count({
            where: { subjectId: subject.id },
          });
          const currentStatus = this.persistedStageSnapshot(currentStage);
          if (user) {
            await tx.auditLog.create({
              data: {
                actorUserId: user.id,
                subjectId: subject.id,
                action: 'STAGE2_REPORTS_REBUILD_SKIPPED_STALE',
                entityType: 'SubjectStage2Reports',
                entityId: subject.id,
                afterJson: makeJsonSafeRow({
                  requestedAt: asOf,
                  currentCalculatedAt: currentStage.calculatedAt,
                  sourceRowCount: rows.length,
                  reportCount,
                }),
                reason: 'Skipped stale Stage 2 source snapshot',
              },
            });
          }
          return {
            subjectId: subject.id,
            subjectNumber: subject.subjectNumber,
            stageKey: STAGE2_KEY,
            ruleVersion: currentStage.ruleVersion,
            sourceRowCount: rows.length,
            reportCount,
            skippedAsStale: true,
            changes: {
              created: 0,
              updated: 0,
              deleted: 0,
              unchanged: reportCount,
            },
            stage: currentStatus,
          };
        }

        const existing = await tx.reportInstance.findMany({
          where: { subjectId: subject.id },
          select: {
            id: true,
            sourceKey: true,
            reportType: true,
            repeatInstance: true,
            overallStatus: true,
            sourceChecksum: true,
            ruleVersion: true,
          },
        });
        const existingByKey = new Map(existing.map((report) => [report.sourceKey, report]));
        const rawEventByHash = await this.rawEventIds(tx, drafts);
        let created = 0;
        let updated = 0;
        let unchanged = 0;

        for (const draft of drafts) {
          const current = existingByKey.get(draft.sourceKey);
          if (
            current?.sourceChecksum === draft.sourceChecksum &&
            current.ruleVersion === STAGE2_DRAFT_RULE_VERSION
          ) {
            unchanged += 1;
            continue;
          }
          const report = await tx.reportInstance.upsert({
            where: {
              subjectId_sourceKey: {
                subjectId: subject.id,
                sourceKey: draft.sourceKey,
              },
            },
            update: {
              ...this.reportColumns(draft, asOf),
              revision: { increment: 1 },
            },
            create: {
              subjectId: subject.id,
              ...this.reportColumns(draft, asOf),
            },
            select: { id: true },
          });
          await tx.reportFieldValue.deleteMany({
            where: { reportInstanceId: report.id },
          });
          if (draft.fields.length > 0) {
            await tx.reportFieldValue.createMany({
              data: draft.fields.map((field) => ({
                reportInstanceId: report.id,
                fieldKey: field.fieldKey,
                sourceFieldId: field.sourceFieldId,
                label: field.label,
                sourceType: field.sourceType,
                valueType: field.valueType,
                ...typedColumns(field),
                fieldStatus: field.fieldStatus,
                isRequired: field.isRequired,
                isDashboardVisible: field.isDashboardVisible,
                displayOrder: field.displayOrder,
                sourceRawEventId: field.sourceRowHash
                  ? rawEventByHash.get(field.sourceRowHash) ?? null
                  : null,
                sourceUpdatedAt: field.sourceUpdatedAt,
                projectedAt: asOf,
                ruleVersion: STAGE2_DRAFT_RULE_VERSION,
              })),
            });
          }
          if (current) updated += 1;
          else created += 1;
        }

        const projectedKeys = new Set(drafts.map((draft) => draft.sourceKey));
        const staleIds = existing
          .filter((report) => !projectedKeys.has(report.sourceKey))
          .map((report) => report.id);
        if (staleIds.length > 0) {
          await tx.reportInstance.deleteMany({ where: { id: { in: staleIds } } });
        }

        await tx.subjectStageStatus.upsert({
          where: {
            subjectId_stageKey: { subjectId: subject.id, stageKey: STAGE2_KEY },
          },
          update: {
            ...this.stageColumns(stage, asOf),
          },
          create: {
            subjectId: subject.id,
            stageKey: STAGE2_KEY,
            ...this.stageColumns(stage, asOf),
          },
        });

        if (user) {
          await tx.auditLog.create({
            data: {
              actorUserId: user.id,
              subjectId: subject.id,
              action: 'STAGE2_REPORTS_REBUILD',
              entityType: 'SubjectStage2Reports',
              entityId: subject.id,
              beforeJson: makeJsonSafeRow({
                reports: existing.map(reportSummary),
              }),
              afterJson: makeJsonSafeRow({
                reports: drafts.map(reportSummary),
                stage,
                sourceRowCount: rows.length,
                changes: {
                  created,
                  updated,
                  deleted: staleIds.length,
                  unchanged,
                },
              }),
              reason: 'Rebuilt from stored Clinical One source events',
            },
          });
        }

        return {
          subjectId: subject.id,
          subjectNumber: subject.subjectNumber,
          stageKey: STAGE2_KEY,
          ruleVersion: STAGE2_DRAFT_RULE_VERSION,
          sourceRowCount: rows.length,
          reportCount: drafts.length,
          skippedAsStale: false,
          changes: {
            created,
            updated,
            deleted: staleIds.length,
            unchanged,
          },
          stage,
        };
    };
    if (database) return project(database);
    return this.prisma.$transaction(
      (tx) => project(tx),
      { maxWait: 5000, timeout: 30000 },
    );
  }

  private reportColumns(draft: Stage2DraftReport, asOf: Date) {
    return {
      sourceEventId: draft.sourceEventId,
      sourceFormId: draft.sourceFormId,
      reportType: draft.reportType,
      repeatInstance: draft.repeatInstance,
      sourceKey: draft.sourceKey,
      sourceVisitTitle: draft.sourceVisitTitle,
      sourceFormTitle: draft.sourceFormTitle,
      issueDate: draft.issueDate,
      sentToSiteDate: draft.sentToSiteDate,
      pendingFollowUp: draft.pendingFollowUp,
      overallStatus: draft.overallStatus,
      trafficLight: draft.trafficLight,
      sourceChecksum: draft.sourceChecksum,
      sourceUpdatedAt: draft.sourceUpdatedAt,
      projectedAt: asOf,
      ruleVersion: STAGE2_DRAFT_RULE_VERSION,
    };
  }

  private persistedStageSnapshot(stage: {
    overallStatus: OverallStatus;
    trafficLight: TrafficLight;
    missingCount: number;
    pendingCount: number;
    completeCount: number;
    overdueCount: number;
    notApplicableCount: number;
    requiredCount: number;
    fieldStatusesJson: unknown;
  }): ReturnType<typeof calculateStage2Status> {
    const fieldStatuses =
      stage.fieldStatusesJson && typeof stage.fieldStatusesJson === 'object'
        ? (stage.fieldStatusesJson as Record<string, OverallStatus>)
        : {};
    return {
      overallStatus: stage.overallStatus,
      trafficLight: stage.trafficLight,
      missingCount: stage.missingCount,
      pendingCount: stage.pendingCount,
      completeCount: stage.completeCount,
      overdueCount: stage.overdueCount,
      notApplicableCount: stage.notApplicableCount,
      requiredCount: stage.requiredCount,
      dueDate: null,
      fieldStatuses,
    };
  }

  private stageColumns(
    stage: ReturnType<typeof calculateStage2Status>,
    asOf: Date,
  ) {
    return {
      overallStatus: stage.overallStatus,
      trafficLight: stage.trafficLight,
      missingCount: stage.missingCount,
      pendingCount: stage.pendingCount,
      completeCount: stage.completeCount,
      overdueCount: stage.overdueCount,
      notApplicableCount: stage.notApplicableCount,
      requiredCount: stage.requiredCount,
      dueDate: stage.dueDate,
      fieldStatusesJson: stage.fieldStatuses,
      calculatedAt: asOf,
      ruleVersion: STAGE2_DRAFT_RULE_VERSION,
    };
  }

  private async rawEventIds(
    db: DatabaseClient,
    reports: Stage2DraftReport[],
  ): Promise<Map<string, string>> {
    const hashes = [
      ...new Set(
        reports.flatMap((report) =>
          report.fields
            .map((field) => field.sourceRowHash)
            .filter((hash): hash is string => Boolean(hash)),
        ),
      ),
    ];
    if (hashes.length === 0) return new Map();
    const events = await db.rawC1Event.findMany({
      where: { sourceRowHash: { in: hashes } },
      select: { id: true, sourceRowHash: true },
    });
    return new Map(
      events
        .filter((event) => event.sourceRowHash)
        .map((event) => [event.sourceRowHash as string, event.id]),
    );
  }

  private async loadStoredRows(
    db: Prisma.TransactionClient,
    subjectId: string,
  ): Promise<any[]> {
    const activeImport = await db.importBatch.findFirst({
      where: {
        status: {
          in: [JobStatus.PENDING, JobStatus.RUNNING, JobStatus.RETRY_WAIT],
        },
        observations: { some: { rawEvent: { subjectId } } },
      },
      select: { id: true, status: true },
    });
    if (activeImport) {
      throw new ConflictException(
        'Stage 2 reports cannot be rebuilt while a source import is in progress',
      );
    }

    const latestObservedBatch = await db.importBatch.findFirst({
      where: {
        status: JobStatus.SUCCESS,
        observations: {
          some: { rawEvent: { subjectId, questionLabel: { not: null } } },
        },
      },
      orderBy: [{ finishedAt: 'desc' }, { startedAt: 'desc' }, { id: 'desc' }],
      select: { id: true },
    });
    if (latestObservedBatch) {
      const observations = await db.rawEventObservation.findMany({
        where: {
          importBatchId: latestObservedBatch.id,
          rawEvent: { subjectId },
        },
        orderBy: { sourceRowNumber: 'asc' },
        select: {
          sourceRowNumber: true,
          rawEvent: { select: { rawJson: true, sourceRowHash: true } },
        },
      });
      if (observations.length > 0) {
        return observations.map((observation) => ({
          ...(observation.rawEvent.rawJson as Record<string, unknown>),
          __sourceRowNumber: observation.sourceRowNumber,
          __sourceRowHash: observation.rawEvent.sourceRowHash,
        }));
      }
    }

    // Compatibility fallback for Sprint 1 rows created before observation
    // lineage existed. New imports always use the exact observation order.
    const events = await db.rawC1Event.findMany({
      where: { subjectId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: { rawJson: true, sourceRowHash: true },
    });
    return events.map((event, index) => ({
      ...(event.rawJson as Record<string, unknown>),
      __sourceRowNumber: index + 1,
      __sourceRowHash: event.sourceRowHash,
    }));
  }

  private lockSubject(db: DatabaseClient, subjectId: string) {
    return db.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "Subject"
      WHERE "id" = ${subjectId}
      FOR UPDATE
    `;
  }

  private mapReport(report: any) {
    return {
      id: report.id,
      subject: report.subject,
      identity: {
        sourceEventId: report.sourceEventId,
        eventIdentitySource: this.identitySource(
          report.sourceEventId,
          report.sourceVisitTitle,
        ),
        sourceFormId: report.sourceFormId,
        formIdentitySource: this.identitySource(
          report.sourceFormId,
          report.sourceFormTitle,
        ),
        reportType: report.reportType,
        repeatInstance: report.repeatInstance,
        sourceKey: report.sourceKey,
      },
      reportType: report.reportType,
      issueDate: isoOrNull(report.issueDate),
      sentToSiteDate: isoOrNull(report.sentToSiteDate),
      pendingFollowUp: report.pendingFollowUp,
      overallStatus: report.overallStatus,
      trafficLight: report.trafficLight,
      sourceVisitTitle: report.sourceVisitTitle ?? null,
      sourceFormTitle: report.sourceFormTitle ?? null,
      sourceUpdatedAt: isoOrNull(report.sourceUpdatedAt),
      projectedAt: isoOrNull(report.projectedAt),
      ruleVersion: report.ruleVersion,
      revision: report.revision,
      createdAt: isoOrNull(report.createdAt),
      updatedAt: isoOrNull(report.updatedAt),
      fields: (report.fields ?? []).map(mapReportField),
    };
  }

  private identitySource(identity: string, title: string | null | undefined) {
    if (title && identity === title) return 'TITLE_FALLBACK';
    if (identity.startsWith('unknown-')) return 'SYNTHETIC_FALLBACK';
    return 'ID';
  }
}
