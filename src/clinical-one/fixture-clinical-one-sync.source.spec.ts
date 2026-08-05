import {
  ClinicalOnePrivacyTransform,
  ClinicalOneSyncExecution,
  ClinicalOneSyncSource,
} from '@prisma/client';
import { FixtureClinicalOneSyncSource } from './fixture-clinical-one-sync.source';

describe('FixtureClinicalOneSyncSource', () => {
  it('returns deterministic, synthetic, pre-sanitized data without network access', async () => {
    const source = new FixtureClinicalOneSyncSource();
    const payload = {
      studyId: 'ABCDEF1234567890ABCDEF1234567890',
      mode: 'test',
      source: ClinicalOneSyncSource.FIXTURE,
      execution: ClinicalOneSyncExecution.INCREMENTAL,
      trigger: 'MANUAL',
      mappingVersion: 'fixture-v1',
      windowStart: '2026-08-03T00:00:00.000Z',
      windowEnd: '2026-08-03T00:10:00.000Z',
    } as const;
    const subjectIds = await source.discoverSubjectIds(payload);
    const snapshots = await Promise.all(
      subjectIds.map((subjectId) => source.loadSubjectSnapshot(payload, subjectId)),
    );

    expect(snapshots).toHaveLength(3);
    expect(new Set(subjectIds).size).toBe(3);
    expect(new Set(snapshots.map((snapshot) => snapshot.subjectNumber)).size).toBe(3);
    expect(snapshots[0].subjectNumber).toMatch(/^MOCK-/);
    expect(snapshots[0].observations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          fieldKey: 'current_oncologist_recorded',
          privacyTransform: ClinicalOnePrivacyTransform.PRESENT_BOOLEAN,
          valueBoolean: true,
        }),
      ]),
    );
    const serialized = JSON.stringify(snapshots);
    expect(serialized).not.toMatch(/@/);
    expect(serialized).not.toMatch(/dateOfBirth|\bdob\b|gender/i);
  });
});
