import { ClinicalOneClient, formatClinicalOneUtcDate } from './clinical-one.client';
import { ClinicalOneContractError, ClinicalOneRequestError } from './clinical-one.errors';
import { ClinicalOneConfig } from './clinical-one.types';

const STUDY_ID = 'ABCDEF1234567890ABCDEF1234567890';
const SUBJECT_ID = '11111111111111111111111111111111';
const EVENT_ID = '22222222222222222222222222222222';
const ITEM_1 = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
const ITEM_2 = 'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const ITEM_3 = 'CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC';

function config(overrides: Partial<ClinicalOneConfig> = {}): ClinicalOneConfig {
  return {
    apiBaseUrl: new URL('https://zero2.clinicalone.oraclecloud.com'),
    tokenUrl: new URL(
      'https://tenant.iams.hs.ocs.oraclecloud.com/ms_oauth/oauth2/endpoints/zero2/tokens',
    ),
    studyId: STUDY_ID,
    mode: 'test',
    scope: 'zero2.ec-dc-svc.all zero2.ec-dataintegration-svc.all',
    clientId: 'client-id',
    clientSecret: 'client-secret',
    allowedApiHosts: new Set(['zero2.clinicalone.oraclecloud.com']),
    allowedTokenHosts: new Set(['tenant.iams.hs.ocs.oraclecloud.com']),
    requestTimeoutMs: 5_000,
    maxRetries: 0,
    retryBaseDelayMs: 100,
    tokenRefreshSkewSeconds: 60,
    itemIdsPerRequest: 50,
    newSubjectEvent: 'Enrolled',
    ...overrides,
  };
}

