import {
  ClinicalOneSyncExecution,
  ClinicalOneSyncSource,
} from '@prisma/client';
import mappingJson from '../../config/clinical-one/zero2-test-stage1-1.0.0.37-v1.json';
import { ApiClinicalOneSyncSource } from './api-clinical-one-sync.source';
import { ClinicalOneSyncError } from './clinical-one.errors';
import {
  clinicalOneMappingAssociationVisitIds,
  clinicalOneMappingItemIds,
  parseClinicalOneMappingDocument,
} from './clinical-one-mapping';

const SUBJECT_ID = '11111111111111111111111111111111';
const OTHER_SUBJECT_ID = '22222222222222222222222222222222';
const MAPPING_VERSION = 'zero2-test-stage1-1.0.0.37-v1';

const draftMapping = parseClinicalOneMappingDocument(mappingJson);
const publishedMapping = parseClinicalOneMappingDocument({
  ...mappingJson,
  status: 'PUBLISHED',
  activationBlockers: [],
});

const payload = {
  studyId: publishedMapping.studyId,
  mode: publishedMapping.mode,
  source: ClinicalOneSyncSource.API,
  execution: ClinicalOneSyncExecution.INCREMENTAL,
  trigger: 'MANUAL' as const,
  mappingVersion: MAPPING_VERSION,
  windowStart: '2026-08-03T00:00:00.000Z',
  windowEnd: '2026-08-03T00:10:00.000Z',
};

function provider(mapping = publishedMapping) {
  return {
    get: jest.fn().mockResolvedValue({
      mapping,
      fingerprint: 'f'.repeat(64),
    }),
  };
}

function client() {
  return {
    getFullSubjectEvents: jest.fn().mockResolvedValue({ events: [] }),
    getIncrementalSubjectEvents: jest.fn().mockResolvedValue({ events: [] }),
    getSubject: jest.fn().mockResolvedValue({
      id: SUBJECT_ID,
      subjectNumber: 'Z08-0001',
      screeningNumber: 'SCR-1',
      siteId: '33333333333333333333333333333333',
      studyVersion: '1.0.0.37',
      state: 'Enrolled',
      stateDate: '2026-05-22T00:00:00.000Z',
      sourceTimeStamp: '2026-08-03T00:05:00.000Z',
    }),
    getSubjectItems: jest.fn().mockResolvedValue([]),
    getFormAssociations: jest.fn().mockResolvedValue({
      dataElements: [],
      formsAssociations: [],
    }),
  };
}

