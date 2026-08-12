import { SubjectsService } from './subjects.service';

function field(key: string, valueType = 'TEXT', displayOrder = 10) {
  return {
    id: `field-${key}`,
    key,
    label: key,
    sourceType: key === 'nsc' ? 'MANUAL' : 'C1',
    valueType,
    displayOrder,
  };
}

describe('SubjectsService projection', () => {
  const service = new SubjectsService({} as any);

  it('projects unique effective fields and stable Stage 1 table aliases', () => {
    const subject = {
      id: 'subject-1',
      subjectNumber: 'Z08-0001',
      c1SubjectId: 'C1-GUID',
      screeningNumber: 'Z08-0001',
      site: { code: 'Z08', name: 'Adelaide' },
      registrationDate: new Date('2026-03-20T00:00:00.000Z'),
      overallStatus: 'PENDING',
      trafficLight: 'AMBER',
      missingCount: 0,
      pendingCount: 1,
      completeCount: 0,
      overdueCount: 0,
      isHidden: false,
      hiddenReason: null,
      lastSyncedAt: new Date('2026-06-15T06:00:00.000Z'),
      statusCalculatedAt: new Date('2026-03-21T00:00:00.000Z'),
      createdAt: new Date('2026-06-15T06:00:00.000Z'),
      updatedAt: new Date('2026-06-15T06:00:00.000Z'),
      monitoringValues: [
        {
          field: field('ncc_comments', 'TEXT', 20),
          valueText: 'C1 comment',
          updatedAt: new Date('2026-06-15T06:01:00.000Z'),
          sourceUpdatedAt: new Date('2026-06-14T00:00:00.000Z'),
        },
        {
          field: field('sample_submission_status', 'STATUS', 310),
          valueText: 'Yes',
          updatedAt: new Date('2026-06-15T06:01:00.000Z'),
          sourceUpdatedAt: new Date('2026-06-14T00:00:00.000Z'),
        },
      ],
      manualValues: [
        {
          field: field('nsc', 'TEXT', 10),
          valueText: 'MW',
          reason: 'assigned',
          updatedAt: new Date('2026-06-15T06:02:00.000Z'),
        },
      ],
      fieldOverrides: [],
    };

    const projected = service.mapSubject(subject);
    expect(projected.zeroId).toBe('Z08-0001');
    expect(projected.nscAssignment).toBe('MW');
    expect(projected.nccComments).toBe('C1 comment');
    expect(projected.centralReviewDueDate).toBe('2026-04-03T00:00:00.000Z');
    expect(projected.centralReviewSent).toBe(true);
    expect(projected.domainStatuses.centralReview).toBe('COMPLETE');
    expect(projected.updatedAt).toBe('2026-06-15T06:02:00.000Z');
    expect(projected.lastSyncedAt).toBe('2026-06-15T06:00:00.000Z');
  });

  it('exports an explicit subject selection in the caller-provided order', async () => {
    const prisma = {
      subject: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'subject-1' },
          { id: 'subject-2' },
        ]),
      },
    };
    const selectionService = new SubjectsService(prisma as any);
    jest.spyOn(selectionService, 'mapSubject').mockImplementation((subject: any) => ({ id: subject.id }) as any);

    const result = await selectionService.listSelectionForExport([
      'subject-2',
      'subject-1',
      'subject-2',
    ]);

    expect(prisma.subject.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: { in: ['subject-2', 'subject-1'] } },
      }),
    );
    expect(result).toEqual([{ id: 'subject-2' }, { id: 'subject-1' }]);
  });

  it('keeps the generic subject export unpaginated beyond 100 rows', async () => {
    const rows = Array.from({ length: 101 }, (_, index) => ({
      id: `subject-${index + 1}`,
    }));
    const prisma = {
      subject: { findMany: jest.fn().mockResolvedValue(rows) },
    };
    const exportService = new SubjectsService(prisma as any);
    jest
      .spyOn(exportService, 'mapSubject')
      .mockImplementation((subject: any) => ({ id: subject.id }) as any);

    await expect(exportService.listForExport({})).resolves.toHaveLength(101);
    expect(prisma.subject.findMany).toHaveBeenCalledWith(
      expect.not.objectContaining({ take: expect.anything() }),
    );
    expect(prisma.subject.findMany).toHaveBeenCalledWith(
      expect.not.objectContaining({ skip: expect.anything() }),
    );
  });

  it('ignores a legacy active override and derives the due date from registration', () => {
    const fields = service.projectEffectiveFields({
      registrationDate: new Date('2026-03-20T00:00:00.000Z'),
      updatedAt: new Date('2026-03-20T00:00:00.000Z'),
      monitoringValues: [],
      manualValues: [],
      fieldOverrides: [
        {
          field: field('central_review_due_date', 'DATE', 60),
          valueDate: new Date('2026-04-10T00:00:00.000Z'),
          reason: 'approved correction',
          updatedAt: new Date('2026-03-21T00:00:00.000Z'),
        },
      ],
    });
    expect(fields.filter((item) => item.key === 'central_review_due_date')).toHaveLength(1);
    expect(fields.find((item) => item.key === 'central_review_due_date')).toEqual(
      expect.objectContaining({
        origin: 'DERIVED',
        value: '2026-04-03T00:00:00.000Z',
      }),
    );
  });
});

