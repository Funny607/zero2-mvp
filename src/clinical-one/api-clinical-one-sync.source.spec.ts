import {
  ClinicalOneSyncExecution,
  ClinicalOneSyncSource,
} from '@prisma/client';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import draftMappingJson from '../../config/clinical-one/zero2-test-stage1-1.0.0.37-v3.json';
import { ApiClinicalOneSyncSource } from './api-clinical-one-sync.source';
import { ClinicalOneSyncError } from './clinical-one.errors';
import { loadEffectiveClinicalOneCredentials } from './clinical-one.config';
import {
  clinicalOneMappingAssociationVisitIds,
  clinicalOneMappingItemIds,
  loadClinicalOneMappingFile,
  parseClinicalOneMappingDocument,
} from './clinical-one-mapping';
import { ClinicalOneMappingDocument } from './clinical-one-mapping.types';
import { ClinicalOneSyncJobPayload } from './clinical-one-sync.types';

const SUBJECT_ID = '11111111111111111111111111111111';
const OTHER_SUBJECT_ID = '22222222222222222222222222222222';
const MAPPING_VERSION = 'zero2-test-stage1-1.0.0.37-v6';

const draftMapping = parseClinicalOneMappingDocument(draftMappingJson);
let publishedMapping: ClinicalOneMappingDocument;
let payload: ClinicalOneSyncJobPayload;

beforeAll(async () => {
  publishedMapping = await loadClinicalOneMappingFile(
    `${process.cwd()}/config/clinical-one/${MAPPING_VERSION}.json`,
  );
  payload = {
    studyId: publishedMapping.studyId,
    mode: publishedMapping.mode,
    source: ClinicalOneSyncSource.API,
    execution: ClinicalOneSyncExecution.INCREMENTAL,
    trigger: 'MANUAL',
    mappingVersion: MAPPING_VERSION,
    windowStart: '2026-08-03T00:00:00.000Z',
    windowEnd: '2026-08-03T00:10:00.000Z',
  };
});

function provider(mapping = publishedMapping) {
  return {
    get: jest.fn().mockResolvedValue({
      mapping,
      fingerprint: 'f'.repeat(64),
    }),
  };
}

function uatAcceptance() {
  return { assertAuthorized: jest.fn().mockResolvedValue(undefined) };
}

