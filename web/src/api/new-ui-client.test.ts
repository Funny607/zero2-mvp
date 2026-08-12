import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api, setAccessToken } from './new-ui-client';

describe('integrated ZERO2 API client', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    vi.restoreAllMocks();
  });

  it('posts login credentials to the same-origin v1 backend route', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      accessToken: 'test-token',
      user: { id: 'user-1', email: 'admin@example.test', role: 'ADMIN', permissions: [] },
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);

    await api.login('admin@example.test', 'Password123!');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, request] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/v1/auth/login');
    expect(request.method).toBe('POST');
    expect(JSON.parse(String(request.body))).toEqual({
      email: 'admin@example.test',
      password: 'Password123!',
    });
  });

  it('sends the stored bearer token on protected requests', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ user: {
      id: 'user-1', email: 'admin@example.test', role: 'ADMIN', permissions: [],
    } }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);
    setAccessToken('test-token');

    await api.me();

    const [, request] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(new Headers(request.headers).get('Authorization')).toBe('Bearer test-token');
  });

  it('loads every subject page instead of silently stopping at 100 records', async () => {
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      const page = new URL(url, 'http://zero2.test').searchParams.get('page');
      const body = page === '2'
        ? { data: [{ id: 'subject-101' }], pagination: { page: 2, pageSize: 100, total: 101, totalPages: 2 } }
        : { data: Array.from({ length: 100 }, (_, index) => ({ id: `subject-${index + 1}` })), pagination: { page: 1, pageSize: 100, total: 101, totalPages: 2 } };
      return Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    });
    vi.stubGlobal('fetch', fetchMock);

    const result = await api.allSubjects({ sort: 'centralReviewDueDate:asc' });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.data).toHaveLength(101);
    expect(result.data.at(-1)?.id).toBe('subject-101');
    expect(String(fetchMock.mock.calls[1][0])).toContain('page=2');
  });

  it('loads all 101 subjects for a personal saved view', async () => {
    const filterId = '00000000-0000-4000-8000-000000000010';
    const fetchMock = vi.fn().mockImplementation((_url: string, request: RequestInit) => {
      const page = JSON.parse(String(request.body)).page;
      const body = page === 2
        ? { data: [{ id: 'saved-subject-101' }], pagination: { page: 2, pageSize: 100, total: 101, totalPages: 2 } }
        : { data: Array.from({ length: 100 }, (_, index) => ({ id: `saved-subject-${index + 1}` })), pagination: { page: 1, pageSize: 100, total: 101, totalPages: 2 } };
      return Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    });
    vi.stubGlobal('fetch', fetchMock);

    const result = await api.queryAllSavedFilterSubjects(filterId);

    expect(result.data).toHaveLength(101);
    expect(result.data.at(-1)?.id).toBe('saved-subject-101');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(JSON.parse(String((fetchMock.mock.calls[1][1] as RequestInit).body))).toEqual({
      page: 2,
      pageSize: 100,
    });
  });

  it('loads every managed-user page instead of silently stopping at 100 accounts', async () => {
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      const page = new URL(url, 'http://zero2.test').searchParams.get('page');
      const body = page === '2'
        ? { data: [{ id: 'user-101' }], pagination: { page: 2, pageSize: 100, total: 101, totalPages: 2 } }
        : { data: Array.from({ length: 100 }, (_, index) => ({ id: `user-${index + 1}` })), pagination: { page: 1, pageSize: 100, total: 101, totalPages: 2 } };
      return Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    });
    vi.stubGlobal('fetch', fetchMock);

    const result = await api.allUsers();

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.data).toHaveLength(101);
    expect(result.data.at(-1)?.id).toBe('user-101');
    expect(String(fetchMock.mock.calls[1][0])).toContain('page=2');
  });

  it('posts all 101 displayed subjects for current-result CSV export', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('\uFEFFzeroId\r\nZ08-0001', {
      status: 200,
      headers: { 'Content-Type': 'text/csv' },
    }));
    vi.stubGlobal('fetch', fetchMock);
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: vi.fn().mockReturnValue('blob:zero2-export') });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);

    const subjectIds = Array.from(
      { length: 101 },
      (_, index) =>
        `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
    );
    await api.exportSubjectSelection(subjectIds);

    const [url, request] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/v1/export/subjects/selection');
    expect(request.method).toBe('POST');
    expect(JSON.parse(String(request.body))).toEqual({
      subjectIds,
    });
  });

  it('loads protected subject identity fields from the no-export detail route', async () => {
    const body = {
      subjectId: '00000000-0000-4000-8000-000000000001',
      subjectNumber: 'SYNTHETIC-0001',
      classification: 'SENSITIVE_HEALTH_INFORMATION',
      access: 'ADMIN_ONLY',
      readOnly: true,
      sourceMode: 'CLINICAL_ONE_API',
      mappingVersion: 'zero2-test-stage1-1.0.0.37-v6',
      sourceUpdatedAt: '2026-08-10T00:00:00.000Z',
      fields: [],
    };
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(body), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }));
    vi.stubGlobal('fetch', fetchMock);

    await api.subjectSensitive(body.subjectId);

    expect(fetchMock.mock.calls[0][0]).toBe(
      `/api/v1/subjects/${body.subjectId}/sensitive-source-fields`,
    );
  });

  it('loads one Clinical One run for completion polling', async () => {
    const runId = '00000000-0000-4000-8000-000000000020';
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      id: runId,
      status: 'RUNNING',
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }));
    vi.stubGlobal('fetch', fetchMock);

    await api.c1Run(runId);

    expect(fetchMock.mock.calls[0][0]).toBe(
      `/api/v1/sync/clinical-one/runs/${runId}`,
    );
  });

  it('uses the owner-scoped personal saved-filter lifecycle routes', async () => {
    const filter = {
      id: '00000000-0000-4000-8000-000000000010',
      profileKey: 'subject-dashboard',
      name: 'My queue',
      filters: [{ key: 'site', value: ['Z08'] }],
      sortBy: 'stage1DueDate',
      sortOrder: 'asc',
      isDefault: false,
      displayOrder: 0,
      revision: 1,
      configuration: { versionNumber: 1, checksum: 'checksum', isCurrent: true },
    };
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify(filter), { status: 201, headers: { 'Content-Type': 'application/json' } }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: [], pagination: { page: 1, pageSize: 100, total: 0, totalPages: 0 } }), { status: 200, headers: { 'Content-Type': 'application/json' } }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: filter.id, deleted: true }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);
    setAccessToken('test-token');

    await api.createSavedFilter({ profileKey: 'subject-dashboard', name: filter.name, filters: filter.filters, sortBy: 'stage1DueDate', sortOrder: 'asc', isDefault: false, displayOrder: 0 });
    await api.querySavedFilter(filter.id);
    await api.deleteSavedFilter(filter.id, 1);

    const [createUrl, createRequest] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(createUrl).toBe('/api/v1/saved-filters');
    expect(createRequest.method).toBe('POST');
    expect(JSON.parse(String(createRequest.body)).filters).toEqual(filter.filters);
    expect(fetchMock.mock.calls[1][0]).toBe(`/api/v1/saved-filters/${filter.id}/query/subjects`);
    expect(fetchMock.mock.calls[2][0]).toBe(`/api/v1/saved-filters/${filter.id}?expectedRevision=1`);
    expect((fetchMock.mock.calls[2][1] as RequestInit).method).toBe('DELETE');
  });

  it('uses the administrator profile-delete route', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      deleted: true,
      profileKey: 'user-profile',
      deletedVersions: 1,
      deletedSavedFilters: 2,
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);

    await api.deleteProfile('user-profile');

    expect(fetchMock.mock.calls[0][0]).toBe('/api/v1/configurations/profiles/user-profile');
    expect((fetchMock.mock.calls[0][1] as RequestInit).method).toBe('DELETE');
  });

  it('loads structured audit and background-job logs as text', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response('AUDIT_EVENT', {
        status: 200,
        headers: { 'Content-Type': 'text/plain' },
      }))
      .mockResolvedValueOnce(new Response('BACKGROUND_JOB_CURRENT_STATE', {
        status: 200,
        headers: { 'Content-Type': 'text/plain' },
      }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(api.auditLog('audit id', 'audit file.log')).resolves.toBe('AUDIT_EVENT');
    await expect(api.jobLog('job id', 'job file.log')).resolves.toBe('BACKGROUND_JOB_CURRENT_STATE');

    expect(fetchMock.mock.calls[0][0]).toBe('/api/v1/audit/audit%20id/logs/audit%20file.log');
    expect(fetchMock.mock.calls[1][0]).toBe('/api/v1/jobs/job%20id/logs/job%20file.log');
  });

  it('submits administrator credentials only to the dedicated config-gated route', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      featureEnabled: true,
      configured: true,
      maskedClientId: 'synt********ient',
      credentialFingerprint: '0123456789abcdef',
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);

    await api.configureC1Credentials('synthetic-client', 'synthetic-secret');

    expect(fetchMock.mock.calls[0][0]).toBe('/api/v1/sync/clinical-one/credentials');
    const request = fetchMock.mock.calls[0][1] as RequestInit;
    expect(request.method).toBe('POST');
    expect(JSON.parse(String(request.body))).toEqual({
      clientId: 'synthetic-client',
      clientSecret: 'synthetic-secret',
    });
  });
});
