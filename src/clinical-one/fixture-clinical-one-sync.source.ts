import {
  ClinicalOnePrivacyTransform,
  ClinicalOneSyncSource,
  ValueType,
} from '@prisma/client';
import { Injectable } from '@nestjs/common';
import {
  ClinicalOneSubjectSnapshotInput,
  ClinicalOneSyncJobPayload,
  ClinicalOneSyncSourceAdapter,
} from './clinical-one-sync.types';

type FixtureSubject = {
  c1SubjectId: string;
  subjectNumber: string;
  screeningNumber: string;
  registrationDate: string;
  sourceUpdatedAt: string;
};

const FIXTURE_SUBJECTS: readonly FixtureSubject[] = [
  {
    c1SubjectId: 'F1111111111111111111111111111111',
    subjectNumber: 'MOCK-ZERO2-0001',
    screeningNumber: 'MOCK-SCREEN-0001',
    registrationDate: '2026-07-01T00:00:00.000Z',
    sourceUpdatedAt: '2026-07-01T03:00:00.000Z',
  },
  {
    c1SubjectId: 'F2222222222222222222222222222222',
    subjectNumber: 'MOCK-ZERO2-0002',
    screeningNumber: 'MOCK-SCREEN-0002',
    registrationDate: '2026-07-03T00:00:00.000Z',
    sourceUpdatedAt: '2026-07-03T03:00:00.000Z',
  },
  {
    c1SubjectId: 'F3333333333333333333333333333333',
    subjectNumber: 'MOCK-ZERO2-0003',
    screeningNumber: 'MOCK-SCREEN-0003',
    registrationDate: '2026-07-05T00:00:00.000Z',
    sourceUpdatedAt: '2026-07-05T03:00:00.000Z',
  },
] as const;

@Injectable()
export class FixtureClinicalOneSyncSource
  implements ClinicalOneSyncSourceAdapter
{
  readonly source = ClinicalOneSyncSource.FIXTURE;

  async discoverSubjectIds(
    _payload: ClinicalOneSyncJobPayload,
  ): Promise<string[]> {
    return FIXTURE_SUBJECTS.map((subject) => subject.c1SubjectId);
  }

  async loadSubjectSnapshot(
    _payload: ClinicalOneSyncJobPayload,
    c1SubjectId: string,
  ): Promise<ClinicalOneSubjectSnapshotInput> {
    const subject = FIXTURE_SUBJECTS.find(
      (candidate) => candidate.c1SubjectId === c1SubjectId,
    );
    if (!subject) {
      throw new Error('Fixture Clinical One subject was not discovered');
    }
    const registrationDate = new Date(subject.registrationDate);
    const sourceUpdatedAt = new Date(subject.sourceUpdatedAt);
    return {
      c1SubjectId,
      subjectNumber: subject.subjectNumber,
      screeningNumber: subject.screeningNumber,
      c1SiteId: 'F9999999999999999999999999999999',
      studyVersion: 'fixture-1.0.0',
      subjectState: 'Enrolled',
      subjectStateDate: registrationDate,
      sourceUpdatedAt,
      observations: [
        {
          fieldKey: 'registration_date',
          sourceEventId: 'E1111111111111111111111111111111',
          sourceFormId: 'E2222222222222222222222222222222',
          sourceItemId: 'E3333333333333333333333333333333',
          valueType: ValueType.DATE,
          isPresent: true,
          privacyTransform: ClinicalOnePrivacyTransform.NONE,
          valueDate: registrationDate,
          operationType: 'CREATED',
          sourceUpdatedAt,
        },
        {
          fieldKey: 'current_oncologist_recorded',
          sourceEventId: 'E4444444444444444444444444444444',
          sourceFormId: 'E5555555555555555555555555555555',
          sourceItemId: 'E6666666666666666666666666666666',
          valueType: ValueType.BOOLEAN,
          isPresent: true,
          privacyTransform: ClinicalOnePrivacyTransform.PRESENT_BOOLEAN,
          valueBoolean: true,
          sourceUpdatedAt,
        },
      ],
    };
  }
}
