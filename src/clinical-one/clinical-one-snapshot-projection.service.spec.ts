import {
  ClinicalOnePrivacyTransform,
  OverallStatus,
  SourceType,
  TrafficLight,
  ValueType,
} from '@prisma/client';
import {
  STAGE1_C1_FIELD_KEYS,
  STAGE1_FIELD_DEFINITIONS,
  stage1FieldSourceType,
} from '../modules/stage1-monitoring';
import { persistStage1Projection } from '../projections/stage1-projection.persistence';
import { ClinicalOneSyncError } from './clinical-one.errors';
import { ClinicalOneSnapshotProjectionService } from './clinical-one-snapshot-projection.service';

jest.mock('../projections/stage1-projection.persistence', () => {
  const actual = jest.requireActual(
    '../projections/stage1-projection.persistence',
  );
  return { ...actual, persistStage1Projection: jest.fn() };
});

const C1_SUBJECT_ID = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
const REGISTRATION_DATE = new Date('2026-07-01T00:00:00.000Z');
const CAPTURED_AT = new Date('2026-08-03T00:11:00.000Z');
const PROJECTED_AT = new Date('2026-08-03T00:12:00.000Z');
const persistProjection = persistStage1Projection as jest.MockedFunction<
  typeof persistStage1Projection
>;

function observation(
  fieldKey: string,
  valueType: ValueType,
  value: {
    valueText?: string | null;
    valueDate?: Date | null;
    valueNumber?: number | null;
    valueBoolean?: boolean | null;
    isPresent?: boolean;
    privacyTransform?: ClinicalOnePrivacyTransform;
  },
) {
  return {
    id: `observation-${fieldKey}`,
    snapshotId: 'snapshot-1',
    sourceKey: `source-${fieldKey}`,
    fieldKey,
    sourceEventId: null,
    sourceEventInstance: null,
    sourceFormId: null,
    sourceFormSectionId: null,
    sourceItemId: null,
    repeatFormNumber: null,
    repeatSequenceNumber: null,
    valueType,
    isPresent: value.isPresent ?? true,
    privacyTransform:
      value.privacyTransform ?? ClinicalOnePrivacyTransform.NONE,
    valueText: value.valueText ?? null,
    valueDate: value.valueDate ?? null,
    valueNumber: value.valueNumber ?? null,
    valueBoolean: value.valueBoolean ?? null,
    verifiedStatus: null,
    operationType: null,
    sourceUpdatedAt: new Date('2026-08-03T00:05:00.000Z'),
    createdAt: CAPTURED_AT,
    updatedAt: CAPTURED_AT,
  };
}

function snapshot(overrides: Record<string, unknown> = {}) {
  return {
    id: 'snapshot-1',
    studyId: 'ABCDEF1234567890ABCDEF1234567890',
    mode: 'test',
    c1SubjectId: C1_SUBJECT_ID,
    subjectId: null,
    subjectNumber: 'Z08-0001',
    screeningNumber: 'SCR-1',
    c1SiteId: 'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB',
    studyVersion: '1.0.0.37',
    subjectState: 'Enrolled',
    subjectStateDate: REGISTRATION_DATE,
    sourceUpdatedAt: new Date('2026-08-03T00:05:00.000Z'),
    snapshotChecksum: 'a'.repeat(64),
    capturedAt: CAPTURED_AT,
    lastSyncRunId: 'run-1',
    createdAt: CAPTURED_AT,
    updatedAt: CAPTURED_AT,
    observations: [
      observation('registration_date', ValueType.DATE, {
        valueDate: REGISTRATION_DATE,
      }),
      observation('registration_monitoring_status', ValueType.STATUS, {
        valueText: 'Complete',
      }),
    ],
    ...overrides,
  } as any;
}

function catalog() {
  return STAGE1_FIELD_DEFINITIONS.map((definition) => ({
    id: `field-${definition.key}`,
    key: definition.key,
    label: definition.label,
    sourceType: stage1FieldSourceType(definition.key),
    valueType: definition.valueType,
    isDashboardVisible: true,
    isManuallyEditable: false,
    displayOrder: definition.displayOrder,
  }));
}

