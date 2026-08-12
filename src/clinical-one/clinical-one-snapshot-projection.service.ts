import { Injectable } from '@nestjs/common';
import {
  ClinicalOnePrivacyTransform,
  ClinicalOneSnapshotObservation,
  ClinicalOneSubjectSnapshot,
  OverallStatus,
  Prisma,
  ValueType,
} from '@prisma/client';
import {
  STAGE1_C1_FIELD_KEYS,
  STAGE1_FIELD_DEFINITIONS,
  stage1FieldSourceType,
} from '../modules/stage1-monitoring';
import { buildEffectiveFieldProjection } from '../projections/effective-field.projection';
import { persistStage1Projection } from '../projections/stage1-projection.persistence';
import { PrismaService } from '../prisma.service';
import { ClinicalOneSyncError } from './clinical-one.errors';
import {
  clinicalOneSensitiveObservationValueType,
  isClinicalOneSensitiveObservationKey,
} from './clinical-one-sensitive-source-fields';

const PROJECTION_RELATIONS = {
  monitoringValues: {
    where: { field: { isDashboardVisible: true } },
    include: { field: true },
  },
  manualValues: {
    where: { field: { isDashboardVisible: true } },
    include: { field: true },
  },
} as const;

const FIELD_DEFINITION_BY_KEY = new Map(
  STAGE1_FIELD_DEFINITIONS.map((definition) => [definition.key, definition]),
);
const ALLOWED_FIELD_KEYS = new Set([
  'registration_date',
  ...STAGE1_C1_FIELD_KEYS,
]);
const PRESENCE_ONLY_FIELD_KEYS = new Set([
  'current_oncologist_recorded',
  'oncologist_email_recorded',
  'patient_state_recorded',
  'patient_postcode_recorded',
]);
const UNKNOWN_SITE_CODE = 'UNKNOWN';
const UNKNOWN_SITE_NAME = 'Unknown Clinical One site';

type SnapshotWithObservations = ClinicalOneSubjectSnapshot & {
  observations: ClinicalOneSnapshotObservation[];
};

type SubjectIdentity = {
  id: string;
  subjectNumber: string;
  c1SubjectId: string | null;
};

type CatalogField = {
  id: string;
  key: string;
  valueType: ValueType;
};

export interface ClinicalOneSnapshotProjectionResult {
  subjectId: string;
  subjectNumber: string;
  projectedObservationCount: number;
  overallStatus: OverallStatus;
}

function projectionError(code: string): never {
  throw new ClinicalOneSyncError(code);
}

@Injectable()
export class ClinicalOneSnapshotProjectionService {
  constructor(private readonly prisma: PrismaService) {}

  async projectSnapshot(
    snapshotId: string,
    projectedAt = new Date(),
  ): Promise<ClinicalOneSnapshotProjectionResult> {
    try {
      return await this.prisma.$transaction(
        (transaction) =>
          this.projectWithTransaction(transaction, snapshotId, projectedAt),
        { maxWait: 5_000, timeout: 30_000 },
      );
    } catch (error) {
      if (error instanceof ClinicalOneSyncError) throw error;
      throw new ClinicalOneSyncError('SUBJECT_PROJECTION_FAILED');
    }
  }

  private async projectWithTransaction(
    transaction: Prisma.TransactionClient,
    snapshotId: string,
    projectedAt: Date,
  ): Promise<ClinicalOneSnapshotProjectionResult> {
    const snapshot = await transaction.clinicalOneSubjectSnapshot.findUnique({
      where: { id: snapshotId },
      include: { observations: { orderBy: { sourceKey: 'asc' } } },
    });
    if (!snapshot) projectionError('SNAPSHOT_NOT_FOUND');

    const observations = this.observationsByField(snapshot.observations);
    const registrationDate = this.registrationDate(
      observations.get('registration_date'),
    );
    const subject = await this.resolveSubject(
      transaction,
      snapshot,
      registrationDate,
    );
    await transaction.clinicalOneSubjectSnapshot.update({
      where: { id: snapshot.id },
      data: { subjectId: subject.id },
    });

    const catalog = await this.ensureCatalog(transaction);
    const presentKeys = new Set(
      [...observations.values()]
        .filter(
          (observation) =>
            observation.fieldKey !== 'registration_date' &&
            observation.isPresent,
        )
        .map((observation) => observation.fieldKey),
    );
    const staleFieldIds = STAGE1_C1_FIELD_KEYS
      .filter((key) => !presentKeys.has(key))
      .map((key) => catalog.get(key)?.id)
      .filter((id): id is string => Boolean(id));
    if (staleFieldIds.length > 0) {
      await transaction.monitoringValue.deleteMany({
        where: { subjectId: subject.id, fieldId: { in: staleFieldIds } },
      });
    }

    let projectedObservationCount = registrationDate ? 1 : 0;
    for (const observation of observations.values()) {
      if (observation.fieldKey === 'registration_date' || !observation.isPresent) {
        continue;
      }
      const field = catalog.get(observation.fieldKey);
      if (!field) projectionError('SNAPSHOT_PROJECTION_CONTRACT_MISMATCH');
      const typedValue = this.typedValue(observation, field.valueType);
      await transaction.monitoringValue.upsert({
        where: {
          subjectId_fieldId: { subjectId: subject.id, fieldId: field.id },
        },
        update: {
          ...typedValue,
          sourceRawEventId: null,
          sourceUpdatedAt:
            observation.sourceUpdatedAt ?? snapshot.sourceUpdatedAt ?? null,
        },
        create: {
          subjectId: subject.id,
          fieldId: field.id,
          ...typedValue,
          sourceRawEventId: null,
          sourceUpdatedAt:
            observation.sourceUpdatedAt ?? snapshot.sourceUpdatedAt ?? null,
        },
      });
      projectedObservationCount += 1;
    }

    const hydratedSubject = await transaction.subject.findUnique({
      where: { id: subject.id },
      include: PROJECTION_RELATIONS,
    });
    if (!hydratedSubject) projectionError('SUBJECT_NOT_FOUND_AFTER_LINK');
    const effectiveFields = buildEffectiveFieldProjection(hydratedSubject);
    const status = await persistStage1Projection(
      transaction,
      hydratedSubject,
      effectiveFields,
      projectedAt,
    );

    return {
      subjectId: subject.id,
      subjectNumber: snapshot.subjectNumber,
      projectedObservationCount,
      overallStatus: status.overallStatus,
    };
  }