function jsonResponse(body: unknown, status = 200, headers: HeadersInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

function tokenResponse(token = 'test-access-token'): Response {
  return jsonResponse({ access_token: token, token_type: 'Bearer', expires_in: 600 });
}

function eventsResponse() {
  return {
    tenant: 'ZERO2',
    studyId: STUDY_ID,
    mode: 'test',
    events: [{ eventId: 'DataElement_Change', subjects: [SUBJECT_ID] }],
  };
}

function successfulEnvelope(result: unknown) {
  return {
    status: 'success',
    result,
    errorData: null,
  };
}

describe('ClinicalOneClient', () => {
  it('unwraps the successful RestResponse shape observed in the ZERO2 test tenant', async () => {
    const wrappedEvents = {
      ...eventsResponse(),
      studyId: STUDY_ID.toLowerCase(),
      mode: 'TEST',
      events: [],
    };
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(tokenResponse())
      .mockResolvedValueOnce(
        jsonResponse({
          ...successfulEnvelope(wrappedEvents),
          status: 'SUCCESS',
        }),
      );
    const client = new ClinicalOneClient(config(), { fetch: fetchMock });

    await expect(
      client.getSubjectEvents({ events: ['DataElement_Change'] }),
    ).resolves.toEqual(wrappedEvents);
  });

  it('uses client credentials and encodes repeated event filters with UTC dates', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(tokenResponse())
      .mockResolvedValueOnce(jsonResponse(eventsResponse()));
    const client = new ClinicalOneClient(config(), { fetch: fetchMock });

    const result = await client.getSubjectEvents({
      events: ['DataElement_Change', 'Visit_Complete'],
      startDate: new Date('2026-05-22T01:02:03.004Z'),
      endDate: new Date('2026-05-22T11:12:13.014Z'),
    });

    expect(result.events[0].subjects).toEqual([SUBJECT_ID]);
    const [tokenUrl, tokenInit] = fetchMock.mock.calls[0];
    expect(String(tokenUrl)).toContain('/ms_oauth/oauth2/endpoints/zero2/tokens');
    expect(tokenInit.method).toBe('POST');
    expect(tokenInit.redirect).toBe('error');
    expect(tokenInit.headers.Authorization).toBe(
      `Basic ${Buffer.from('client-id:client-secret').toString('base64')}`,
    );
    expect(new URLSearchParams(tokenInit.body)).toEqual(
      new URLSearchParams({
        grant_type: 'client_credentials',
        scope: 'zero2.ec-dc-svc.all zero2.ec-dataintegration-svc.all',
      }),
    );

    const [eventsUrl, eventsInit] = fetchMock.mock.calls[1];
    const parsedUrl = new URL(String(eventsUrl));
    expect(parsedUrl.pathname).toBe(
      `/ec-dataintegration-svc/rest/v1.0/studies/${STUDY_ID}/test/subjects/events`,
    );
    expect(parsedUrl.searchParams.getAll('events')).toEqual([
      'DataElement_Change',
      'Visit_Complete',
    ]);
    expect(parsedUrl.searchParams.get('startDate')).toBe('22-May-2026 01:02:03.004');
    expect(parsedUrl.searchParams.get('endDate')).toBe('22-May-2026 11:12:13.014');
    expect(eventsInit.headers.Authorization).toBe('Bearer test-access-token');
  });

  it('resolves one exact V8 subject number without retaining sensitive fields', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(tokenResponse())
      .mockResolvedValueOnce(
        jsonResponse(
          successfulEnvelope({
            id: SUBJECT_ID.toLowerCase(),
            subjectNumber: 'Z08-0001',
            studyId: STUDY_ID.toLowerCase(),
            studyVersion: '1.0.0.37',
            state: 'Enrolled',
            dob: 'PRIVATE-DOB',
            comment: 'PRIVATE-COMMENT',
          }),
        ),
      );
    const client = new ClinicalOneClient(config(), { fetch: fetchMock });

    await expect(
      client.findSubjectIdByExactNumber('Z08-0001'),
    ).resolves.toBe(SUBJECT_ID);
    const url = new URL(String(fetchMock.mock.calls[1][0]));
    expect(url.pathname).toBe(
      `/ec-dc-svc/rest/v8.0/studies/${STUDY_ID}/test/subjects/sitestudyversion`,
    );
    expect(url.searchParams.getAll('exactSearchKeyword')).toEqual(['Z08-0001']);
    expect([...url.searchParams.keys()]).toEqual(['exactSearchKeyword']);
  });

  it('lists every current study subject through the documented V6 endpoint', async () => {
    const secondSubjectId = '22222222222222222222222222222222';
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(tokenResponse())
      .mockResolvedValueOnce(
        jsonResponse(
          successfulEnvelope([
            {
              id: SUBJECT_ID.toLowerCase(),
              subjectNumber: 'Z08-0001',
              studyId: STUDY_ID.toLowerCase(),
              studyVersion: '1.0.0.37',
              state: 'Enrolled',
              dob: 'PRIVATE-DOB',
            },
            {
              id: secondSubjectId,
              subjectNumber: 'Z08-0002',
              studyId: STUDY_ID,
              studyVersion: '1.0.0.37',
              state: 'Enrolled',
              comment: 'PRIVATE-COMMENT',
            },
          ]),
        ),
      );
    const client = new ClinicalOneClient(config(), { fetch: fetchMock });

    await expect(client.getAllSubjectIds()).resolves.toEqual([
      SUBJECT_ID,
      secondSubjectId,
    ]);
    const url = new URL(String(fetchMock.mock.calls[1][0]));
    expect(url.pathname).toBe(
      `/ec-dc-svc/rest/v6.0/studies/${STUDY_ID}/test/subjects`,
    );
    expect([...url.searchParams.keys()]).toEqual([]);
  });

  it('rejects a cross-study subject returned by the current-subject list', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(tokenResponse())
      .mockResolvedValueOnce(
        jsonResponse([
          {
            id: SUBJECT_ID,
            subjectNumber: 'Z08-0001',
            studyId: '22222222222222222222222222222222',
            studyVersion: '1.0.0.37',
            state: 'Enrolled',
          },
        ]),
      );
    const client = new ClinicalOneClient(config(), { fetch: fetchMock });

    await expect(client.getAllSubjectIds()).rejects.toMatchObject({
      contractCode: 'STUDY_ID_MISMATCH',
    });
  });

  it('returns no V8 subject ID when no exact subject number matches', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(tokenResponse())
      .mockResolvedValueOnce(jsonResponse([]));
    const client = new ClinicalOneClient(config(), { fetch: fetchMock });

    await expect(
      client.findSubjectIdByExactNumber('Z08-0001'),
    ).resolves.toBeNull();
  });

  it('rejects ambiguous exact V8 subject-number results', async () => {
    const candidate = {
      id: SUBJECT_ID,
      subjectNumber: 'Z08-0001',
      studyId: STUDY_ID,
      studyVersion: '1.0.0.37',
      state: 'Enrolled',
    };
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(tokenResponse())
      .mockResolvedValueOnce(jsonResponse([candidate, candidate]));
    const client = new ClinicalOneClient(config(), { fetch: fetchMock });

    await expect(
      client.findSubjectIdByExactNumber('Z08-0001'),
    ).rejects.toMatchObject({ contractCode: 'SUBJECT_NUMBER_AMBIGUOUS' });
  });

  it('uses the configurable ZERO2 new-subject event without fallback', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(tokenResponse())
      .mockResolvedValueOnce(jsonResponse(eventsResponse()));
    const client = new ClinicalOneClient(config({ newSubjectEvent: 'New' }), {
      fetch: fetchMock,
    });

    await client.getNewSubjectEvents();

    const url = new URL(String(fetchMock.mock.calls[1][0]));
    expect(url.searchParams.getAll('events')).toEqual(['New']);
  });

  it('uses the complete incremental event set with the configured new-subject event', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(tokenResponse())
      .mockResolvedValueOnce(jsonResponse(eventsResponse()))
      .mockResolvedValueOnce(jsonResponse(eventsResponse()))
      .mockResolvedValueOnce(jsonResponse(eventsResponse()));
    const client = new ClinicalOneClient(config({ newSubjectEvent: 'New' }), {
      fetch: fetchMock,
    });

    await client.getIncrementalSubjectEvents({
      startDate: new Date('2026-05-22T00:00:00.000Z'),
      endDate: new Date('2026-05-23T00:00:00.000Z'),
    });

    const urls = fetchMock.mock.calls
      .slice(1)
      .map(([input]) => new URL(String(input)));
    expect(urls.map((url) => url.searchParams.getAll('events'))).toEqual([
      ['New'],
      ['DataElement_Change'],
      ['Visit_Complete'],
    ]);
    for (const url of urls) {
      expect(url.searchParams.get('startDate')).toBe(
        '22-May-2026 00:00:00.000',
      );
      expect(url.searchParams.get('endDate')).toBe(
        '23-May-2026 00:00:00.000',
      );
    }
  });

  it('requires a bounded date range for full discovery', async () => {
    const client = new ClinicalOneClient(config(), { fetch: jest.fn() });

    await expect(client.getFullSubjectEvents({})).rejects.toThrow(
      'requires a bounded event date range',
    );
  });

  it('uses three dated ZERO2 event requests for one full-discovery chunk', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(tokenResponse())
      .mockResolvedValueOnce(jsonResponse(eventsResponse()))
      .mockResolvedValueOnce(jsonResponse(eventsResponse()))
      .mockResolvedValueOnce(jsonResponse(eventsResponse()));
    const client = new ClinicalOneClient(config(), { fetch: fetchMock });

    await client.getFullSubjectEvents({
      startDate: new Date('2026-05-01T00:00:00.000Z'),
      endDate: new Date('2026-06-01T00:00:00.000Z'),
    });

    const urls = fetchMock.mock.calls
      .slice(1)
      .map(([input]) => new URL(String(input)));
    expect(urls.map((url) => url.searchParams.getAll('events'))).toEqual([
      ['Enrolled'],
      ['DataElement_Change'],
      ['Visit_Complete'],
    ]);
    for (const url of urls) {
      expect(url.searchParams.get('startDate')).toBe(
        '01-May-2026 00:00:00.000',
      );
      expect(url.searchParams.get('endDate')).toBe(
        '01-Jun-2026 00:00:00.000',
      );
    }
  });

  it('falls back to a documented new-subject request filter after tenant validation rejects Enrolled', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(tokenResponse())
      .mockResolvedValueOnce(
        jsonResponse({ errorCode: 'VALIDATION_ERROR' }, 400),
      )
      .mockResolvedValueOnce(jsonResponse(eventsResponse()))
      .mockResolvedValueOnce(jsonResponse(eventsResponse()))
      .mockResolvedValueOnce(jsonResponse(eventsResponse()));
    const client = new ClinicalOneClient(config(), { fetch: fetchMock });

    await client.getFullSubjectEvents({
      startDate: new Date('2026-05-01T00:00:00.000Z'),
      endDate: new Date('2026-06-01T00:00:00.000Z'),
    });

    const urls = fetchMock.mock.calls
      .slice(1)
      .map(([input]) => new URL(String(input)));
    expect(urls.map((url) => url.searchParams.getAll('events'))).toEqual([
      ['Enrolled'],
      ['New'],
      ['DataElement_Change'],
      ['Visit_Complete'],
    ]);
  });

  it('shares one token request across concurrent API calls and caches the token', async () => {
    const fetchMock = jest.fn(async (input: string | URL) => {
      if (String(input).includes('/tokens')) {
        return tokenResponse();
      }
      return jsonResponse(eventsResponse());
    });
    const client = new ClinicalOneClient(config(), { fetch: fetchMock });

    await Promise.all([
      client.getSubjectEvents({ events: ['DataElement_Change'] }),
      client.getSubjectEvents({ events: ['Visit_Complete'] }),
    ]);
    await client.getSubjectEvents({ events: ['DataElement_Change'] });

    expect(fetchMock.mock.calls.filter(([input]) => String(input).includes('/tokens'))).toHaveLength(
      1,
    );
  });

  it('refreshes the token once after a 401 response', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(tokenResponse('expired-token'))
      .mockResolvedValueOnce(jsonResponse({ errorCode: 'UNAUTHORIZED' }, 401))
      .mockResolvedValueOnce(tokenResponse('fresh-token'))
      .mockResolvedValueOnce(jsonResponse(eventsResponse()));
    const client = new ClinicalOneClient(config(), { fetch: fetchMock });

    await client.getSubjectEvents({ events: ['DataElement_Change'] });

    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(fetchMock.mock.calls[1][1].headers.Authorization).toBe('Bearer expired-token');
    expect(fetchMock.mock.calls[3][1].headers.Authorization).toBe('Bearer fresh-token');
  });

  it('shares one refreshed token when concurrent calls receive 401', async () => {
    let tokenRequests = 0;
    const fetchMock = jest.fn(async (input: string | URL, init?: RequestInit) => {
      if (String(input).includes('/tokens')) {
        tokenRequests += 1;
        return tokenResponse(tokenRequests === 1 ? 'expired-token' : 'fresh-token');
      }
      const authorization = (init?.headers as Record<string, string>).Authorization;
      return authorization === 'Bearer expired-token'
        ? jsonResponse({ errorCode: 'UNAUTHORIZED' }, 401)
        : jsonResponse(eventsResponse());
    });
    const client = new ClinicalOneClient(config(), { fetch: fetchMock });

    await Promise.all([
      client.getSubjectEvents({ events: ['DataElement_Change'] }),
      client.getSubjectEvents({ events: ['Visit_Complete'] }),
    ]);

    expect(tokenRequests).toBe(2);
  });

  it('honours Retry-After for 429 and then succeeds', async () => {
    const sleep = jest.fn().mockResolvedValue(undefined);
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(tokenResponse())
      .mockResolvedValueOnce(jsonResponse({ errorCode: 'RATE_LIMIT' }, 429, { 'Retry-After': '1' }))
      .mockResolvedValueOnce(jsonResponse(eventsResponse()));
    const client = new ClinicalOneClient(config({ maxRetries: 1 }), {
      fetch: fetchMock,
      sleep,
      random: () => 0,
    });

    await client.getSubjectEvents({ events: ['DataElement_Change'] });

    expect(sleep).toHaveBeenCalledWith(1_000);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('does not retry a 400 and exposes only a safe Oracle error code', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(tokenResponse('private-token'))
      .mockResolvedValueOnce(
        jsonResponse(
          {
            errorData: {
              errorCode: 'BAD_REQUEST',
              errorMessage: `patient-name ${SUBJECT_ID} client-secret private-token`,
            },
          },
          400,
        ),
      );
    const client = new ClinicalOneClient(config(), { fetch: fetchMock });

    let error: unknown;
    try {
      await client.getSubjectEvents({ events: ['DataElement_Change'] });
    } catch (caught) {
      error = caught;
    }

    expect(error).toBeInstanceOf(ClinicalOneRequestError);
    expect(String(error)).toContain('BAD_REQUEST');
    expect(String(error)).not.toContain('patient-name');
    expect(String(error)).not.toContain(SUBJECT_ID);
    expect(String(error)).not.toContain('client-secret');
    expect(String(error)).not.toContain('private-token');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('treats a failed HTTP 200 RestResponse as a request failure without leaking details', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(tokenResponse('private-token'))
      .mockResolvedValueOnce(
        jsonResponse({
          status: 'FAILED',
          result: null,
          errorData: {
            errorCode: 'EVENT_QUERY_FAILED',
            errorMessage: `private subject ${SUBJECT_ID} private-token`,
          },
        }),
      );
    const client = new ClinicalOneClient(config(), { fetch: fetchMock });

    let error: unknown;
    try {
      await client.getSubjectEvents({ events: ['DataElement_Change'] });
    } catch (caught) {
      error = caught;
    }

    expect(error).toBeInstanceOf(ClinicalOneRequestError);
    expect(error).toMatchObject({
      endpoint: 'subject events',
      status: 200,
      oracleCode: 'EVENT_QUERY_FAILED',
      retryable: false,
    });
    expect(String(error)).not.toContain(SUBJECT_ID);
    expect(String(error)).not.toContain('private-token');
  });

  it('rejects an inconsistent successful RestResponse envelope', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(tokenResponse())
      .mockResolvedValueOnce(
        jsonResponse({
          status: 'success',
          result: eventsResponse(),
          errorData: { errorCode: 'INCONSISTENT' },
        }),
      );
    const client = new ClinicalOneClient(config(), { fetch: fetchMock });

    await expect(
      client.getSubjectEvents({ events: ['DataElement_Change'] }),
    ).rejects.toMatchObject({
      contractCode: 'ENVELOPE_ERROR_DATA_INCONSISTENT',
    });
  });

  it('reports a safe code for an unknown RestResponse status', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(tokenResponse())
      .mockResolvedValueOnce(
        jsonResponse({
          status: 'completed',
          result: eventsResponse(),
          errorData: null,
        }),
      );
    const client = new ClinicalOneClient(config(), { fetch: fetchMock });

    await expect(
      client.getSubjectEvents({ events: ['DataElement_Change'] }),
    ).rejects.toMatchObject({ contractCode: 'ENVELOPE_STATUS_INVALID' });
  });

  it('returns a whitelist of subject identity fields and omits PHI fields', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(tokenResponse())
      .mockResolvedValueOnce(
        jsonResponse(
          successfulEnvelope({
            id: SUBJECT_ID,
            subjectNumber: 'Z08-0001',
            screeningNumber: 'SCR-1',
            siteId: '33333333333333333333333333333333',
            studyVersion: '1.0.0.37',
            state: 'Enrolled',
            stateDate: '2026-05-22T00:00:00Z',
            operationType: 'CREATED',
            dob: '2010-01-01',
            gender: 'private',
            comment: 'private comment',
          }),
        ),
      );
    const client = new ClinicalOneClient(config(), { fetch: fetchMock });

    const subject = await client.getSubject(SUBJECT_ID);

    expect(subject.subjectNumber).toBe('Z08-0001');
    expect(subject).not.toHaveProperty('dob');
    expect(subject).not.toHaveProperty('gender');
    expect(subject).not.toHaveProperty('comment');
  });

  it('rejects malformed subject responses without including response values', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(tokenResponse())
      .mockResolvedValueOnce(jsonResponse({ subjectNumber: 'private-subject-number' }));
    const client = new ClinicalOneClient(config(), { fetch: fetchMock });

    let error: unknown;
    try {
      await client.getSubject(SUBJECT_ID);
    } catch (caught) {
      error = caught;
    }

    expect(error).toBeInstanceOf(ClinicalOneContractError);
    expect(String(error)).not.toContain('private-subject-number');
  });

  it('chunks item IDs and accepts multiple observations for requested items', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(tokenResponse())
      .mockResolvedValueOnce(
        jsonResponse(
          successfulEnvelope([
            {
              id: '44444444444444444444444444444444',
              studyVersion: '1.0.0.37',
              subjectId: SUBJECT_ID,
              itemId: ITEM_1,
              value: 'Yes',
              operationType: 'MODIFIED',
            },
            {
              id: '55555555555555555555555555555555',
              studyVersion: '1.0.0.37',
              subjectId: SUBJECT_ID,
              itemId: ITEM_2,
              value: 'No',
            },
          ]),
        ),
      )
      .mockResolvedValueOnce(
        jsonResponse(
          successfulEnvelope([
            {
              studyVersion: '1.0.0.37',
              subjectId: SUBJECT_ID,
              itemId: ITEM_3,
              value: null,
            },
          ]),
        ),
      );
    const client = new ClinicalOneClient(config({ itemIdsPerRequest: 2 }), {
      fetch: fetchMock,
    });

    const rows = await client.getSubjectItems(SUBJECT_ID, [ITEM_1, ITEM_2, ITEM_3]);

    expect(rows).toHaveLength(3);
    expect(
      new URL(String(fetchMock.mock.calls[1][0])).searchParams.get('itemIds'),
    ).toBe(`${ITEM_1},${ITEM_2}`);
    expect(
      new URL(String(fetchMock.mock.calls[2][0])).searchParams.get('itemIds'),
    ).toBe(ITEM_3);
  });

  it('parses V3 item representations, verification status, and form associations', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(tokenResponse())
      .mockResolvedValueOnce(
        jsonResponse(
          successfulEnvelope({
            dataElements: [
              {
                studyVersion: '1.0.0.37',
                subjectId: SUBJECT_ID,
                eventId: EVENT_ID,
                itemId: ITEM_1,
                itemR: '1',
                itemF: 'Yes',
                itemD: 'YES',
                verifiedStatus: 'VERIFIED',
                repeatFormNumber: 2,
              },
            ],
            formsAssociations: [
              {
                subjectId: SUBJECT_ID,
                srcEventId: EVENT_ID,
                srcItemId: ITEM_1,
                associatedFormId: '66666666666666666666666666666666',
                associatedRepeatFormNumber: 2,
              },
            ],
          }),
        ),
      );
    const client = new ClinicalOneClient(config(), { fetch: fetchMock });

    const result = await client.getFormAssociations(SUBJECT_ID, EVENT_ID, 1);

    expect(result.dataElements[0]).toMatchObject({
      itemR: '1',
      itemF: 'Yes',
      itemD: 'YES',
      verifiedStatus: 'VERIFIED',
      repeatFormNumber: 2,
    });
    expect(result.formsAssociations[0].associatedRepeatFormNumber).toBe(2);
    const url = new URL(String(fetchMock.mock.calls[1][0]));
    expect(url.searchParams.get('eventInstanceNum')).toBe('1');
  });

  it('accepts the key spelling shown in Oracle token documentation', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({ access_token: 'documented-token', 'token type': 'Bearer', 'expires in': 600 }),
      )
      .mockResolvedValueOnce(jsonResponse(eventsResponse()));
    const client = new ClinicalOneClient(config(), { fetch: fetchMock });

    await client.getSubjectEvents({ events: ['DataElement_Change'] });

    expect(fetchMock.mock.calls[1][1].headers.Authorization).toBe('Bearer documented-token');
  });

  it('destroys cached OAuth state and credential values when disposed', () => {
    const clientConfig = config();
    const client = new ClinicalOneClient(clientConfig);
    (client as any).cachedToken = {
      accessToken: 'cached-token',
      tokenType: 'Bearer',
      expiresAt: Date.now() + 60_000,
    };

    client.dispose();

    expect((client as any).cachedToken).toBeUndefined();
    expect((client as any).tokenRequest).toBeUndefined();
    expect(clientConfig.clientId).toBe('');
    expect(clientConfig.clientSecret).toBe('');
  });
});

describe('formatClinicalOneUtcDate', () => {
  it('formats the exact UTC date format accepted by the Events API', () => {
    expect(formatClinicalOneUtcDate(new Date('2026-01-02T03:04:05.006Z'))).toBe(
      '02-Jan-2026 03:04:05.006',
    );
  });
});
