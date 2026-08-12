import { OverallStatus, SourceType, TrafficLight, ValueType } from '@prisma/client';
import {
  calculateStage2Status,
  projectStage2DraftReports,
  STAGE2_DRAFT_RULE_VERSION,
} from './stage2-draft.projection';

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

describe('Stage 2 draft projection', () => {
  it('keeps repeated ZERO reports as separate report instances', () => {
    const reports = projectStage2DraftReports([
      row(),
      row({ 'Question Label': 'Issue Date', Value: '01-Jul-2026' }),
      row({ 'Question Label': 'Date Sent to Site', Value: '02-Jul-2026' }),
      row({ 'Question Label': 'Follow-up Status', Value: 'Pending' }),
      row({
        'Repeating Section Number': '2',
        'Question Label': 'Report Type',
        Value: 'Clinical Report',
      }),
      row({
        'Repeating Section Number': '2',
        'Question Label': 'Issue Date',
        Value: '03-Jul-2026',
      }),
      row({
        'Repeating Section Number': '2',
        'Question Label': 'Follow-up Status',
        Value: 'Resolved',
      }),
    ]);

    expect(reports).toHaveLength(2);
    const molecular = reports.find((report) => report.reportType === 'Molecular Report');
    const clinical = reports.find((report) => report.reportType === 'Clinical Report');
    expect(molecular).toEqual(
      expect.objectContaining({
        sourceEventId: 'event-10',
        sourceFormId: 'form-20',
        repeatInstance: '1',
        pendingFollowUp: true,
        overallStatus: OverallStatus.PENDING,
        trafficLight: TrafficLight.AMBER,
        issueDate: expect.any(Date),
        sentToSiteDate: expect.any(Date),
      }),
    );
    expect(clinical).toEqual(
      expect.objectContaining({
        repeatInstance: '2',
        pendingFollowUp: false,
        overallStatus: OverallStatus.COMPLETE,
        trafficLight: TrafficLight.GREEN,
      }),
    );
    expect(molecular?.sourceKey).not.toBe(clinical?.sourceKey);
  });

  it('replays removed values and does not retain a stale pending item', () => {
    const reports = projectStage2DraftReports([
      row(),
      row({ 'Question Label': 'Issue Date', Value: '01-Jul-2026' }),
      row({ 'Question Label': 'Follow-up Status', Value: 'Pending' }),
      row({
        'Question Label': 'Follow-up Status',
        'Type of Change': 'REMOVED',
        'Date & Time': '02-Jul-2026 10:00',
        Value: 'Pending',
      }),
    ]);

    expect(reports).toHaveLength(1);
    expect(reports[0].pendingFollowUp).toBe(false);
    expect(reports[0].fields.find((field) => field.fieldKey === 'follow_up_status')).toBeUndefined();
    expect(reports[0].fields.find((field) => field.fieldKey === 'pending_follow_up')).toEqual(
      expect.objectContaining({
        sourceType: SourceType.DERIVED,
        valueType: ValueType.BOOLEAN,
        value: false,
      }),
    );
  });

  it('replays DELETED values and does not retain a stale Stage 2 item', () => {
    const reports = projectStage2DraftReports([
      row(),
      row({ 'Question Label': 'Follow-up Status', Value: 'Pending' }),
      row({
        'Question Label': 'Follow-up Status',
        'Type of Change': 'DELETED',
        'Date & Time': '02-Jul-2026 10:00',
        Value: 'Pending',
      }),
    ]);

    expect(reports).toHaveLength(1);
    expect(reports[0].fields.find((field) => field.fieldKey === 'follow_up_status')).toBeUndefined();
  });

  it('preserves unconfirmed C1 questions as typed rows without making them required', () => {
    const reports = projectStage2DraftReports([
      row(),
      row({
        'Question ID': 'C1.ITEM.987',
        'Question Label': 'Future Project Field',
        Value: 'Source value',
      }),
    ]);

    const future = reports[0].fields.find((field) => field.label === 'Future Project Field');
    expect(future).toEqual(
      expect.objectContaining({
        fieldKey: 'c1_c1_item_987',
        sourceFieldId: 'C1.ITEM.987',
        sourceType: SourceType.C1,
        valueType: ValueType.TEXT,
        value: 'Source value',
        isRequired: false,
        isDashboardVisible: false,
      }),
    );
    expect(STAGE2_DRAFT_RULE_VERSION).toBe('stage2-draft-v1');
  });

  it('returns the explicit empty/not-applicable Stage 2 state', () => {
    const reports = projectStage2DraftReports([
      row({
        'Visit/Event Title': 'Registration',
        'Form Title': 'Patient Demographics',
        'Question Label': 'Last name',
        Value: 'Blinded',
      }),
    ]);
    expect(reports).toEqual([]);
    expect(calculateStage2Status(reports)).toEqual(
      expect.objectContaining({
        overallStatus: OverallStatus.NOT_APPLICABLE,
        trafficLight: TrafficLight.GREY,
        requiredCount: 0,
        fieldStatuses: {},
      }),
    );
  });

  it('aggregates pending and complete report instances independently', () => {
    const reports = projectStage2DraftReports([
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
    ]);

    expect(calculateStage2Status(reports)).toEqual(
      expect.objectContaining({
        overallStatus: OverallStatus.PENDING,
        trafficLight: TrafficLight.AMBER,
        pendingCount: 1,
        completeCount: 1,
        requiredCount: 0,
      }),
    );
  });

  it('does not treat an explicit no-follow-up value as pending', () => {
    const reports = projectStage2DraftReports([
      row(),
      row({
        'Question Label': 'Follow-up Status',
        Value: 'No follow-up required',
      }),
    ]);

    expect(reports[0]).toEqual(
      expect.objectContaining({
        pendingFollowUp: false,
        overallStatus: OverallStatus.COMPLETE,
      }),
    );
  });

  it('uses the later C1 row when approved labels alias the same field', () => {
    const reports = projectStage2DraftReports([
      row(),
      row({
        'Question Label': 'Issue Date',
        'Date & Time': '01-Jul-2026 10:00',
        Value: '01-Jul-2026',
      }),
      row({
        'Question Label': 'Date Report Issued',
        'Date & Time': '02-Jul-2026 10:00',
        Value: '02-Jul-2026',
      }),
    ]);

    const issueFields = reports[0].fields.filter(
      (field) => field.fieldKey === 'issue_date',
    );
    expect(issueFields).toHaveLength(1);
    expect((issueFields[0].value as Date).toISOString()).toBe(
      '2026-07-02T00:00:00.000Z',
    );
    expect(reports[0].issueDate?.toISOString()).toBe('2026-07-02T00:00:00.000Z');
  });

  it('bounds indexed source identities without making collisions likely', () => {
    const reports = projectStage2DraftReports([
      row({
        'Visit/Event ID': 'event-'.padEnd(2000, 'e'),
        'Form ID': 'form-'.padEnd(2000, 'f'),
        'Repeating Section Number': 'repeat-'.padEnd(500, 'r'),
        Value: 'Report Type '.padEnd(1000, 't'),
      }),
    ]);

    expect(reports[0].sourceEventId).toHaveLength(500);
    expect(reports[0].sourceFormId).toHaveLength(500);
    expect(reports[0].repeatInstance).toHaveLength(100);
    expect(reports[0].reportType).toHaveLength(200);

    const unicode = projectStage2DraftReports([
      row({ 'Visit/Event ID': '会'.repeat(1000) }),
    ])[0];
    expect(Buffer.byteLength(unicode.sourceEventId, 'utf8')).toBeLessThanOrEqual(500);
  });
});
