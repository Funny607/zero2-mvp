import { OverallStatus, TrafficLight } from '@prisma/client';
import { buildEffectiveFieldProjection } from './effective-field.projection';
import {
  calculatePersistedStage1Projection,
  persistStage1Projection,
  STAGE1_RULE_VERSION,
} from './stage1-projection.persistence';

describe('Stage 1 persisted projection', () => {
  const subject = {
    id: 'subject-1',
    registrationDate: new Date('2026-07-01T00:00:00.000Z'),
    updatedAt: new Date('2026-07-01T00:00:00.000Z'),
    monitoringValues: [],
    manualValues: [
      {
        field: {
          key: 'nsc',
          label: 'NSC Assignment',
          sourceType: 'MANUAL',
          valueType: 'TEXT',
          displayOrder: 10,
        },
        valueText: 'AB',
        updatedAt: new Date('2026-07-02T00:00:00.000Z'),
      },
    ],
    fieldOverrides: [],
  };

  it('materializes missing and effective fields with a versioned stage status', () => {
    const effective = buildEffectiveFieldProjection(subject);
    const result = calculatePersistedStage1Projection(
      subject,
      effective,
      new Date('2026-07-02T00:00:00.000Z'),
    );

    expect(result.fields).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          fieldKey: 'registration_date',
          valueDate: new Date('2026-07-01T00:00:00.000Z'),
          fieldStatus: OverallStatus.COMPLETE,
          ruleVersion: STAGE1_RULE_VERSION,
        }),
        expect.objectContaining({
          fieldKey: 'nsc',
          valueText: 'AB',
          origin: 'MANUAL',
        }),
        expect.objectContaining({
          fieldKey: 'registration_monitoring_status',
          valueText: null,
          fieldStatus: OverallStatus.MISSING,
        }),
      ]),
    );
    expect(result.status.overallStatus).toBe(OverallStatus.MISSING);
    expect(result.status.trafficLight).toBe(TrafficLight.AMBER);
  });

  it('replaces fields and updates stage and compatibility summaries together', async () => {
    const db = {
      subjectFieldProjection: {
        deleteMany: jest.fn(),
        createMany: jest.fn(),
      },
      subjectStageStatus: { upsert: jest.fn() },
      subject: { update: jest.fn() },
    };
    const effective = buildEffectiveFieldProjection(subject);

    await persistStage1Projection(
      db as any,
      subject,
      effective,
      new Date('2026-07-02T00:00:00.000Z'),
    );

    expect(db.subjectFieldProjection.deleteMany).toHaveBeenCalled();
    expect(db.subjectFieldProjection.createMany).toHaveBeenCalled();
    expect(db.subjectStageStatus.upsert).toHaveBeenCalled();
    expect(db.subject.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          overallStatus: OverallStatus.MISSING,
          trafficLight: TrafficLight.AMBER,
          stage1DueDate: new Date('2026-07-15T00:00:00.000Z'),
        }),
      }),
    );
  });
});