function client() {
  return {
    getAllSubjectIds: jest.fn().mockResolvedValue([]),
    getFullSubjectEvents: jest.fn().mockResolvedValue({ events: [] }),
    getIncrementalSubjectEvents: jest.fn().mockResolvedValue({ events: [] }),
    findSubjectIdByExactNumber: jest.fn().mockResolvedValue(SUBJECT_ID),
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
  const originalFullWindowMinutes = process.env.C1_SYNC_FULL_WINDOW_MINUTES;
  const originalEnvironment = { ...process.env };

  afterEach(() => {
    process.env = { ...originalEnvironment };
    if (originalEnabled === undefined) delete process.env.C1_API_SYNC_ENABLED;
    else process.env.C1_API_SYNC_ENABLED = originalEnabled;
    if (originalFullWindowMinutes === undefined) {
      delete process.env.C1_SYNC_FULL_WINDOW_MINUTES;
    } else {
      process.env.C1_SYNC_FULL_WINDOW_MINUTES = originalFullWindowMinutes;
    }
  });

  it('stops before mapping or credential loading when the API gate is disabled', async () => {
    delete process.env.C1_API_SYNC_ENABLED;
    const clientFactory = { createFor: jest.fn() };
    const mappingProvider = { get: jest.fn() };
    const source = new ApiClinicalOneSyncSource(
      clientFactory as any,
      mappingProvider as any,
      uatAcceptance() as any,
    );

    await expect(source.discoverSubjectIds(payload)).rejects.toMatchObject({
      code: 'API_SOURCE_NOT_ENABLED',
    });
    expect(mappingProvider.get).not.toHaveBeenCalled();
    expect(clientFactory.createFor).not.toHaveBeenCalled();
  });

  it('reloads credentials A to B between jobs and rejects deletion without reusing A', async () => {
    const sandbox = await mkdtemp(join(tmpdir(), 'zero2-c1-rotation-'));
    const credentialFile = join(sandbox, 'credentials', 'clinical_one.json');
    await mkdir(join(sandbox, 'credentials'), { recursive: true });
    process.env.C1_CREDENTIAL_FILE = credentialFile;
    delete process.env.CLINICAL_ONE_CLIENT_ID;
    delete process.env.CLINICAL_ONE_CLIENT_SECRET;
    delete process.env.C1_ADMIN_CREDENTIALS_ENABLED;
    process.env.C1_API_SYNC_ENABLED = 'true';
    const loadedClientIds: string[] = [];
    const disposed: string[] = [];
    const clientFactory = {
      createFor: jest.fn(() => {
        const credentials = loadEffectiveClinicalOneCredentials(process.env);
        loadedClientIds.push(credentials.clientId);
        return {
          dispose: () => disposed.push(credentials.clientId),
          getIncrementalSubjectEvents: jest.fn().mockResolvedValue({ events: [] }),
        };
      }),
    };
    const source = new ApiClinicalOneSyncSource(
      clientFactory as any,
      provider() as any,
      uatAcceptance() as any,
    );

    try {
      await writeFile(credentialFile, JSON.stringify({ clientId: 'client-A', clientSecret: 'secret-A' }), 'utf8');
      source.beginJob(payload);
      await source.discoverSubjectIds(payload);
      await writeFile(credentialFile, JSON.stringify({ clientId: 'client-B', clientSecret: 'secret-B' }), 'utf8');
      source.beginJob(payload);
      await source.discoverSubjectIds(payload);
      await rm(credentialFile);

      source.beginJob(payload);
      await expect(source.discoverSubjectIds(payload)).rejects.toThrow();
      expect(loadedClientIds).toEqual(['client-A', 'client-B']);
      expect(disposed).toEqual(['client-A', 'client-B']);
      expect(clientFactory.createFor).toHaveBeenCalledTimes(3);
    } finally {
      source.endJob();
      await rm(sandbox, { recursive: true, force: true });
    }
  });

  it('stops before credential loading when the mapping remains draft', async () => {
    process.env.C1_API_SYNC_ENABLED = 'true';
    const clientFactory = { createFor: jest.fn() };
    const mappingProvider = provider(draftMapping);
    const source = new ApiClinicalOneSyncSource(
      clientFactory as any,
      mappingProvider as any,
      uatAcceptance() as any,
    );

    await expect(source.discoverSubjectIds(payload)).rejects.toMatchObject({
      code: 'MAPPING_NOT_PUBLISHED',
    });
    expect(clientFactory.createFor).not.toHaveBeenCalled();
  });

  it('stops before credential loading when independent UAT acceptance is absent', async () => {
    process.env.C1_API_SYNC_ENABLED = 'true';
    const clientFactory = { createFor: jest.fn() };
    const acceptance = {
      assertAuthorized: jest
        .fn()
        .mockRejectedValue(
          new ClinicalOneSyncError('UAT_ACCEPTANCE_NOT_CONFIGURED'),
        ),
    };
    const source = new ApiClinicalOneSyncSource(
      clientFactory as any,
      provider() as any,
      acceptance as any,
    );

    await expect(source.discoverSubjectIds(payload)).rejects.toMatchObject({
      code: 'UAT_ACCEPTANCE_NOT_CONFIGURED',
    });
    expect(acceptance.assertAuthorized).toHaveBeenCalledWith(payload);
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
      uatAcceptance() as any,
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

  it('selects exactly one approved TEST subject for controlled REPROCESS without event discovery', async () => {
    const original = process.env;
    process.env = {
      ...original,
      NODE_ENV: 'test',
      C1_API_SYNC_ENABLED: 'true',
      C1_SYNC_SOURCE: 'API',
      C1_SYNC_STUDY_ID: publishedMapping.studyId,
      C1_SYNC_MODE: 'test',
      CLINICAL_ONE_MODE: 'test',
      C1_SYNC_MAPPING_VERSION: MAPPING_VERSION,
      C1_SYNC_SCHEDULE_ENABLED: 'false',
      C1_SYNC_MAX_WINDOW_MINUTES: '60',
      C1_SYNC_UAT_ACCEPTANCE_ID: '',
      C1_SYNC_UAT_ACCEPTANCE_FINGERPRINT: '',
      C1_UAT_ACTIVE: 'false',
      C1_APPROVED_SUBJECT_UAT_ACTIVE: 'true',
      C1_UAT_APPROVED_SUBJECT_NUMBER: 'Z08-0001',
      JOB_MAX_ATTEMPTS: '1',
      MAX_C1_RETRIES: '1',
    };
    try {
      const c1Client = client();
      const source = new ApiClinicalOneSyncSource(
        { createFor: jest.fn().mockReturnValue(c1Client) } as any,
        provider() as any,
        uatAcceptance() as any,
      );
      await expect(
        source.discoverSubjectIds({
          ...payload,
          execution: ClinicalOneSyncExecution.REPROCESS,
        }),
      ).resolves.toEqual([SUBJECT_ID]);
      expect(c1Client.findSubjectIdByExactNumber).toHaveBeenCalledWith(
        'Z08-0001',
      );
      expect(c1Client.getIncrementalSubjectEvents).not.toHaveBeenCalled();
      expect(c1Client.getFullSubjectEvents).not.toHaveBeenCalled();
    } finally {
      process.env = original;
    }
  });

  it('does not allow a legacy one-subject environment flag to narrow FULL discovery', async () => {
    process.env = {
      ...originalEnvironment,
      NODE_ENV: 'test',
      C1_API_SYNC_ENABLED: 'true',
      C1_SYNC_SOURCE: 'API',
      C1_SYNC_STUDY_ID: publishedMapping.studyId,
      C1_SYNC_MODE: 'test',
      CLINICAL_ONE_MODE: 'test',
      C1_SYNC_MAPPING_VERSION: MAPPING_VERSION,
      C1_SYNC_SCHEDULE_ENABLED: 'false',
      C1_SYNC_UAT_ACCEPTANCE_ID: 'zero2-live-demo-20260810',
      C1_SYNC_UAT_ACCEPTANCE_FINGERPRINT: 'a'.repeat(64),
      C1_UAT_ACTIVE: 'false',
      C1_APPROVED_SUBJECT_UAT_ACTIVE: 'false',
      C1_UAT_APPROVED_SUBJECT_NUMBER: '',
      C1_LIVE_DEMO_SUBJECT_SCOPE_ACTIVE: 'true',
      C1_LIVE_DEMO_SUBJECT_NUMBER: 'TEST-SUBJECT-138',
      C1_LIVE_DEMO_SUBJECT_SCOPE_ACKNOWLEDGE:
        'LIMIT_ZERO2_LIVE_DEMO_TO_APPROVED_SUBJECT',
    };
    const c1Client = client();
    c1Client.getAllSubjectIds.mockResolvedValue([
      SUBJECT_ID,
      OTHER_SUBJECT_ID,
    ]);
    const source = new ApiClinicalOneSyncSource(
      { createFor: jest.fn().mockReturnValue(c1Client) } as any,
      provider() as any,
      uatAcceptance() as any,
    );

    await expect(
      source.discoverSubjectIds({
        ...payload,
        execution: ClinicalOneSyncExecution.FULL,
      }),
    ).resolves.toEqual([SUBJECT_ID, OTHER_SUBJECT_ID]);
    expect(c1Client.findSubjectIdByExactNumber).not.toHaveBeenCalled();
  });

  it('does not allow a legacy one-subject environment flag to narrow incremental discovery', async () => {
    process.env = {
      ...originalEnvironment,
      NODE_ENV: 'test',
      C1_API_SYNC_ENABLED: 'true',
      C1_SYNC_SOURCE: 'API',
      C1_SYNC_STUDY_ID: publishedMapping.studyId,
      C1_SYNC_MODE: 'test',
      CLINICAL_ONE_MODE: 'test',
      C1_SYNC_MAPPING_VERSION: MAPPING_VERSION,
      C1_SYNC_SCHEDULE_ENABLED: 'false',
      C1_SYNC_UAT_ACCEPTANCE_ID: 'zero2-live-demo-20260810',
      C1_SYNC_UAT_ACCEPTANCE_FINGERPRINT: 'a'.repeat(64),
      C1_UAT_ACTIVE: 'false',
      C1_APPROVED_SUBJECT_UAT_ACTIVE: 'false',
      C1_UAT_APPROVED_SUBJECT_NUMBER: '',
      C1_LIVE_DEMO_SUBJECT_SCOPE_ACTIVE: 'true',
      C1_LIVE_DEMO_SUBJECT_NUMBER: 'TEST-SUBJECT-138',
      C1_LIVE_DEMO_SUBJECT_SCOPE_ACKNOWLEDGE:
        'LIMIT_ZERO2_LIVE_DEMO_TO_APPROVED_SUBJECT',
    };
    const c1Client = client();
    c1Client.getIncrementalSubjectEvents.mockResolvedValue({
      events: [
        {
          eventId: 'DataElement_Change',
          subjects: [OTHER_SUBJECT_ID, SUBJECT_ID],
        },
      ],
    });
    const source = new ApiClinicalOneSyncSource(
      { createFor: jest.fn().mockReturnValue(c1Client) } as any,
      provider() as any,
      uatAcceptance() as any,
    );

    await expect(source.discoverSubjectIds(payload)).resolves.toEqual([
      OTHER_SUBJECT_ID,
      SUBJECT_ID,
    ]);
    expect(c1Client.findSubjectIdByExactNumber).not.toHaveBeenCalled();
  });

  it('uses the current-study subject list for a full execution and deduplicates IDs', async () => {
    process.env.C1_API_SYNC_ENABLED = 'true';
    const c1Client = client();
    c1Client.getAllSubjectIds.mockResolvedValue([
      SUBJECT_ID,
      OTHER_SUBJECT_ID,
      SUBJECT_ID,
    ]);
    const source = new ApiClinicalOneSyncSource(
      { createFor: jest.fn().mockReturnValue(c1Client) } as any,
      provider() as any,
      uatAcceptance() as any,
    );

    await expect(
      source.discoverSubjectIds({
        ...payload,
        execution: ClinicalOneSyncExecution.FULL,
      }),
    ).resolves.toEqual([SUBJECT_ID, OTHER_SUBJECT_ID]);
    expect(c1Client.getAllSubjectIds).toHaveBeenCalledTimes(1);
    expect(c1Client.getFullSubjectEvents).not.toHaveBeenCalled();
    expect(c1Client.getIncrementalSubjectEvents).not.toHaveBeenCalled();
  });

  it('does not use the historical event window as the subject universe for full sync', async () => {
    process.env.C1_API_SYNC_ENABLED = 'true';
    const c1Client = client();
    c1Client.getAllSubjectIds.mockResolvedValue([]);
    c1Client.getFullSubjectEvents.mockResolvedValue({
      events: [{ eventId: 'DataElement_Change', subjects: [SUBJECT_ID] }],
    });
    const source = new ApiClinicalOneSyncSource(
      { createFor: jest.fn().mockReturnValue(c1Client) } as any,
      provider() as any,
      uatAcceptance() as any,
    );

    await expect(
      source.discoverSubjectIds({
        ...payload,
        execution: ClinicalOneSyncExecution.FULL,
      }),
    ).resolves.toEqual([]);
    expect(c1Client.getAllSubjectIds).toHaveBeenCalledTimes(1);
    expect(c1Client.getFullSubjectEvents).not.toHaveBeenCalled();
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
      uatAcceptance() as any,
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

  it('forwards form associations and applies source sequence instead of associated sequence', async () => {
    process.env.C1_API_SYNC_ENABLED = 'true';
    const c1Client = client();
    const purpose = publishedMapping.sources.find(
      (entry) => entry.sourceKey === 'specimen_purpose',
    )!;
    const link = publishedMapping.sources.find(
      (entry) => entry.sourceKey === 'link_appropriate_event',
    )!;
    c1Client.getSubjectItems.mockResolvedValue([
      {
        studyVersion: '1.0.0.37',
        subjectId: SUBJECT_ID,
        eventId: purpose.visitId,
        formId: purpose.formId,
        itemId: purpose.itemId,
        value: 'Tumour',
        repeatSequenceNumber: 1,
        operationType: 'MODIFIED',
      },
      {
        studyVersion: '1.0.0.37',
        subjectId: SUBJECT_ID,
        eventId: link.visitId,
        formId: link.formId,
        itemId: link.itemId,
        value: 'Synthetic link',
        repeatSequenceNumber: 1,
        operationType: 'MODIFIED',
      },
    ]);
    c1Client.getFormAssociations.mockImplementation(
      async (_subjectId: string, eventId: string) =>
        eventId === link.visitId
          ? {
              dataElements: [
                {
                  studyVersion: '1.0.0.37',
                  subjectId: SUBJECT_ID,
                  eventId: link.visitId,
                  formId: link.formId,
                  itemId: link.itemId,
                  repeatSequenceNumber: 1,
                  verifiedStatus: 'VERIFIED',
                  operationType: 'MODIFIED',
                },
              ],
              formsAssociations: [
                {
                  subjectId: SUBJECT_ID,
                  srcEventId: link.visitId,
                  srcFormId: link.formId,
                  srcItemId: link.itemId,
                  srcStudyVersion: '1.0.0.37',
                  srcRepeatSequenceNumber: 1,
                  associatedRepeatSequenceNumber: 99,
                },
              ],
            }
          : { dataElements: [], formsAssociations: [] },
    );
    const source = new ApiClinicalOneSyncSource(
      { createFor: jest.fn().mockReturnValue(c1Client) } as any,
      provider() as any,
      uatAcceptance() as any,
    );

    const snapshot = await source.loadSubjectSnapshot(payload, SUBJECT_ID);

    expect(
      snapshot.observations.find(
        (entry) => entry.fieldKey === 'tumour_link_verification_status',
      ),
    ).toMatchObject({ valueText: 'VERIFIED', repeatSequenceNumber: 1 });
  });

  it('rejects mapping context mismatches before creating a client', async () => {
    process.env.C1_API_SYNC_ENABLED = 'true';
    const clientFactory = { createFor: jest.fn() };
    const source = new ApiClinicalOneSyncSource(
      clientFactory as any,
      provider() as any,
      uatAcceptance() as any,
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
      uatAcceptance() as any,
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
