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

@Injectable()
export class FixtureClinicalOneSyncSource implements ClinicalOneSyncSourceAdapter {
  readonly source = ClinicalOneSyncSource.FIXTURE;
  private readonly subjectId = 'F1111111111111111111111111111111';

  async discoverSubjectIds(_payload: ClinicalOneSyncJobPayload): Promise<string[]> {
    return [this.subjectId];
  }

  async loadSubjectSnapshot(
    payload: ClinicalOneSyncJobPayload,
    c1SubjectId: string,
  ): Promise<ClinicalOneSubjectSnapshotInput> {
    if (c1SubjectId !== this.subjectId) {
      throw new Error('Fixture Clinical One subject was not discovered');
    }
    const sourceUpdatedAt = new Date(payload.windowEnd);
    return {
      c1SubjectId,
      subjectNumber: 'MOCK-ZERO2-0001',
      screeningNumber: 'MOCK-SCREEN-0001',
      c1SiteId: 'F2222222222222222222222222222222',
      studyVersion: 'fixture-1.0.0',
      subjectState: 'Enrolled',
      subjectStateDate: new Date('2026-07-01T00:00:00.000Z'),
      sourceUpdatedAt,
      observations: [
        {
          fieldKey: 'registration_date',
          sourceEventId: 'F3333333333333333333333333333333',
          sourceFormId: 'F4444444444444444444444444444444',
          sourceItemId: 'F5555555555555555555555555555555',
          valueType: ValueType.DATE,
          isPresent: true,
          privacyTransform: ClinicalOnePrivacyTransform.NONE,
          valueDate: new Date('2026-07-01T00:00:00.000Z'),
          operationType: 'CREATED',
          sourceUpdatedAt,
        },
        {
          fieldKey: 'current_oncologist_recorded',
          sourceEventId: 'F6666666666666666666666666666666',
          sourceFormId: 'F7777777777777777777777777777777',
          sourceItemId: 'F8888888888888888888888888888888',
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