  private observationsByField(
    observations: ClinicalOneSnapshotObservation[],
  ): Map<string, ClinicalOneSnapshotObservation> {
    const result = new Map<string, ClinicalOneSnapshotObservation>();
    const seen = new Set<string>();
    for (const observation of observations) {
      const sensitiveValueType = clinicalOneSensitiveObservationValueType(
        observation.fieldKey,
      );
      if (isClinicalOneSensitiveObservationKey(observation.fieldKey)) {
        if (
          seen.has(observation.fieldKey) ||
          observation.valueType !== sensitiveValueType ||
          observation.privacyTransform !== ClinicalOnePrivacyTransform.NONE
        ) {
          projectionError('SNAPSHOT_PROJECTION_CONTRACT_MISMATCH');
        }
        this.assertTypedValue(observation);
        seen.add(observation.fieldKey);
        continue;
      }
      if (
        !ALLOWED_FIELD_KEYS.has(observation.fieldKey) ||
        seen.has(observation.fieldKey)
      ) {
        projectionError('SNAPSHOT_PROJECTION_CONTRACT_MISMATCH');
      }
      const expectedType =
        observation.fieldKey === 'registration_date'
          ? ValueType.DATE
          : FIELD_DEFINITION_BY_KEY.get(observation.fieldKey)?.valueType;
      if (!expectedType || observation.valueType !== expectedType) {
        projectionError('SNAPSHOT_PROJECTION_CONTRACT_MISMATCH');
      }
      if (
        PRESENCE_ONLY_FIELD_KEYS.has(observation.fieldKey) &&
        (observation.valueType !== ValueType.BOOLEAN ||
          observation.privacyTransform !==
            ClinicalOnePrivacyTransform.PRESENT_BOOLEAN)
      ) {
        projectionError('SNAPSHOT_PROJECTION_CONTRACT_MISMATCH');
      }
      this.assertTypedValue(observation);
      seen.add(observation.fieldKey);
      result.set(observation.fieldKey, observation);
    }
    return result;
  }

  private registrationDate(
    observation: ClinicalOneSnapshotObservation | undefined,
  ): Date | null {
    if (!observation || !observation.isPresent) return null;
    if (!(observation.valueDate instanceof Date)) {
      projectionError('SNAPSHOT_PROJECTION_CONTRACT_MISMATCH');
    }
    return observation.valueDate;
  }

  private assertTypedValue(observation: ClinicalOneSnapshotObservation): void {
    const values = [
      observation.valueText,
      observation.valueDate,
      observation.valueNumber,
      observation.valueBoolean,
    ].filter((value) => value !== null);
    if (!observation.isPresent) {
      if (values.length > 0) {
        projectionError('SNAPSHOT_PROJECTION_CONTRACT_MISMATCH');
      }
      return;
    }
    const valid =
      (observation.valueType === ValueType.TEXT ||
      observation.valueType === ValueType.STATUS
        ? typeof observation.valueText === 'string'
        : observation.valueType === ValueType.DATE
          ? observation.valueDate instanceof Date
          : observation.valueType === ValueType.NUMBER
            ? typeof observation.valueNumber === 'number' &&
              Number.isFinite(observation.valueNumber)
            : observation.valueType === ValueType.BOOLEAN
              ? typeof observation.valueBoolean === 'boolean'
              : false) && values.length === 1;
    if (!valid) projectionError('SNAPSHOT_PROJECTION_CONTRACT_MISMATCH');
  }

