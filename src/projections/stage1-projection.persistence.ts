import {
  OverallStatus,
  Prisma,
  ValueType,
} from '@prisma/client';
import { makeTypedValue } from '../common/utils/value.util';
import { PrismaService } from '../prisma.service';
import {
  calculateStage1Status,
  Stage1StatusResult,
  STAGE1_FIELD_DEFINITIONS,
  stage1FieldSourceType,
} from '../modules/stage1-monitoring';
import { EffectiveFieldProjection } from './effective-field.projection';

export const STAGE1_KEY = 'stage1';
export const STAGE1_RULE_VERSION = 'stage1-v2';

type DatabaseClient = PrismaService | Prisma.TransactionClient;

type ProjectionDefinition = {
  key: string;
  label: string;
  valueType: ValueType;
  displayOrder: number;
  required: boolean;
  defaultOrigin: string;
};

const PROJECTION_DEFINITIONS: ProjectionDefinition[] = [
  {
    key: 'registration_date',
    label: 'Registration Date',
    valueType: ValueType.DATE,
    displayOrder: 0,
    required: true,
    defaultOrigin: 'C1',
  },
  {
    key: 'nsc',
    label: 'NSC Assignment',
    valueType: ValueType.TEXT,
    displayOrder: 10,
    required: true,
    defaultOrigin: 'MANUAL',
  },
  ...STAGE1_FIELD_DEFINITIONS.map((definition) => ({
    key: definition.key,
    label: definition.label,
    valueType: definition.valueType,
    displayOrder: definition.displayOrder,
    required: definition.required,
    defaultOrigin: stage1FieldSourceType(definition.key),
  })),
  {
    key: 'central_review_due_date',
    label: 'Central Review Due Date',
    valueType: ValueType.DATE,
    displayOrder: 300,
    required: false,
    defaultOrigin: 'DERIVED',
  },
];

function dateOrNull(value: unknown): Date | null {
  if (value === undefined || value === null || value === '') return null;
  const date = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date;
}

function typedColumns(valueType: ValueType, value: unknown) {
  const typed = makeTypedValue(valueType, value);
  return {
    valueText: null,
    valueDate: null,
    valueNumber: null,
    valueBoolean: null,
    valueJson: Prisma.DbNull,
    ...typed,
  };
}

export function calculatePersistedStage1Projection(
  subject: any,
  effectiveFields: EffectiveFieldProjection[],
  asOf = new Date(),
) {
  const effectiveByKey = new Map(
    effectiveFields.map((field) => [field.key, field]),
  );
  const fieldValues = Object.fromEntries(
    effectiveFields.map((field) => [field.key, field.value]),
  );
  const status = calculateStage1Status({
    registrationDate: subject.registrationDate,
    centralReviewDueDate: dateOrNull(fieldValues.central_review_due_date),
    nscAssignment: fieldValues.nsc,
    fieldValues,
    asOf,
  });

  const fields = PROJECTION_DEFINITIONS.map((definition) => {
    const effective = effectiveByKey.get(definition.key);
    const value = definition.key === 'registration_date'
      ? subject.registrationDate ?? null
      : effective?.value ?? null;
    const fieldStatus = status.fieldStatuses[definition.key] ?? null;
    return {
      subjectId: subject.id,
      stageKey: STAGE1_KEY,
      fieldKey: definition.key,
      label: effective?.label ?? definition.label,
      origin: effective?.origin ?? definition.defaultOrigin,
      valueType: definition.valueType,
      ...typedColumns(definition.valueType, value),
      fieldStatus: fieldStatus as OverallStatus | null,
      isRequired: definition.required,
      isApplicable: fieldStatus !== OverallStatus.NOT_APPLICABLE,
      displayOrder: definition.displayOrder,
      sourceUpdatedAt: dateOrNull(effective?.sourceUpdatedAt),
      projectedAt: asOf,
      ruleVersion: STAGE1_RULE_VERSION,
    };
  });

  return { status, fields };
}

export async function persistStage1Projection(
  db: DatabaseClient,
  subject: any,
  effectiveFields: EffectiveFieldProjection[],
  asOf = new Date(),
): Promise<Stage1StatusResult> {
  const { status, fields } = calculatePersistedStage1Projection(
    subject,
    effectiveFields,
    asOf,
  );

  await db.subjectFieldProjection.deleteMany({
    where: { subjectId: subject.id, stageKey: STAGE1_KEY },
  });
  await db.subjectFieldProjection.createMany({ data: fields });
  await db.subjectStageStatus.upsert({
    where: {
      subjectId_stageKey: { subjectId: subject.id, stageKey: STAGE1_KEY },
    },
    update: {
      overallStatus: status.overallStatus,
      trafficLight: status.trafficLight,
      missingCount: status.missingCount,
      pendingCount: status.pendingCount,
      completeCount: status.completeCount,
      overdueCount: status.overdueCount,
      notApplicableCount: status.notApplicableCount,
      requiredCount: status.requiredCount,
      dueDate: status.dueDate,
      fieldStatusesJson: status.fieldStatuses,
      calculatedAt: asOf,
      ruleVersion: STAGE1_RULE_VERSION,
    },
    create: {
      subjectId: subject.id,
      stageKey: STAGE1_KEY,
      overallStatus: status.overallStatus,
      trafficLight: status.trafficLight,
      missingCount: status.missingCount,
      pendingCount: status.pendingCount,
      completeCount: status.completeCount,
      overdueCount: status.overdueCount,
      notApplicableCount: status.notApplicableCount,
      requiredCount: status.requiredCount,
      dueDate: status.dueDate,
      fieldStatusesJson: status.fieldStatuses,
      calculatedAt: asOf,
      ruleVersion: STAGE1_RULE_VERSION,
    },
  });
  await db.subject.update({
    where: { id: subject.id },
    data: {
      overallStatus: status.overallStatus,
      trafficLight: status.trafficLight,
      missingCount: status.missingCount,
      pendingCount: status.pendingCount,
      completeCount: status.completeCount,
      overdueCount: status.overdueCount,
      stage1DueDate: status.dueDate,
      statusCalculatedAt: asOf,
      updatedAt: new Date(),
    },
  });
  return status;
}
