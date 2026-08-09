import { ClinicalOneResponseSchemaObservation } from './clinical-one.client';
import {
  runClinicalOneContractProbe,
  safeClinicalOneProbeError,
} from './clinical-one-contract-probe';
import {
  ClinicalOneConfigError,
  ClinicalOneContractError,
  ClinicalOneRequestError,
} from './clinical-one.errors';
import { summarizeClinicalOneJsonShape } from './clinical-one-json-shape';
import { ClinicalOneMappingSource } from './clinical-one-mapping.types';
import {
  ClinicalOneEventFilter,
  ClinicalOneFormAssociationsResponse,
  ClinicalOneSubjectEventsResponse,
  ClinicalOneSubjectIdentity,
} from './clinical-one.types';

const SUBJECT_ID = '11111111111111111111111111111111';
const ITEM_ID = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
const EVENT_ID = 'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const FORM_ID = 'CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC';
const FORM_SECTION_ID = 'DDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDD';

const SOURCE: ClinicalOneMappingSource = {
  sourceKey: 'test_source',
  visitId: EVENT_ID,
  visitTitle: 'Test visit',
  formId: FORM_ID,
  formTitle: 'Test form',
  itemId: ITEM_ID,
  itemRefName: 'TEST',
  questionLabel: 'Test question',
  questionType: 'text',
  fetchStrategy: 'SUBJECT_ITEMS_AND_VISIT_ASSOCIATIONS',
};

function options(overrides: Record<string, unknown> = {}) {
  return {
    startDate: new Date('2026-08-04T00:00:00.000Z'),
    endDate: new Date('2026-08-04T00:10:00.000Z'),
    events: ['Enrolled', 'New'] as ClinicalOneEventFilter[],
    itemIds: [ITEM_ID],
    associationEventIds: [EVENT_ID],
    mappingSources: [SOURCE],
    expectedStudyVersions: ['1.0.0.37'],
    mappingVersion: 'zero2-test-stage1-1.0.0.37-v1',
    mappingStatus: 'DRAFT',
    mappingFingerprint: 'fingerprint',
    now: () => Date.parse('2026-08-04T00:20:00.000Z'),
    ...overrides,
  };
}

function events(eventId = 'New'): ClinicalOneSubjectEventsResponse {
  return {
    studyId: '6CB2D67E502542918EEE047B62361193',
    mode: 'test',
    events: [{ eventId, subjects: [SUBJECT_ID] }],
  };
}