describe('SubjectsService sensitive source fields', () => {
  const subject = {
    id: 'subject-1',
    subjectNumber: 'SYNTHETIC-0001',
    site: null,
    monitoringValues: [],
    manualValues: [],
  };
  const user = { id: 'admin-1' } as any;

  it('returns the authoritative API snapshot and audits access without values', async () => {
    const prisma = {
      subject: { findUnique: jest.fn().mockResolvedValue(subject) },
      clinicalOneSubjectSnapshot: {
        findFirst: jest.fn().mockResolvedValue({
          capturedAt: new Date('2026-08-10T00:00:00.000Z'),
          sourceUpdatedAt: new Date('2026-08-10T00:00:00.000Z'),
          lastSyncRun: {
            mappingVersion: 'zero2-test-stage1-1.0.0.37-v5',
          },
          observations: [
            {
              fieldKey: 'sensitive_first_name',
              valueType: 'TEXT',
              isPresent: true,
              valueText: 'Synthetic',
              valueDate: null,
              sourceUpdatedAt: new Date('2026-08-10T00:00:00.000Z'),
            },
            {
              fieldKey: 'sensitive_date_of_birth',
              valueType: 'DATE',
              isPresent: true,
              valueText: null,
              valueDate: new Date('2000-01-01T00:00:00.000Z'),
              sourceUpdatedAt: new Date('2026-08-10T00:00:00.000Z'),
            },
          ],
        }),
      },
      rawC1Event: { findMany: jest.fn() },
      auditLog: { create: jest.fn().mockResolvedValue({}) },
    };
    const service = new SubjectsService(prisma as any);

    const result = await service.sensitiveSourceFields(subject.id, user);

    expect(result.sourceMode).toBe('CLINICAL_ONE_API');
    expect(result.fields.find((field) => field.key === 'firstName')?.value)
      .toBe('Synthetic');
    expect(result.fields.find((field) => field.key === 'dateOfBirth')?.value)
      .toBe('2000-01-01T00:00:00.000Z');
    expect(prisma.rawC1Event.findMany).not.toHaveBeenCalled();
    expect(prisma.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: 'SUBJECT_SENSITIVE_SOURCE_READ',
          actorUserId: user.id,
          subjectId: subject.id,
        }),
      }),
    );
    expect(JSON.stringify(prisma.auditLog.create.mock.calls)).not.toContain(
      'Synthetic',
    );
    expect(JSON.stringify(prisma.auditLog.create.mock.calls)).not.toContain(
      '2000-01-01',
    );
  });

  it('uses the latest matching Clinical One baseline event before v5 is synced', async () => {
    const prisma = {
      subject: { findUnique: jest.fn().mockResolvedValue(subject) },
      clinicalOneSubjectSnapshot: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
      rawC1Event: {
        findMany: jest.fn().mockResolvedValue([
          {
            visitTitle: 'Registration',
            formTitle: 'Patient Demographics',
            questionLabel: 'First name',
            typeOfChange: 'UPDATED',
            valueText: 'Baseline Synthetic',
            eventDateTime: new Date('2026-06-15T00:00:00.000Z'),
            createdAt: new Date('2026-06-15T00:00:00.000Z'),
          },
        ]),
      },
      auditLog: { create: jest.fn().mockResolvedValue({}) },
    };
    const service = new SubjectsService(prisma as any);

    const result = await service.sensitiveSourceFields(subject.id, user);

    expect(result.sourceMode).toBe('C1_CSV_BASELINE');
    expect(result.fields.find((field) => field.key === 'firstName')).toMatchObject({
      value: 'Baseline Synthetic',
      source: { channel: 'C1_CSV_BASELINE' },
    });
    expect(JSON.stringify(prisma.auditLog.create.mock.calls)).not.toContain(
      'Baseline Synthetic',
    );
  });
});

