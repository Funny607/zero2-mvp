import {
  ClinicalOneSyncExecution,
  ClinicalOneSyncSource,
} from '@prisma/client';
import { ClinicalOneConfigError } from './clinical-one.errors';
import { parseClinicalOneSyncJobPayload } from './clinical-one-sync.types';

const STUDY_ID = 'ABCDEF1234567890ABCDEF1234567890';

describe('Clinical One sync job payload', () => {
  it('normalizes a valid fixture payload', () => {
    expect(
      parseClinicalOneSyncJobPayload({
        studyId: STUDY_ID,
        mode: 'test',
        source: ClinicalOneSyncSource.FIXTURE,
        trigger: 'MANUAL',
        mappingVersion: 'fixture-v1',
        windowStart: '2026-08-03T00:00:00Z',
        windowEnd: '2026-08-03T00:10:00Z',
      }),
    ).toEqual({
      studyId: STUDY_ID,
      mode: 'test',
      source: ClinicalOneSyncSource.FIXTURE,
      execution: ClinicalOneSyncExecution.INCREMENTAL,
      trigger: 'MANUAL',
      mappingVersion: 'fixture-v1',
      windowStart: '2026-08-03T00:00:00.000Z',
      windowEnd: '2026-08-03T00:10:00.000Z',
    });
  });

  it('accepts an explicit reprocess execution', () => {
    expect(
      parseClinicalOneSyncJobPayload({
        studyId: STUDY_ID,
        mode: 'test',
        source: ClinicalOneSyncSource.FIXTURE,
        execution: ClinicalOneSyncExecution.REPROCESS,
        trigger: 'MANUAL',
        mappingVersion: 'fixture-v2',
        windowStart: '2026-08-03T00:00:00Z',
        windowEnd: '2026-08-03T00:10:00Z',
      }),
    ).toMatchObject({ execution: ClinicalOneSyncExecution.REPROCESS });
  });

  it('accepts an explicit full execution audit window', () => {
    expect(
      parseClinicalOneSyncJobPayload({
        studyId: STUDY_ID,
        mode: 'test',
        source: ClinicalOneSyncSource.FIXTURE,
        execution: ClinicalOneSyncExecution.FULL,
        trigger: 'MANUAL',
        mappingVersion: 'fixture-v2',
        windowStart: '1970-01-01T00:00:00Z',
        windowEnd: '2026-08-03T00:10:00Z',
      }),
    ).toMatchObject({ execution: ClinicalOneSyncExecution.FULL });
  });

  it.each([
    { studyId: 'lowercase' },
    { mode: 'production' },
    { source: 'UNKNOWN' },
    { execution: 'UNKNOWN' },
    { execution: null },
    { trigger: 'RETRY' },
    { mappingVersion: 'contains spaces' },
    { windowEnd: '2026-07-01T00:00:00Z' },
  ])('rejects an invalid payload override', (override) => {
    expect(() =>
      parseClinicalOneSyncJobPayload({
        studyId: STUDY_ID,
        mode: 'test',
        source: ClinicalOneSyncSource.FIXTURE,
        trigger: 'MANUAL',
        mappingVersion: 'fixture-v1',
        windowStart: '2026-08-03T00:00:00Z',
        windowEnd: '2026-08-03T00:10:00Z',
        ...override,
      }),
    ).toThrow(ClinicalOneConfigError);
  });
});
