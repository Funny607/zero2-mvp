import { SourceType, ValueType } from '@prisma/client';
import { STAGE1_RULE_VERSION } from '../projections/stage1-projection.persistence';
import {
  stage1FieldSourceType,
  STAGE1_BUSINESS_TIME_ZONE,
  STAGE1_DUE_DATE_OFFSET_DAYS,
  STAGE1_FIELD_DEFINITIONS,
  STAGE1_STATUS_PRIORITY,
  STAGE1_TRAFFIC_LIGHT_BY_STATUS,
} from './stage1-monitoring';

export const STAGE1_CONTRACT_APPROVAL_STATUS = 'PROVISIONAL' as const;

/**
 * Public, read-only rule metadata for API clients. It prevents the UI from
 * becoming an independent source of truth while final customer approval is
 * still outstanding.
 */
export function buildStage1Contract() {
  const fields = [
    {
      key: 'registration_date',
      label: 'Registration Date',
      valueType: ValueType.DATE,
      displayOrder: 0,
      required: true,
      sourceType: SourceType.C1,
      completionRule: 'PRESENT',
      editable: false,
      overrideable: false,
      applicability: { type: 'ALWAYS' },
    },
    {
      key: 'nsc',
      label: 'NSC Assignment',
      valueType: ValueType.TEXT,
      displayOrder: 10,
      required: true,
      sourceType: SourceType.MANUAL,
      completionRule: 'PRESENT',
      editable: true,
      overrideable: false,
      applicability: { type: 'ALWAYS' },
    },
    ...STAGE1_FIELD_DEFINITIONS.map((definition) => ({
      key: definition.key,
      label: definition.label,
      valueType: definition.valueType,
      displayOrder: definition.displayOrder,
      required: definition.required,
      sourceType: stage1FieldSourceType(definition.key),
      completionRule: definition.classification,
      editable: false,
      overrideable: false,
      applicability: definition.key === 'central_review_cohort'
        ? {
            type: 'CONDITIONAL',
            fieldKey: 'diagnosis_visit_visible',
            operator: 'EQUALS',
            value: true,
          }
        : { type: 'ALWAYS' },
    })),
    {
      key: 'central_review_due_date',
      label: 'Central Review Due Date',
      valueType: ValueType.DATE,
      displayOrder: 300,
      required: false,
      sourceType: SourceType.DERIVED,
      completionRule: 'INFORMATIONAL',
      editable: false,
      overrideable: true,
      applicability: { type: 'ALWAYS' },
    },
  ].sort(
    (left, right) => left.displayOrder - right.displayOrder || left.key.localeCompare(right.key),
  );

  return {
    stageKey: 'stage1',
    ruleVersion: STAGE1_RULE_VERSION,
    approvalStatus: STAGE1_CONTRACT_APPROVAL_STATUS,
    approvalNote:
      'Implemented development baseline; final fields and conditional rules still require project/customer approval.',
    businessTimeZone: STAGE1_BUSINESS_TIME_ZONE,
    dueDateRule: {
      sourceFieldKey: 'registration_date',
      offsetCalendarDays: STAGE1_DUE_DATE_OFFSET_DAYS,
      inputFormat: 'YYYY-MM-DD',
      overdueWhen: 'BUSINESS_DATE_AFTER_DUE_DATE',
      overrideFieldKey: 'central_review_due_date',
    },
    effectiveValuePrecedence: ['OVERRIDE', 'MANUAL', 'C1', 'DERIVED'],
    statusPriority: [...STAGE1_STATUS_PRIORITY],
    trafficLightByStatus: STAGE1_TRAFFIC_LIGHT_BY_STATUS,
    fields,
  };
}