describe('ApiClinicalOneSyncSource', () => {
  const originalEnabled = process.env.C1_API_SYNC_ENABLED;

  afterEach(() => {
    if (originalEnabled === undefined) delete process.env.C1_API_SYNC_ENABLED;
    else process.env.C1_API_SYNC_ENABLED = originalEnabled;
  });

  it('stops before mapping or credential loading when the API gate is disabled', async () => {
    delete process.env.C1_API_SYNC_ENABLED;
    const clientFactory = { createFor: jest.fn() };
    const mappingProvider = { get: jest.fn() };
    const source = new ApiClinicalOneSyncSource(
      clientFactory as any,
      mappingProvider as any,
    );

    await expect(source.discoverSubjectIds(payload)).rejects.toMatchObject({
      code: 'API_SOURCE_NOT_ENABLED',
    });
    expect(mappingProvider.get).not.toHaveBeenCalled();
    expect(clientFactory.createFor).not.toHaveBeenCalled();
  });

  it('stops before credential loading when the mapping remains draft', async () => {
    process.env.C1_API_SYNC_ENABLED = 'true';
    const clientFactory = { createFor: jest.fn() };
    const mappingProvider = provider(draftMapping);
    const source = new ApiClinicalOneSyncSource(
      clientFactory as any,
      mappingProvider as any,
    );

    await expect(source.discoverSubjectIds(payload)).rejects.toMatchObject({
      code: 'MAPPING_NOT_PUBLISHED',
    });
    expect(clientFactory.createFor).not.toHaveBeenCalled();
  });

  it('discovers subjects from the complete event window and deduplicates them', async () => {
    process.env.C1_API_SYNC_ENABLED = 'true';
    const c1Client = client();
    c1Client.getIncrementalSubjectEvents.mockResolvedValue({
      events: [
        { eventId: 'New', subjects: [SUBJECT_ID] },
        {
          eventId: 'DataElement_Change',
          subjects: [SUBJECT_ID, OTHER_SUBJECT_ID],
        },
      ],
    });
    const clientFactory = { createFor: jest.fn().mockReturnValue(c1Client) };
    const source = new ApiClinicalOneSyncSource(
      clientFactory as any,
      provider() as any,
    );

    await expect(source.discoverSubjectIds(payload)).resolves.toEqual([
      SUBJECT_ID,
      OTHER_SUBJECT_ID,
    ]);
    expect(c1Client.getIncrementalSubjectEvents).toHaveBeenCalledWith({
      startDate: new Date(payload.windowStart),
      endDate: new Date(payload.windowEnd),
    });
    expect(clientFactory.createFor).toHaveBeenCalledWith(
      payload.studyId,
      payload.mode,
    );
  });

  it('uses unbounded documented event discovery for a full execution', async () => {
    process.env.C1_API_SYNC_ENABLED = 'true';
    const c1Client = client();
    c1Client.getFullSubjectEvents.mockResolvedValue({
      events: [{ eventId: 'New', subjects: [SUBJECT_ID] }],
    });
    const source = new ApiClinicalOneSyncSource(
      { createFor: jest.fn().mockReturnValue(c1Client) } as any,
      provider() as any,
    );

    await expect(
      source.discoverSubjectIds({
        ...payload,
        execution: ClinicalOneSyncExecution.FULL,
      }),
    ).resolves.toEqual([SUBJECT_ID]);
    expect(c1Client.getFullSubjectEvents).toHaveBeenCalledWith();
    expect(c1Client.getIncrementalSubjectEvents).not.toHaveBeenCalled();
  });

  it('loads only mapped items and association visits, then applies privacy transforms', async () => {
    process.env.C1_API_SYNC_ENABLED = 'true';
    const c1Client = client();
    c1Client.getSubjectItems.mockResolvedValue([
      {
        studyVersion: '1.0.0.37',
        subjectId: SUBJECT_ID,
        eventId: 'C0713703578B41479EDE81522B71760B',
        formId: 'CF920700824844EF87BE4FCA475B12DB',
        itemId: '65CFAED33081485FBA6A0B37C2BEB683',
        value: 'Dr Private Person',
        operationType: 'MODIFIED',
        transactionStart: '2026-08-03T00:04:00.000Z',
      },
    ]);
    const clientFactory = { createFor: jest.fn().mockReturnValue(c1Client) };
    const mappingProvider = provider();
    const source = new ApiClinicalOneSyncSource(
      clientFactory as any,
      mappingProvider as any,
    );

    await source.discoverSubjectIds(payload);
    const snapshot = await source.loadSubjectSnapshot(payload, SUBJECT_ID);

    expect(clientFactory.createFor).toHaveBeenCalledTimes(1);
    expect(c1Client.getSubjectItems).toHaveBeenCalledWith(
      SUBJECT_ID,
      clinicalOneMappingItemIds(publishedMapping),
    );
    expect(c1Client.getFormAssociations.mock.calls.map((call) => call[1])).toEqual(
      clinicalOneMappingAssociationVisitIds(publishedMapping),
    );
    expect(
      snapshot.observations.find(
        (entry) => entry.fieldKey === 'current_oncologist_recorded',
      ),
    ).toMatchObject({
      isPresent: true,
      valueBoolean: true,
      privacyTransform: 'PRESENT_BOOLEAN',
    });
    expect(JSON.stringify(snapshot)).not.toContain('Dr Private Person');
  });

  it('rejects mapping context mismatches before creating a client', async () => {
    process.env.C1_API_SYNC_ENABLED = 'true';
    const clientFactory = { createFor: jest.fn() };
    const source = new ApiClinicalOneSyncSource(
      clientFactory as any,
      provider() as any,
    );

    await expect(
      source.discoverSubjectIds({
        ...payload,
        studyId: 'FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF',
      }),
    ).rejects.toMatchObject({ code: 'MAPPING_STUDY_MISMATCH' });
    expect(clientFactory.createFor).not.toHaveBeenCalled();
  });

  it('rejects a mismatched subject response with a sanitized error', async () => {
    process.env.C1_API_SYNC_ENABLED = 'true';
    const c1Client = client();
    c1Client.getSubject.mockResolvedValue({
      id: OTHER_SUBJECT_ID,
      studyVersion: '1.0.0.37',
    });
    const source = new ApiClinicalOneSyncSource(
      { createFor: jest.fn().mockReturnValue(c1Client) } as any,
      provider() as any,
    );

    let error: unknown;
    try {
      await source.loadSubjectSnapshot(payload, SUBJECT_ID);
    } catch (caught) {
      error = caught;
    }

    expect(error).toBeInstanceOf(ClinicalOneSyncError);
    expect(error).toMatchObject({ code: 'SUBJECT_ID_MISMATCH' });
    expect(String(error)).not.toContain(OTHER_SUBJECT_ID);
    expect(c1Client.getSubjectItems).not.toHaveBeenCalled();
  });
});