describe('SubjectsService import transaction', () => {
  it('imports baseline NSC assignment inside the same row transaction', async () => {
    const storedSubject = {
      id: 'subject-1',
      subjectNumber: 'Z08-0001',
      registrationDate: new Date('2026-03-20T00:00:00.000Z'),
      monitoringValues: [],
      manualValues: [
        {
          field: field('nsc'),
          valueText: 'MW',
          updatedAt: new Date('2026-03-20T00:00:00.000Z'),
        },
      ],
      fieldOverrides: [],
    };
    const tx = {
      site: { upsert: jest.fn().mockResolvedValue({ id: 'site-1' }) },
      subject: {
        findUnique: jest
          .fn()
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce(storedSubject),
        upsert: jest.fn().mockResolvedValue({ id: 'subject-1' }),
        update: jest.fn().mockResolvedValue(storedSubject),
      },
      rawC1Event: { upsert: jest.fn().mockResolvedValue({ id: 'event-1' }) },
      rawEventObservation: { upsert: jest.fn() },
      monitoringField: {
        upsert: jest.fn().mockResolvedValue({ id: 'field-nsc' }),
      },
      monitoringValue: { upsert: jest.fn() },
      manualValue: {
        findUnique: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({ id: 'manual-1' }),
      },
      auditLog: { create: jest.fn() },
      subjectFieldProjection: {
        deleteMany: jest.fn(),
        createMany: jest.fn(),
      },
      subjectStageStatus: { upsert: jest.fn() },
    };
    const prisma = {
      $transaction: jest.fn(async (callback: any) => callback(tx)),
    };
    const service = new SubjectsService(prisma as any);

    const result = await service.upsertSubjectFromImport(
      {
        subjectNumber: 'Z08-0001',
        site: 'Z08 - Adelaide',
        registrationDate: '2026-03-20',
        NSC: 'MW',
      },
      'user-1',
      'batch-1',
    );

    expect(result.inserted).toBe(true);
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(tx.manualValue.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ valueText: 'MW', updatedById: 'user-1' }),
      }),
    );
    expect(tx.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: 'CSV_NSC_ASSIGNMENT_INITIALIZED',
          beforeJson: { fieldKey: 'nsc', value: null },
        }),
      }),
    );
    expect(tx.rawEventObservation.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({
          importBatchId: 'batch-1',
          rawEventId: 'event-1',
        }),
      }),
    );
    expect(tx.subject.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({ lastSyncedAt: expect.any(Date) }),
      }),
    );
    expect(tx.subject.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          statusCalculatedAt: expect.any(Date),
          overallStatus: expect.any(String),
          trafficLight: expect.any(String),
        }),
      }),
    );
    expect(tx.subjectFieldProjection.createMany).toHaveBeenCalled();
    expect(tx.subjectStageStatus.upsert).toHaveBeenCalled();
  });

  it('does not overwrite an existing manual NSC assignment during CSV replay', async () => {
    const tx = {
      site: { upsert: jest.fn().mockResolvedValue({ id: 'site-1' }) },
      subject: {
        findUnique: jest.fn().mockResolvedValue({ id: 'subject-1' }),
        upsert: jest.fn().mockResolvedValue({ id: 'subject-1' }),
      },
      rawC1Event: { upsert: jest.fn().mockResolvedValue({ id: 'event-1' }) },
      rawEventObservation: { upsert: jest.fn() },
      monitoringField: {
        upsert: jest.fn().mockResolvedValue({ id: 'field-nsc' }),
      },
      manualValue: {
        findUnique: jest.fn().mockResolvedValue({ id: 'manual-existing' }),
        create: jest.fn(),
      },
      auditLog: { create: jest.fn() },
    };
    const service = new SubjectsService({
      $transaction: jest.fn((callback: any) => callback(tx)),
    } as any);

    await service.upsertSubjectFromImport({
      subjectNumber: 'Z08-0001',
      site: 'Z08 - Adelaide',
      NSC: 'OLD-CSV',
      'Question Label': 'Registration status',
      Value: 'Complete',
    }, 'user-1', 'batch-2');

    expect(tx.manualValue.findUnique).toHaveBeenCalled();
    expect(tx.manualValue.create).not.toHaveBeenCalled();
    expect(tx.auditLog.create).not.toHaveBeenCalled();
  });

  it('replaces one long-form subject snapshot and persists typed Stage 1 values', async () => {
    const tx = {
      subject: {
        findUnique: jest
          .fn()
          .mockResolvedValueOnce({ id: 'subject-1' })
          .mockResolvedValueOnce({
            id: 'subject-1',
            subjectNumber: 'Z08-0001',
            registrationDate: new Date('2026-03-20T00:00:00.000Z'),
            monitoringValues: [
              {
                field: field('patient_postcode_recorded', 'BOOLEAN', 120),
                valueBoolean: true,
                updatedAt: new Date('2026-03-20T03:30:00.000Z'),
                sourceUpdatedAt: new Date('2026-03-20T03:30:00.000Z'),
              },
            ],
            manualValues: [],
            fieldOverrides: [],
          }),
        update: jest.fn().mockResolvedValue({ id: 'subject-1' }),
      },
      monitoringField: {
        findMany: jest.fn().mockResolvedValue([]),
        upsert: jest.fn(async ({ where }: any) => ({ id: `field-${where.key}` })),
      },
      rawC1Event: {
        findMany: jest.fn(async ({ where }: any) =>
          where.sourceRowHash.in.map((hash: string, index: number) => ({
            id: `event-${index}`,
            sourceRowHash: hash,
          })),
        ),
      },
      monitoringValue: {
        deleteMany: jest.fn(),
        upsert: jest.fn(),
      },
      subjectFieldProjection: {
        deleteMany: jest.fn(),
        createMany: jest.fn(),
      },
      subjectStageStatus: { upsert: jest.fn() },
    };
    const prisma = {
      $transaction: jest.fn(async (callback: any) => callback(tx)),
    };
    const service = new SubjectsService(prisma as any);
    const rows = [
      {
        subjectNumber: 'Z08-0001',
        'Visit/Event Title': 'Registration',
        'Visit/Event Instance': 'N/A',
        'Form Title': 'Patient Demographics',
        'Repeating Section Number': 'N/A',
        'Question Label': 'Remote monitoring complete?',
        'Type of Change': 'CREATED',
        'Date & Time': '20-Mar-2026 03:28',
        Value: 'Yes',
        __sourceRowNumber: 1,
      },
      {
        subjectNumber: 'Z08-0001',
        'Visit/Event Title': 'General Patient Information Log',
        'Visit/Event Instance': 'N/A',
        'Form Title': 'Patient Contact Details',
        'Repeating Section Number': 'N/A',
        'Question Label': "Patient's address at registration: Postcode",
        'Type of Change': 'CREATED',
        'Date & Time': '20-Mar-2026 03:30',
        Value: '2000',
        __sourceRowNumber: 2,
      },
    ];

    const result = await service.recalculateStage1FromRows(
      'Z08-0001',
      rows,
      new Date('2026-03-21T00:00:00.000Z'),
    );

    expect(result.mappedFieldCount).toBe(3);
    expect(tx.monitoringField.upsert).toHaveBeenCalledTimes(29);
    expect(tx.monitoringValue.deleteMany).toHaveBeenCalledTimes(1);
    expect(tx.monitoringValue.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({
          fieldId: 'field-patient_postcode_recorded',
          valueBoolean: true,
          valueText: null,
          sourceRawEventId: expect.stringMatching(/^event-/),
        }),
      }),
    );
    expect(JSON.stringify(tx.monitoringValue.upsert.mock.calls)).not.toContain('2000');
    expect(tx.subject.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ overallStatus: 'MISSING', trafficLight: 'AMBER' }),
      }),
    );
    expect(tx.subjectFieldProjection.createMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.arrayContaining([
          expect.objectContaining({
            stageKey: 'stage1',
            fieldKey: 'patient_postcode_recorded',
            valueBoolean: true,
          }),
        ]),
      }),
    );
  });
});