function harness(options: {
  snapshot?: any;
  subjects?: any[];
  hydratedSubject?: any;
} = {}) {
  const sourceSnapshot = options.snapshot ?? snapshot();
  const subjects = (options.subjects ?? []).map((subject) => ({ ...subject }));
  const currentCatalog = catalog();
  const transaction: any = {
    clinicalOneSubjectSnapshot: {
      findUnique: jest.fn().mockResolvedValue(sourceSnapshot),
      update: jest.fn().mockResolvedValue({}),
    },
    subject: {
      findMany: jest.fn(async ({ where }: any) =>
        subjects
          .filter((subject) => subject.c1SubjectId === where.c1SubjectId)
          .slice(0, 2),
      ),
      findUnique: jest.fn(async ({ where, include }: any) => {
        if (where.subjectNumber) {
          return (
            subjects.find(
              (subject) => subject.subjectNumber === where.subjectNumber,
            ) ?? null
          );
        }
        const found = subjects.find((subject) => subject.id === where.id) ?? null;
        if (!include || !found) return found;
        return (
          options.hydratedSubject ?? {
            ...found,
            registrationDate: found.registrationDate ?? null,
            updatedAt: PROJECTED_AT,
            monitoringValues: [],
            manualValues: [],
            fieldOverrides: [],
          }
        );
      }),
      update: jest.fn(async ({ where, data }: any) => {
        const found = subjects.find((subject) => subject.id === where.id);
        if (!found) throw new Error('subject missing');
        Object.assign(found, data);
        return {
          id: found.id,
          subjectNumber: found.subjectNumber,
          c1SubjectId: found.c1SubjectId,
        };
      }),
      create: jest.fn(async ({ data }: any) => {
        const created = { id: 'subject-created', ...data };
        subjects.push(created);
        return {
          id: created.id,
          subjectNumber: created.subjectNumber,
          c1SubjectId: created.c1SubjectId,
        };
      }),
    },
    site: {
      upsert: jest.fn().mockResolvedValue({ id: 'site-unknown' }),
    },
    monitoringField: {
      findMany: jest.fn().mockResolvedValue(currentCatalog),
      upsert: jest.fn(),
    },
    monitoringValue: {
      deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
      upsert: jest.fn().mockResolvedValue({}),
    },
  };
  const prisma = {
    $transaction: jest.fn((callback: any) => callback(transaction)),
  };
  return {
    service: new ClinicalOneSnapshotProjectionService(prisma as any),
    transaction,
    subjects,
  };
}

const statusResult = {
  overallStatus: OverallStatus.PENDING,
  trafficLight: TrafficLight.AMBER,
  missingCount: 1,
  pendingCount: 1,
  completeCount: 0,
  overdueCount: 0,
  notApplicableCount: 0,
  requiredCount: 1,
  dueDate: null,
  fieldStatuses: {},
};

