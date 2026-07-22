import { OverallStatus } from '@prisma/client';
import { ConflictException } from '@nestjs/common';
import { ReportsService } from './reports.service';
import {
  projectStage2DraftReports,
  STAGE2_DRAFT_RULE_VERSION,
} from './stage2-draft.projection';

const user = { id: 'user-1', email: 'admin@zero2.local', role: 'ADMIN' } as any;

function row(overrides: Record<string, unknown> = {}) {
  return {
    'Subject Number': 'Z08-0001',
    'Visit/Event ID': 'event-10',
    'Visit/Event Title': 'ZERO Reports',
    'Form ID': 'form-20',
    'Form Title': 'ZERO Report Tracking',
    'Repeating Section Number': '1',
    'Question Label': 'Report Type',
    'Type of Change': 'CREATED',
    'Date & Time': '01-Jul-2026 10:00',
    Value: 'Molecular Report',
    ...overrides,
  };
}

function transaction(overrides: Record<string, any> = {}) {
  return {
    $queryRaw: jest.fn().mockResolvedValue([]),
    subject: {
      findUnique: jest.fn().mockResolvedValue({
        id: 'subject-1',
        subjectNumber: 'Z08-0001',
      }),
    },
    reportInstance: {
      findMany: jest.fn().mockResolvedValue([]),
      count: jest.fn().mockResolvedValue(0),
      upsert: jest
        .fn()
        .mockImplementation(({ create }: any) => ({ id: `report-${create.sourceKey}` })),
      deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
    },
    reportFieldValue: {
      deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
      createMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    importBatch: { findFirst: jest.fn().mockResolvedValue(null) },
    rawEventObservation: { findMany: jest.fn().mockResolvedValue([]) },
    rawC1Event: { findMany: jest.fn().mockResolvedValue([]) },
    subjectStageStatus: {
      findUnique: jest.fn().mockResolvedValue(null),
      upsert: jest.fn().mockResolvedValue({}),
    },
    auditLog: { create: jest.fn().mockResolvedValue({}) },
    ...overrides,
  };
}

describe('ReportsService', () => {
  it('locks the subject before reading raw events for a manual rebuild', async () => {
    const tx = transaction();
    const service = new ReportsService({ $transaction: (callback: any) => callback(tx) } as any);

    await service.rebuildSubject('subject-1', user);

    expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
    expect(tx.rawC1Event.findMany).toHaveBeenCalled();
    expect(tx.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
      tx.rawC1Event.findMany.mock.invocationCallOrder[0],
    );
  });

  it('rebuilds from the latest successful import observation order', async () => {
    const tx = transaction({
      importBatch: {
        findFirst: jest
          .fn()
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce({ id: 'batch-latest' }),
      },
      rawEventObservation: {
        findMany: jest.fn().mockResolvedValue([
          {
            sourceRowNumber: 41,
            rawEvent: {
              rawJson: {
                'Visit/Event Title': 'Registration',
                'Form Title': 'Patient Demographics',
                'Question Label': 'Last name',
                Value: 'Blinded',
              },
              sourceRowHash: 'hash-41',
            },
          },
          {
            sourceRowNumber: 42,
            rawEvent: {
              rawJson: {
                'Visit/Event Title': 'Registration',
                'Form Title': 'Patient Demographics',
                'Question Label': 'Remote monitoring complete?',
                Value: 'Yes',
              },
              sourceRowHash: 'hash-42',
            },
          },
        ]),
      },
      rawC1Event: { findMany: jest.fn() },
    });
    const service = new ReportsService({ $transaction: (callback: any) => callback(tx) } as any);

    const result = await service.rebuildSubject('subject-1', user);

    expect(result.sourceRowCount).toBe(2);
    expect(tx.importBatch.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: 'SUCCESS',
          observations: {
            some: {
              rawEvent: {
                subjectId: 'subject-1',
                questionLabel: { not: null },
              },
            },
          },
        }),
      }),
    );
    expect(tx.rawEventObservation.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ importBatchId: 'batch-latest' }),
        orderBy: { sourceRowNumber: 'asc' },
      }),
    );
    expect(tx.rawC1Event.findMany).not.toHaveBeenCalled();
  });

  it('rejects a manual rebuild while source rows are still importing', async () => {
    const tx = transaction({
      importBatch: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'batch-running',
          status: 'RUNNING',
        }),
      },
    });
    const service = new ReportsService({ $transaction: (callback: any) => callback(tx) } as any);

    await expect(service.rebuildSubject('subject-1', user)).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(tx.rawEventObservation.findMany).not.toHaveBeenCalled();
    expect(tx.rawC1Event.findMany).not.toHaveBeenCalled();
    expect(tx.reportInstance.upsert).not.toHaveBeenCalled();
  });

  it('persists separate report instances and a Stage 2 status snapshot', async () => {
    const tx = transaction();
    const prisma = { $transaction: (callback: any) => callback(tx) };
    const service = new ReportsService(prisma as any);
    const rows = [
      row(),
      row({ 'Question Label': 'Follow-up Status', Value: 'Pending' }),
      row({
        'Repeating Section Number': '2',
        'Question Label': 'Report Type',
        Value: 'Clinical Report',
      }),
      row({
        'Repeating Section Number': '2',
        'Question Label': 'Follow-up Status',
        Value: 'Complete',
      }),
    ];

    const result = await service.projectC1Rows('Z08-0001', rows, user);

    expect(result).toEqual(
      expect.objectContaining({
        reportCount: 2,
        ruleVersion: STAGE2_DRAFT_RULE_VERSION,
        changes: { created: 2, updated: 0, deleted: 0, unchanged: 0 },
        stage: expect.objectContaining({
          overallStatus: OverallStatus.PENDING,
          pendingCount: 1,
          completeCount: 1,
        }),
      }),
    );
    expect(tx.reportInstance.upsert).toHaveBeenCalledTimes(2);
    expect(tx.reportFieldValue.createMany).toHaveBeenCalledTimes(2);
    expect(tx.subjectStageStatus.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({
          stageKey: 'stage2',
          ruleVersion: STAGE2_DRAFT_RULE_VERSION,
        }),
      }),
    );
    expect(tx.auditLog.create).toHaveBeenCalledTimes(1);
  });

  it('is idempotent when the report checksum and rule version are unchanged', async () => {
    const rows = [row(), row({ 'Question Label': 'Issue Date', Value: '01-Jul-2026' })];
    const draft = projectStage2DraftReports(rows)[0];
    const tx = transaction({
      reportInstance: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'report-1',
            sourceKey: draft.sourceKey,
            reportType: draft.reportType,
            repeatInstance: draft.repeatInstance,
            overallStatus: draft.overallStatus,
            sourceChecksum: draft.sourceChecksum,
            ruleVersion: STAGE2_DRAFT_RULE_VERSION,
          },
        ]),
        upsert: jest.fn(),
        deleteMany: jest.fn(),
      },
    });
    const service = new ReportsService({ $transaction: (callback: any) => callback(tx) } as any);

    const result = await service.projectC1Rows('Z08-0001', rows);

    expect(result.changes).toEqual({ created: 0, updated: 0, deleted: 0, unchanged: 1 });
    expect(tx.reportInstance.upsert).not.toHaveBeenCalled();
    expect(tx.reportFieldValue.createMany).not.toHaveBeenCalled();
    expect(tx.subjectStageStatus.upsert).toHaveBeenCalledTimes(1);
  });

  it('deletes stale report projections and records an empty not-applicable stage', async () => {
    const tx = transaction({
      reportInstance: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'stale-report',
            sourceKey: 'stale-key',
            reportType: 'Old Report',
            repeatInstance: '1',
            overallStatus: OverallStatus.COMPLETE,
            sourceChecksum: 'old',
            ruleVersion: STAGE2_DRAFT_RULE_VERSION,
          },
        ]),
        upsert: jest.fn(),
        deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    });
    const service = new ReportsService({ $transaction: (callback: any) => callback(tx) } as any);

    const result = await service.projectC1Rows('Z08-0001', [], user);

    expect(result.reportCount).toBe(0);
    expect(result.changes.deleted).toBe(1);
    expect(result.stage.overallStatus).toBe(OverallStatus.NOT_APPLICABLE);
    expect(tx.reportInstance.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: ['stale-report'] } },
    });
  });

  it('does not let an older concurrent snapshot overwrite a newer projection', async () => {
    const tx = transaction({
      reportInstance: {
        count: jest.fn().mockResolvedValue(2),
        findMany: jest.fn(),
        upsert: jest.fn(),
        deleteMany: jest.fn(),
      },
      subjectStageStatus: {
        findUnique: jest.fn().mockResolvedValue({
          overallStatus: OverallStatus.COMPLETE,
          trafficLight: 'GREEN',
          missingCount: 0,
          pendingCount: 0,
          completeCount: 2,
          overdueCount: 0,
          notApplicableCount: 0,
          requiredCount: 0,
          fieldStatusesJson: { current: OverallStatus.COMPLETE },
          calculatedAt: new Date('2026-07-21T10:01:00.000Z'),
          ruleVersion: STAGE2_DRAFT_RULE_VERSION,
        }),
        upsert: jest.fn(),
      },
    });
    const service = new ReportsService({ $transaction: (callback: any) => callback(tx) } as any);

    const result = await service.projectC1Rows(
      'Z08-0001',
      [row()],
      user,
      new Date('2026-07-21T10:00:00.000Z'),
    );

    expect(result).toEqual(
      expect.objectContaining({
        skippedAsStale: true,
        reportCount: 2,
        ruleVersion: STAGE2_DRAFT_RULE_VERSION,
        changes: { created: 0, updated: 0, deleted: 0, unchanged: 2 },
      }),
    );
    expect(tx.reportInstance.findMany).not.toHaveBeenCalled();
    expect(tx.reportInstance.upsert).not.toHaveBeenCalled();
    expect(tx.subjectStageStatus.upsert).not.toHaveBeenCalled();
    expect(tx.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: 'STAGE2_REPORTS_REBUILD_SKIPPED_STALE',
        }),
      }),
    );
  });

  it('returns report values as explicitly read-only middleware data', async () => {
    const prisma = {
      reportInstance: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'report-1',
          subject: { id: 'subject-1', subjectNumber: 'Z08-0001' },
          sourceEventId: 'event-10',
          sourceFormId: 'form-20',
          sourceKey: 'source-key',
          reportType: 'Molecular Report',
          repeatInstance: '1',
          issueDate: new Date('2026-07-01T00:00:00.000Z'),
          sentToSiteDate: null,
          pendingFollowUp: false,
          overallStatus: OverallStatus.COMPLETE,
          trafficLight: 'GREEN',
          sourceVisitTitle: 'ZERO Reports',
          sourceFormTitle: 'ZERO Report Tracking',
          sourceUpdatedAt: new Date('2026-07-01T10:00:00.000Z'),
          projectedAt: new Date('2026-07-02T00:00:00.000Z'),
          ruleVersion: STAGE2_DRAFT_RULE_VERSION,
          revision: 1,
          createdAt: new Date('2026-07-02T00:00:00.000Z'),
          updatedAt: new Date('2026-07-02T00:00:00.000Z'),
          fields: [
            {
              fieldKey: 'report_type',
              sourceFieldId: null,
              label: 'Report Type',
              sourceType: 'C1',
              valueType: 'TEXT',
              valueText: 'Molecular Report',
              fieldStatus: OverallStatus.COMPLETE,
              isRequired: false,
              displayOrder: 10,
              sourceRawEventId: 'raw-1',
              sourceUpdatedAt: new Date('2026-07-01T10:00:00.000Z'),
              ruleVersion: STAGE2_DRAFT_RULE_VERSION,
            },
          ],
        }),
      },
    };
    const service = new ReportsService(prisma as any);

    const result = await service.detail('report-1');

    expect(result.clinicalFieldsReadOnly).toBe(true);
    expect(result.report.identity).toEqual(
      expect.objectContaining({
        sourceEventId: 'event-10',
        eventIdentitySource: 'ID',
        sourceFormId: 'form-20',
        formIdentitySource: 'ID',
      }),
    );
    expect(result.report.fields[0]).toEqual(
      expect.objectContaining({
        key: 'report_type',
        value: 'Molecular Report',
        editable: false,
      }),
    );
  });

  it('returns a paginated empty/not-applicable list for subjects without reports', async () => {
    const prisma = {
      subject: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'subject-1',
          subjectNumber: 'Z08-0001',
        }),
      },
      reportInstance: {
        count: jest.fn().mockResolvedValue(0),
        findMany: jest.fn().mockResolvedValue([]),
      },
      subjectStageStatus: { findUnique: jest.fn().mockResolvedValue(null) },
      $transaction: jest.fn((queries: Promise<any>[]) => Promise.all(queries)),
    };
    const service = new ReportsService(prisma as any);

    const result = await service.listForSubject('subject-1', {
      page: 1,
      pageSize: 25,
      pendingFollowUp: false,
    });

    expect(result).toEqual(
      expect.objectContaining({
        emptyState: OverallStatus.NOT_APPLICABLE,
        clinicalFieldsReadOnly: true,
        data: [],
        pagination: { page: 1, pageSize: 25, total: 0, totalPages: 0 },
        stage: expect.objectContaining({
          stageKey: 'stage2',
          overallStatus: OverallStatus.NOT_APPLICABLE,
          ruleVersion: STAGE2_DRAFT_RULE_VERSION,
        }),
      }),
    );
    expect(prisma.reportInstance.count).toHaveBeenCalledWith({
      where: expect.objectContaining({ pendingFollowUp: false }),
    });
  });

  it('does not label a filtered no-match result as no tracking data', async () => {
    const prisma = {
      subject: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'subject-1',
          subjectNumber: 'Z08-0001',
        }),
      },
      reportInstance: {
        count: jest.fn().mockResolvedValueOnce(0).mockResolvedValueOnce(2),
        findMany: jest.fn().mockResolvedValue([]),
      },
      subjectStageStatus: {
        findUnique: jest.fn().mockResolvedValue({
          subjectId: 'subject-1',
          stageKey: 'stage2',
          overallStatus: OverallStatus.COMPLETE,
          ruleVersion: STAGE2_DRAFT_RULE_VERSION,
        }),
      },
      $transaction: jest.fn((queries: Promise<any>[]) => Promise.all(queries)),
    };
    const service = new ReportsService(prisma as any);

    const result = await service.listForSubject('subject-1', {
      page: 1,
      pageSize: 25,
      reportType: 'no-match',
    });

    expect(result.data).toEqual([]);
    expect(result.pagination.total).toBe(0);
    expect(result.subjectReportCount).toBe(2);
    expect(result.emptyState).toBeNull();
  });
});
