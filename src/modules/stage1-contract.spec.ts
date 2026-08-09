import { OverallStatus, SourceType, TrafficLight } from '@prisma/client';
import { buildStage1Contract } from './stage1-contract';

describe('Stage 1 public rule contract', () => {
  it('publishes the implemented fields, controlled writes, date rule and status priority', () => {
    const contract = buildStage1Contract();
    const fields = Object.fromEntries(
      contract.fields.map((field) => [field.key, field]),
    );

    expect(contract).toEqual(
      expect.objectContaining({
        stageKey: 'stage1',
        ruleVersion: 'stage1-v2',
        approvalStatus: 'APPROVED',
        businessTimeZone: 'Australia/Sydney',
        dueDateRule: expect.objectContaining({
          sourceFieldKey: 'registration_date',
          offsetCalendarDays: 14,
          inputFormat: 'YYYY-MM-DD',
          overdueWhen: 'BUSINESS_DATE_AFTER_DUE_DATE',
        }),
        effectiveValuePrecedence: ['MANUAL', 'C1', 'DERIVED'],
        statusPriority: [
          OverallStatus.OVERDUE,
          OverallStatus.MISSING,
          OverallStatus.PENDING,
          OverallStatus.COMPLETE,
          OverallStatus.NOT_APPLICABLE,
        ],
      }),
    );
    expect(contract.trafficLightByStatus).toEqual({
      [OverallStatus.OVERDUE]: TrafficLight.RED,
      [OverallStatus.MISSING]: TrafficLight.AMBER,
      [OverallStatus.PENDING]: TrafficLight.AMBER,
      [OverallStatus.COMPLETE]: TrafficLight.GREEN,
      [OverallStatus.NOT_APPLICABLE]: TrafficLight.GREY,
    });
    expect(fields.nsc).toEqual(
      expect.objectContaining({
        sourceType: SourceType.MANUAL,
        required: true,
        editable: true,
        overrideable: false,
      }),
    );
    expect(fields.central_review_due_date).toEqual(
      expect.objectContaining({
        sourceType: SourceType.DERIVED,
        editable: false,
        overrideable: false,
      }),
    );
    expect(contract.dueDateRule).not.toHaveProperty('overrideFieldKey');
    expect(contract.approvalNote).toBe(
      'Batch 7H approved the current Stage 1 fields, status, due-date, and retention rules.',
    );
    expect(fields.central_review_cohort.applicability).toEqual({
      type: 'CONDITIONAL',
      fieldKey: 'diagnosis_visit_visible',
      operator: 'EQUALS',
      value: true,
    });
    expect(contract.fields).toHaveLength(32);
  });
});