describe('Clinical One contract probe', () => {
  it('treats a valid empty Events response as supported', async () => {
    const client = {
      getSubjectEvents: jest.fn(async () => ({ events: [] })),
      getSubject: jest.fn(),
      getSubjectItems: jest.fn(),
      getFormAssociations: jest.fn(),
    };

    const report = await runClinicalOneContractProbe(client, options());

    expect(report.overall).toBe('EVENTS_ONLY');
    expect(report.eventFilters).toEqual([
      {
        filter: 'Enrolled',
        outcome: 'SUPPORTED',
        durationMs: 0,
        responseEventTypes: [],
        subjectReferenceCount: 0,
        uniqueSubjectCount: 0,
      },
      {
        filter: 'New',
        outcome: 'SUPPORTED',
        durationMs: 0,
        responseEventTypes: [],
        subjectReferenceCount: 0,
        uniqueSubjectCount: 0,
      },
    ]);
  });

  it('tests event filters independently and never emits discovered subject IDs', async () => {
    const client = {
      getSubjectEvents: jest.fn(async ({ events: filters }: { events: string[] }) => {
        if (filters[0] === 'Enrolled') {
          throw new ClinicalOneRequestError('subject events', 400, 'INVALID_EVENT');
        }
        return events(filters[0]);
      }),
      getSubject: jest.fn(),
      getSubjectItems: jest.fn(),
      getFormAssociations: jest.fn(),
    };

    const report = await runClinicalOneContractProbe(client, options());

    expect(report.overall).toBe('PARTIAL');
    expect(report.eventFilters).toEqual([
      expect.objectContaining({
        filter: 'Enrolled',
        outcome: 'REJECTED',
        error: expect.objectContaining({ status: 400, oracleCode: 'INVALID_EVENT' }),
      }),
      expect.objectContaining({
        filter: 'New',
        outcome: 'SUPPORTED',
        subjectReferenceCount: 1,
        uniqueSubjectCount: 1,
      }),
    ]);
    expect(JSON.stringify(report)).not.toContain(SUBJECT_ID);
    expect(client.getSubject).not.toHaveBeenCalled();
  });

  it('summarizes one approved subject without emitting identifiers or answer values', async () => {
    const identity: ClinicalOneSubjectIdentity = {
      id: SUBJECT_ID,
      subjectNumber: 'PRIVATE-SUBJECT-NUMBER',
      screeningNumber: 'PRIVATE-SCREENING-NUMBER',
      siteId: 'CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC',
      studyVersion: '1.0.0.37',
      state: 'PRIVATE-STATE',
    };
    const formAssociations: ClinicalOneFormAssociationsResponse = {
      dataElements: [
        {
          studyVersion: '1.0.0.37',
          subjectId: SUBJECT_ID,
          eventId: EVENT_ID,
          formId: FORM_ID,
          formSectionId: FORM_SECTION_ID,
          itemId: ITEM_ID,
          itemR: 'PRIVATE-ANSWER',
          itemF: 'PRIVATE-FORMATTED-ANSWER',
          itemD: 'PRIVATE-DECODED-ANSWER',
          verifiedStatus: 'VERIFIED',
          repeatFormNumber: 1,
          repeatSequenceNumber: 1,
        },
      ],
      formsAssociations: [
        {
          subjectId: SUBJECT_ID,
          srcEventId: EVENT_ID,
          srcFormId: FORM_ID,
          srcItemId: ITEM_ID,
          srcRepeatSequenceNumber: 1,
          associatedRepeatFormNumber: 1,
          associatedRepeatSequenceNumber: 1,
        },
      ],
    };
    const schemas: ClinicalOneResponseSchemaObservation[] = [
      {
        endpoint: 'subject details',
        shape: summarizeClinicalOneJsonShape({
          subjectNumber: 'PRIVATE-SUBJECT-NUMBER',
          value: 'PRIVATE-ANSWER',
        }),
      },
    ];
    const client = {
      getSubjectEvents: jest.fn(async () => events()),
      getSubject: jest.fn(async () => identity),
      getSubjectItems: jest.fn(async () => [
        {
          studyVersion: '1.0.0.37',
          subjectId: SUBJECT_ID,
          eventId: EVENT_ID,
          formId: FORM_ID,
          formSectionId: FORM_SECTION_ID,
          itemId: ITEM_ID,
          value: 'PRIVATE-ANSWER',
          repeatSequenceNumber: 1,
          operationType: 'MODIFIED',
        },
      ]),
      getFormAssociations: jest.fn(async () => formAssociations),
    };

    const report = await runClinicalOneContractProbe(
      client,
      options({ subjectId: SUBJECT_ID, responseSchemas: [...schemas, ...schemas] }),
    );
    const serialized = JSON.stringify(report);

    expect(report.overall).toBe('PASS');
    expect(report.reportVersion).toBe(2);
    expect(report.responseSchemas).toHaveLength(1);
    expect(report.subjectProbe).toMatchObject({
      outcome: 'COMPLETED',
      identity: {
        result: {
          studyVersion: '1.0.0.37',
          matchesExpectedStudyVersion: true,
        },
      },
      items: {
        result: {
          requestedItemCount: 1,
          returnedObservationCount: 1,
          mappedSourceCoverage: [
            {
              sourceKey: 'test_source',
              observationCount: 1,
            },
          ],
        },
      },
      associations: [
        {
          result: {
            verificationStatuses: ['VERIFIED'],
            mappedSourceEvidence: [
              {
                sourceKey: 'test_source',
                exactContextEvidence: {
                  exactContextPairCount: 1,
                  v2RowsWithoutExactContextPairCount: 0,
                  exactValueMatchCounts: {
                    v2ValueToV3ItemR: 1,
                  },
                },
              },
            ],
            repeatAssociationEvidence: {
              totalAssociationCount: 1,
              mappedSourceAssociationCount: 1,
              equalRepeatSequenceNumberCount: 1,
            },
          },
        },
      ],
    });
    for (const forbidden of [
      SUBJECT_ID,
      'PRIVATE-SUBJECT-NUMBER',
      'PRIVATE-SCREENING-NUMBER',
      'PRIVATE-ANSWER',
      'PRIVATE-FORMATTED-ANSWER',
      'PRIVATE-DECODED-ANSWER',
      'PRIVATE-STATE',
    ]) {
      expect(serialized).not.toContain(forbidden);
    }
  });

  it('compares V2 and V3 values only inside the exact mapped repeat context', async () => {
    const client = {
      getSubjectEvents: jest.fn(async () => events()),
      getSubject: jest.fn(async () => ({
        id: SUBJECT_ID,
        subjectNumber: 'PRIVATE-SUBJECT-NUMBER',
        studyVersion: '1.0.0.37',
        state: 'PRIVATE-STATE',
      })),
      getSubjectItems: jest.fn(async () => [
        {
          studyVersion: '1.0.0.37',
          subjectId: SUBJECT_ID,
          eventId: EVENT_ID,
          formId: FORM_ID,
          formSectionId: FORM_SECTION_ID,
          itemId: ITEM_ID,
          repeatSequenceNumber: 1,
          value: 'PRIVATE-REPEAT-A',
        },
        {
          studyVersion: '1.0.0.37',
          subjectId: SUBJECT_ID,
          eventId: EVENT_ID,
          formId: FORM_ID,
          formSectionId: FORM_SECTION_ID,
          itemId: ITEM_ID,
          repeatSequenceNumber: 2,
          value: 'PRIVATE-REPEAT-B',
        },
      ]),
      getFormAssociations: jest.fn(async () => ({
        dataElements: [
          {
            studyVersion: '1.0.0.37',
            subjectId: SUBJECT_ID,
            eventId: EVENT_ID,
            formId: FORM_ID,
            formSectionId: FORM_SECTION_ID,
            itemId: ITEM_ID,
            repeatSequenceNumber: 1,
            itemR: 'PRIVATE-REPEAT-B',
            verifiedStatus: 'NEVER_VERIFIED',
          },
          {
            studyVersion: '1.0.0.37',
            subjectId: SUBJECT_ID,
            eventId: EVENT_ID,
            formId: FORM_ID,
            formSectionId: FORM_SECTION_ID,
            itemId: ITEM_ID,
            repeatSequenceNumber: 2,
            itemR: 'PRIVATE-REPEAT-A',
            verifiedStatus: 'NEVER_VERIFIED',
          },
        ],
        formsAssociations: [],
      })),
    };

    const report = await runClinicalOneContractProbe(
      client,
      options({ subjectId: SUBJECT_ID }),
    );

    expect(report.subjectProbe).toMatchObject({
      outcome: 'COMPLETED',
      associations: [
        {
          result: {
            mappedSourceEvidence: [
              {
                sourceKey: 'test_source',
                exactContextEvidence: {
                  v2ContextGroupCount: 2,
                  v3ContextGroupCount: 2,
                  exactContextPairCount: 2,
                  v2RowsWithoutExactContextPairCount: 0,
                  v3ContextGroupsWithoutV2Count: 0,
                  exactValueMatchCounts: {
                    v2ValueToV3ItemR: 0,
                  },
                },
              },
            ],
          },
        },
      ],
    });
    expect(JSON.stringify(report)).not.toContain('PRIVATE-REPEAT');
  });

  it('rejects broad windows before making any API request', async () => {
    const client = {
      getSubjectEvents: jest.fn(),
      getSubject: jest.fn(),
      getSubjectItems: jest.fn(),
      getFormAssociations: jest.fn(),
    };

    await expect(
      runClinicalOneContractProbe(
        client,
        options({ endDate: new Date('2026-08-04T02:00:00.000Z') }),
      ),
    ).rejects.toBeInstanceOf(ClinicalOneConfigError);
    expect(client.getSubjectEvents).not.toHaveBeenCalled();
  });

  it('stops event probing after an authentication failure', async () => {
    const client = {
      getSubjectEvents: jest.fn(async () => {
        throw new ClinicalOneRequestError('OAuth token', 401, 'UNAUTHORIZED');
      }),
      getSubject: jest.fn(),
      getSubjectItems: jest.fn(),
      getFormAssociations: jest.fn(),
    };

    const report = await runClinicalOneContractProbe(
      client,
      options({ subjectId: SUBJECT_ID }),
    );

    expect(report.overall).toBe('FAILED');
    expect(report.eventFilters).toHaveLength(1);
    expect(client.getSubjectEvents).toHaveBeenCalledTimes(1);
    expect(client.getSubject).not.toHaveBeenCalled();
    expect(report.subjectProbe).toEqual({
      outcome: 'SKIPPED',
      reason: 'ACCESS_NOT_ESTABLISHED',
    });
  });

  it('reduces errors and JSON payloads to non-value diagnostics', () => {
    expect(
      safeClinicalOneProbeError(
        new ClinicalOneRequestError('subject items', 403, 'FORBIDDEN', false),
      ),
    ).toEqual({
      kind: 'REQUEST',
      endpoint: 'subject items',
      status: 403,
      oracleCode: 'FORBIDDEN',
      retryable: false,
    });
    expect(
      safeClinicalOneProbeError(
        new ClinicalOneContractError('subject events', 'MODE_MISMATCH'),
      ),
    ).toEqual({
      kind: 'CONTRACT',
      endpoint: 'subject events',
      contractCode: 'MODE_MISMATCH',
    });
    const shape = summarizeClinicalOneJsonShape({
      access_token: 'PRIVATE-TOKEN',
      nested: [{ value: 'PRIVATE-ANSWER' }],
      ABCDEF1234567890ABCDEF1234567890: 'PRIVATE-ID-VALUE',
    });
    const serialized = JSON.stringify(shape);
    expect(serialized).not.toContain('PRIVATE');
    expect(serialized).not.toContain('ABCDEF1234567890ABCDEF1234567890');
    expect(serialized).toContain('access_token');
    expect(serialized).toContain('redactedFieldCount');
  });
});
