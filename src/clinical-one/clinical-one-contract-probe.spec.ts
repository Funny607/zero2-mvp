import { ClinicalOneResponseSchemaObservation } from './clinical-one.client';
import {
  runClinicalOneContractProbe,
  safeClinicalOneProbeError,
} from './clinical-one-contract-probe';
import { ClinicalOneConfigError, ClinicalOneRequestError } from './clinical-one.errors';
import { summarizeClinicalOneJsonShape } from './clinical-one-json-shape';
import {
  ClinicalOneEventFilter,
  ClinicalOneFormAssociationsResponse,
  ClinicalOneSubjectEventsResponse,
  ClinicalOneSubjectIdentity,
} from './clinical-one.types';

const SUBJECT_ID = '11111111111111111111111111111111';
const ITEM_ID = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
const EVENT_ID = 'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';

function options(overrides: Record<string, unknown> = {}) {
  return {
    startDate: new Date('2026-08-04T00:00:00.000Z'),
    endDate: new Date('2026-08-04T00:10:00.000Z'),
    events: ['Enrolled', 'New'] as ClinicalOneEventFilter[],
    itemIds: [ITEM_ID],
    associationEventIds: [EVENT_ID],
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
          itemId: ITEM_ID,
          itemR: 'PRIVATE-ANSWER',
          itemF: 'PRIVATE-FORMATTED-ANSWER',
          itemD: 'PRIVATE-DECODED-ANSWER',
          verifiedStatus: 'VERIFIED',
          repeatFormNumber: 1,
        },
      ],
      formsAssociations: [
        {
          subjectId: SUBJECT_ID,
          associatedRepeatFormNumber: 1,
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
      options({ subjectId: SUBJECT_ID, responseSchemas: schemas }),
    );
    const serialized = JSON.stringify(report);

    expect(report.overall).toBe('PASS');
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
        },
      },
      associations: [
        {
          result: {
            verificationStatuses: ['VERIFIED'],
            v2ValueAgreement: { comparableRows: 1, equalsItemR: 1 },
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