  private typedValue(
    observation: ClinicalOneSnapshotObservation,
    valueType: ValueType,
  ) {
    if (observation.valueType !== valueType || !observation.isPresent) {
      return projectionError('SNAPSHOT_PROJECTION_CONTRACT_MISMATCH');
    }
    return {
      valueText: observation.valueText,
      valueDate: observation.valueDate,
      valueNumber: observation.valueNumber,
      valueBoolean: observation.valueBoolean,
      valueJson: Prisma.DbNull,
    };
  }

  private async resolveSubject(
    transaction: Prisma.TransactionClient,
    snapshot: SnapshotWithObservations,
    registrationDate: Date | null,
  ): Promise<SubjectIdentity> {
    const [c1Matches, numberMatch, linkedSubject] = await Promise.all([
      transaction.subject.findMany({
        where: { c1SubjectId: snapshot.c1SubjectId },
        select: { id: true, subjectNumber: true, c1SubjectId: true },
        take: 2,
      }),
      transaction.subject.findUnique({
        where: { subjectNumber: snapshot.subjectNumber },
        select: { id: true, subjectNumber: true, c1SubjectId: true },
      }),
      snapshot.subjectId
        ? transaction.subject.findUnique({
            where: { id: snapshot.subjectId },
            select: { id: true, subjectNumber: true, c1SubjectId: true },
          })
        : Promise.resolve(null),
    ]);

    if (c1Matches.length > 1) projectionError('SUBJECT_IDENTITY_CONFLICT');
    for (const candidate of [numberMatch, linkedSubject]) {
      if (
        candidate?.c1SubjectId &&
        candidate.c1SubjectId !== snapshot.c1SubjectId
      ) {
        projectionError('SUBJECT_IDENTITY_CONFLICT');
      }
    }
    const candidates = new Map<string, SubjectIdentity>();
    for (const candidate of [c1Matches[0], numberMatch, linkedSubject]) {
      if (candidate) candidates.set(candidate.id, candidate);
    }
    if (candidates.size > 1) projectionError('SUBJECT_IDENTITY_CONFLICT');

    const identity = {
      subjectNumber: snapshot.subjectNumber,
      c1SubjectId: snapshot.c1SubjectId,
      screeningNumber: snapshot.screeningNumber,
      registrationDate,
      lastSyncedAt: snapshot.capturedAt,
    };
    const existing = [...candidates.values()][0];
    if (existing) {
      return transaction.subject.update({
        where: { id: existing.id },
        data: identity,
        select: { id: true, subjectNumber: true, c1SubjectId: true },
      });
    }
    const unknownSite = await transaction.site.upsert({
      where: { code: UNKNOWN_SITE_CODE },
      update: {},
      create: { code: UNKNOWN_SITE_CODE, name: UNKNOWN_SITE_NAME },
      select: { id: true },
    });
    return transaction.subject.create({
      data: { ...identity, siteId: unknownSite.id },
      select: { id: true, subjectNumber: true, c1SubjectId: true },
    });
  }

  private async ensureCatalog(
    transaction: Prisma.TransactionClient,
  ): Promise<Map<string, CatalogField>> {
    const existingFields = await transaction.monitoringField.findMany({
      where: { key: { in: STAGE1_C1_FIELD_KEYS } },
      select: {
        id: true,
        key: true,
        label: true,
        sourceType: true,
        valueType: true,
        isDashboardVisible: true,
        isManuallyEditable: true,
        displayOrder: true,
      },
    });
    const existingByKey = new Map(
      existingFields.map((field) => [field.key, field]),
    );
    const result = new Map<string, CatalogField>();
    for (const definition of STAGE1_FIELD_DEFINITIONS) {
      const sourceType = stage1FieldSourceType(definition.key);
      const existing = existingByKey.get(definition.key);
      const isCurrent =
        existing &&
        existing.label === definition.label &&
        existing.sourceType === sourceType &&
        existing.valueType === definition.valueType &&
        existing.isDashboardVisible &&
        !existing.isManuallyEditable &&
        existing.displayOrder === definition.displayOrder;
      const field = isCurrent
        ? existing
        : await transaction.monitoringField.upsert({
            where: { key: definition.key },
            update: {
              label: definition.label,
              sourceType,
              valueType: definition.valueType,
              isDashboardVisible: true,
              isManuallyEditable: false,
              displayOrder: definition.displayOrder,
            },
            create: {
              key: definition.key,
              label: definition.label,
              sourceType,
              valueType: definition.valueType,
              isDashboardVisible: true,
              isManuallyEditable: false,
              displayOrder: definition.displayOrder,
            },
          });
      result.set(definition.key, {
        id: field.id,
        key: definition.key,
        valueType: definition.valueType,
      });
    }
    return result;
  }
}