describe('ClinicalOneSnapshotProjectionService', () => {
  beforeEach(() => {
    persistProjection.mockReset();
    persistProjection.mockResolvedValue(statusResult);
  });

  it('creates and links a new subject, projects typed fields, and recalculates Stage 1', async () => {
    const { service, transaction } = harness();

    await expect(
      service.projectSnapshot('snapshot-1', PROJECTED_AT),
    ).resolves.toEqual({
      subjectId: 'subject-created',
      subjectNumber: 'Z08-0001',
      projectedObservationCount: 2,
      overallStatus: OverallStatus.PENDING,
    });

    expect(transaction.subject.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          subjectNumber: 'Z08-0001',
          c1SubjectId: C1_SUBJECT_ID,
          screeningNumber: 'SCR-1',
          registrationDate: REGISTRATION_DATE,
          lastSyncedAt: CAPTURED_AT,
          siteId: 'site-unknown',
        }),
      }),
    );
    expect(transaction.site.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { code: 'UNKNOWN' },
        create: expect.objectContaining({ code: 'UNKNOWN' }),
      }),
    );
    expect(transaction.clinicalOneSubjectSnapshot.update).toHaveBeenCalledWith({
      where: { id: 'snapshot-1' },
      data: { subjectId: 'subject-created' },
    });
    expect(transaction.monitoringValue.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({
          subjectId: 'subject-created',
          fieldId: 'field-registration_monitoring_status',
          valueText: 'Complete',
          sourceRawEventId: null,
        }),
      }),
    );
    expect(persistProjection).toHaveBeenCalledWith(
      transaction,
      expect.objectContaining({ id: 'subject-created' }),
      expect.any(Array),
      PROJECTED_AT,
    );
  });

  it('validates sensitive observations but never projects them into monitoring values', async () => {
    const sensitive = observation('sensitive_first_name', ValueType.TEXT, {
      valueText: 'Synthetic',
    });
    const { service, transaction } = harness({
      snapshot: snapshot({
        observations: [
          observation('registration_date', ValueType.DATE, {
            valueDate: REGISTRATION_DATE,
          }),
          observation('registration_monitoring_status', ValueType.STATUS, {
            valueText: 'Complete',
          }),
          sensitive,
        ],
      }),
    });

    await expect(service.projectSnapshot('snapshot-1', PROJECTED_AT)).resolves
      .toMatchObject({ projectedObservationCount: 2 });
    expect(JSON.stringify(transaction.monitoringValue.upsert.mock.calls)).not
      .toContain('Synthetic');
    expect(transaction.monitoringValue.upsert).toHaveBeenCalledTimes(1);
  });

  it('links an existing subject by subject number, preserves NSC, and ignores legacy overrides', async () => {
    const existing = {
      id: 'subject-existing',
      subjectNumber: 'Z08-0001',
      c1SubjectId: null,
      registrationDate: null,
    };
    const hydratedSubject = {
      ...existing,
      c1SubjectId: C1_SUBJECT_ID,
      registrationDate: REGISTRATION_DATE,
      updatedAt: PROJECTED_AT,
      monitoringValues: [],
      manualValues: [
        {
          field: {
            key: 'nsc',
            label: 'NSC Assignment',
            sourceType: SourceType.MANUAL,
            valueType: ValueType.TEXT,
            displayOrder: 10,
          },
          valueText: 'Team A',
          valueDate: null,
          valueNumber: null,
          valueBoolean: null,
          valueJson: null,
          updatedAt: PROJECTED_AT,
        },
      ],
      fieldOverrides: [
        {
          field: {
            key: 'central_review_due_date',
            label: 'Central Review Due Date',
            sourceType: SourceType.DERIVED,
            valueType: ValueType.DATE,
            displayOrder: 300,
          },
          valueText: null,
          valueDate: new Date('2026-07-20T00:00:00.000Z'),
          valueNumber: null,
          valueBoolean: null,
          valueJson: null,
          reason: 'Approved extension',
          updatedAt: PROJECTED_AT,
        },
      ],
    };
    const { service, transaction } = harness({
      subjects: [existing],
      hydratedSubject,
    });

    await service.projectSnapshot('snapshot-1', PROJECTED_AT);

    expect(transaction.subject.create).not.toHaveBeenCalled();
    expect(transaction.subject.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'subject-existing' },
        data: expect.objectContaining({ c1SubjectId: C1_SUBJECT_ID }),
      }),
    );
    expect(
      transaction.subject.update.mock.calls[0][0].data,
    ).not.toHaveProperty('siteId');
    const effectiveFields = persistProjection.mock.calls[0][2];
    expect(
      effectiveFields.find((field) => field.key === 'nsc'),
    ).toMatchObject({ value: 'Team A', origin: 'MANUAL' });
    expect(
      effectiveFields.find(
        (field) => field.key === 'central_review_due_date',
      ),
    ).toMatchObject({
      value: '2026-07-15T00:00:00.000Z',
      origin: 'DERIVED',
    });
  });

  it('uses c1SubjectId as the primary identity when the subject number changes safely', async () => {
    const existing = {
      id: 'subject-existing',
      subjectNumber: 'OLD-SUBJECT-NUMBER',
      c1SubjectId: C1_SUBJECT_ID,
      registrationDate: null,
    };
    const { service, transaction } = harness({ subjects: [existing] });

    await service.projectSnapshot('snapshot-1', PROJECTED_AT);

    expect(transaction.subject.create).not.toHaveBeenCalled();
    expect(transaction.subject.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'subject-existing' },
        data: expect.objectContaining({
          subjectNumber: 'Z08-0001',
          c1SubjectId: C1_SUBJECT_ID,
        }),
      }),
    );
  });

  it('clears stale C1 monitoring values when the current snapshot omits them', async () => {
    const existing = {
      id: 'subject-existing',
      subjectNumber: 'Z08-0001',
      c1SubjectId: C1_SUBJECT_ID,
      registrationDate: REGISTRATION_DATE,
    };
    const { service, transaction } = harness({
      snapshot: snapshot({ observations: [] }),
      subjects: [existing],
    });

    await service.projectSnapshot('snapshot-1', PROJECTED_AT);

    expect(transaction.subject.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ registrationDate: null }),
      }),
    );
    expect(transaction.monitoringValue.deleteMany).toHaveBeenCalledWith({
      where: {
        subjectId: 'subject-existing',
        fieldId: {
          in: STAGE1_C1_FIELD_KEYS.map((key) => `field-${key}`),
        },
      },
    });
    expect(transaction.monitoringValue.upsert).not.toHaveBeenCalled();
  });

  it('fails safely when c1SubjectId and subjectNumber identify different subjects', async () => {
    const { service, transaction } = harness({
      subjects: [
        {
          id: 'subject-by-c1',
          subjectNumber: 'OLD-NUMBER',
          c1SubjectId: C1_SUBJECT_ID,
        },
        {
          id: 'subject-by-number',
          subjectNumber: 'Z08-0001',
          c1SubjectId: null,
        },
      ],
    });

    await expect(service.projectSnapshot('snapshot-1')).rejects.toMatchObject({
      code: 'SUBJECT_IDENTITY_CONFLICT',
    });
    expect(transaction.subject.update).not.toHaveBeenCalled();
    expect(transaction.subject.create).not.toHaveBeenCalled();
    expect(transaction.monitoringField.findMany).not.toHaveBeenCalled();
    expect(persistProjection).not.toHaveBeenCalled();
  });

  it('rejects an unsafe presence-only observation before linking a subject', async () => {
    const unsafe = observation(
      'current_oncologist_recorded',
      ValueType.BOOLEAN,
      {
        valueBoolean: true,
        privacyTransform: ClinicalOnePrivacyTransform.NONE,
      },
    );
    const { service, transaction } = harness({
      snapshot: snapshot({ observations: [unsafe] }),
    });

    await expect(service.projectSnapshot('snapshot-1')).rejects.toMatchObject({
      code: 'SNAPSHOT_PROJECTION_CONTRACT_MISMATCH',
    });
    expect(transaction.subject.findMany).not.toHaveBeenCalled();
    expect(persistProjection).not.toHaveBeenCalled();
  });

  it('sanitizes unexpected persistence errors', async () => {
    const privateDetail = 'private database connection detail';
    const transaction = {
      clinicalOneSubjectSnapshot: {
        findUnique: jest.fn().mockRejectedValue(new Error(privateDetail)),
      },
    };
    const service = new ClinicalOneSnapshotProjectionService({
      $transaction: (callback: any) => callback(transaction),
    } as any);

    let error: unknown;
    try {
      await service.projectSnapshot('snapshot-1');
    } catch (caught) {
      error = caught;
    }

    expect(error).toBeInstanceOf(ClinicalOneSyncError);
    expect(error).toMatchObject({ code: 'SUBJECT_PROJECTION_FAILED' });
    expect(String(error)).not.toContain(privateDetail);
  });
});
