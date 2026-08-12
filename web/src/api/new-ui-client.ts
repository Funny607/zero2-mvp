import type {
  ApiAuditEntry,
  ApiAuditDetail,
  ApiAuditSensitiveDetails,
  ApiC1ActionResponse,
  ApiC1Run,
  ApiC1Status,
  ApiConfigurationFilter,
  ApiConfigurationProfile,
  ApiConfigurationVersion,
  ApiDashboardSummary,
  ApiHealth,
  ApiImportBatch,
  ApiJob,
  ApiLogFolder,
  ApiManagedUser,
  ApiManagedUserList,
  ApiOperationalStatus,
  ApiReportList,
  ApiSavedCriterion,
  ApiSavedFilter,
  ApiSavedFilterSidebar,
  ApiStage1Contract,
  ApiSubjectDetail,
  ApiSubjectSensitiveProfile,
  ApiSubjectList,
  ApiUser,
  ApiClinicalOneCredentialStatus,
} from './new-ui-types';

const TOKEN_KEY = 'zero2.accessToken';
const configuredBase = import.meta.env.VITE_API_BASE_URL ?? '/api/v1';

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly problem?: unknown,
    public readonly requestId?: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export function getApiBaseUrl() {
  return configuredBase.replace(/\/+$/, '');
}

export function getAccessToken() {
  return typeof window === 'undefined' ? null : window.sessionStorage.getItem(TOKEN_KEY);
}

export function setAccessToken(token: string | null) {
  if (typeof window === 'undefined') return;
  if (token) window.sessionStorage.setItem(TOKEN_KEY, token);
  else window.sessionStorage.removeItem(TOKEN_KEY);
}

function problemMessage(body: unknown, fallback: string) {
  if (!body || typeof body !== 'object') return fallback;
  const record = body as Record<string, unknown>;
  if (typeof record.detail === 'string') return record.detail;
  if (typeof record.message === 'string') return record.message;
  if (Array.isArray(record.message)) return record.message.join(', ');
  if (typeof record.title === 'string') return record.title;
  return fallback;
}

function requestIdentifier(response: Response, body: unknown) {
  const fromHeader = response.headers.get('x-request-id') ?? response.headers.get('request-id');
  if (fromHeader) return fromHeader;
  if (!body || typeof body !== 'object') return undefined;
  const record = body as Record<string, unknown>;
  return typeof record.requestId === 'string' ? record.requestId : typeof record.traceId === 'string' ? record.traceId : undefined;
}

export function queryString(values: Record<string, string | number | boolean | null | undefined>) {
  const params = new URLSearchParams();
  Object.entries(values).forEach(([key, value]) => { if (value !== undefined && value !== null && value !== '') params.set(key, String(value)); });
  const query = params.toString();
  return query ? `?${query}` : '';
}

export async function apiRequest<T>(path: string, init: RequestInit = {}, acceptedErrorStatuses: number[] = []): Promise<T> {
  const headers = new Headers(init.headers);
  const token = getAccessToken();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (init.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  headers.set('Accept', 'application/json');
  let response: Response;
  try {
    response = await fetch(`${getApiBaseUrl()}${path}`, { ...init, headers, cache: 'no-store' });
  } catch (error) {
    throw new ApiError(error instanceof Error ? `Backend is unavailable: ${error.message}` : 'Backend is unavailable.', 0);
  }
  const contentType = response.headers.get('content-type') ?? '';
  const body = contentType.includes('json') ? await response.json().catch(() => null) : await response.text().catch(() => '');
  if (!response.ok && !acceptedErrorStatuses.includes(response.status)) {
    throw new ApiError(problemMessage(body, `${response.status} ${response.statusText}`), response.status, body, requestIdentifier(response, body));
  }
  return body as T;
}

export async function apiDownload(path: string, fallbackName: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  const token = getAccessToken();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (init.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  const response = await fetch(`${getApiBaseUrl()}${path}`, { ...init, headers, cache: 'no-store' });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new ApiError(problemMessage(body, `${response.status} ${response.statusText}`), response.status, body, requestIdentifier(response, body));
  }
  const blob = await response.blob();
  const disposition = response.headers.get('content-disposition') ?? '';
  const match = disposition.match(/filename="?([^";]+)"?/i);
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = match?.[1] ?? fallbackName;
  anchor.click();
  URL.revokeObjectURL(url);
}

async function collectSubjectPages<T extends ApiSubjectList>(
  loadPage: (page: number, pageSize: number) => Promise<T>,
): Promise<T> {
  const pageSize = 100;
  const first = await loadPage(1, pageSize);
  if (first.pagination.totalPages > 1_000) {
    throw new ApiError('The subject result is too large to load safely.', 0);
  }
  const records = [...first.data];
  for (let page = 2; page <= first.pagination.totalPages; page += 1) {
    const next = await loadPage(page, pageSize);
    records.push(...next.data);
  }
  const unique = [...new Map(records.map((subject) => [subject.id, subject])).values()];
  return {
    ...first,
    data: unique,
    pagination: {
      page: 1,
      pageSize: unique.length,
      total: first.pagination.total,
      totalPages: 1,
    },
  };
}

async function collectUserPages(
  loadPage: (page: number, pageSize: number) => Promise<ApiManagedUserList>,
): Promise<ApiManagedUserList> {
  const pageSize = 100;
  const first = await loadPage(1, pageSize);
  if (first.pagination.totalPages > 1_000) {
    throw new ApiError('The user result is too large to load safely.', 0);
  }
  const records = [...first.data];
  for (let page = 2; page <= first.pagination.totalPages; page += 1) {
    records.push(...(await loadPage(page, pageSize)).data);
  }
  const unique = [...new Map(records.map((user) => [user.id, user])).values()];
  return {
    data: unique,
    pagination: {
      page: 1,
      pageSize: unique.length,
      total: first.pagination.total,
      totalPages: 1,
    },
  };
}

export const api = {
  login: (email: string, password: string) => apiRequest<{ accessToken: string; user: ApiUser }>('/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) }),
  me: () => apiRequest<{ user: ApiUser }>('/auth/me'),
  changePassword: (currentPassword: string, newPassword: string) => apiRequest<{ changed: boolean; reauthenticationRequired: boolean; passwordReturned: false }>('/auth/change-password', { method: 'POST', body: JSON.stringify({ currentPassword, newPassword }) }),
  users: (query: Record<string, string | number | boolean | null | undefined> = {}) => apiRequest<ApiManagedUserList>(`/users${queryString(query)}`),
  allUsers: (query: Record<string, string | number | boolean | null | undefined> = {}) => collectUserPages(
    (page, pageSize) => apiRequest<ApiManagedUserList>(`/users${queryString({ ...query, page, pageSize })}`),
  ),
  createUser: (body: { email: string; name: string; role: ApiUser['role']; initialPassword: string }) => apiRequest<ApiManagedUser>('/users', { method: 'POST', body: JSON.stringify(body) }),
  updateUser: (id: string, body: { name?: string; role?: ApiUser['role'] }) => apiRequest<ApiManagedUser>(`/users/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(body) }),
  activateUser: (id: string) => apiRequest<ApiManagedUser>(`/users/${encodeURIComponent(id)}/activate`, { method: 'POST' }),
  deactivateUser: (id: string) => apiRequest<ApiManagedUser>(`/users/${encodeURIComponent(id)}/deactivate`, { method: 'POST' }),
  resetUserPassword: (id: string, temporaryPassword: string) => apiRequest<{ user: ApiManagedUser; reauthenticationRequired: boolean; temporaryPasswordReturned: false }>(`/users/${encodeURIComponent(id)}/reset-password`, { method: 'POST', body: JSON.stringify({ temporaryPassword }) }),
  dashboard: () => apiRequest<ApiDashboardSummary>('/dashboard/summary'),
  stage1Contract: () => apiRequest<ApiStage1Contract>('/subjects/stage-definitions/stage1'),
  subjects: (query: Record<string, string | number | boolean | null | undefined> = {}) => apiRequest<ApiSubjectList>(`/subjects${queryString(query)}`),
  allSubjects: (query: Record<string, string | number | boolean | null | undefined> = {}) => collectSubjectPages(
    (page, pageSize) => apiRequest<ApiSubjectList>(`/subjects${queryString({ ...query, page, pageSize })}`),
  ),
  subject: (id: string) => apiRequest<ApiSubjectDetail>(`/subjects/${id}`),
  subjectSensitive: (id: string) => apiRequest<ApiSubjectSensitiveProfile>(`/subjects/${id}/sensitive-source-fields`),
  updateNsc: (id: string, value: string | null, reason?: string) => apiRequest<ApiSubjectDetail>(`/subjects/${id}/manual-fields`, { method: 'PATCH', body: JSON.stringify({ fields: [{ key: 'nsc', value }], reason: reason || undefined }) }),
  subjectHistory: (id: string) => apiRequest<{ data?: ApiAuditEntry[] } | ApiAuditEntry[]>(`/subjects/${id}/history?page=1&pageSize=100`),
  reports: (id: string) => apiRequest<ApiReportList>(`/subjects/${id}/reports?page=1&pageSize=100`),
  rebuildReports: (id: string) => apiRequest<Record<string, unknown>>(`/subjects/${id}/reports/rebuild`, { method: 'POST' }),
  savedFilterSidebar: (profileKey = 'subject-dashboard') => apiRequest<ApiSavedFilterSidebar>(`/saved-filters/sidebar${queryString({ profileKey })}`),
  createSavedFilter: (body: { profileKey: string; name: string; description?: string; filters: ApiSavedCriterion[]; sortBy: string; sortOrder: 'asc' | 'desc'; isDefault: boolean; displayOrder: number }) => apiRequest<ApiSavedFilter>('/saved-filters', { method: 'POST', body: JSON.stringify(body) }),
  updateSavedFilter: (id: string, body: Record<string, unknown>) => apiRequest<ApiSavedFilter>(`/saved-filters/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteSavedFilter: (id: string, expectedRevision: number) => apiRequest<{ id: string; deleted: boolean }>(`/saved-filters/${id}${queryString({ expectedRevision })}`, { method: 'DELETE' }),
  rebaseSavedFilter: (id: string, expectedRevision: number) => apiRequest<ApiSavedFilter & { rebased?: boolean }>(`/saved-filters/${id}/rebase`, { method: 'POST', body: JSON.stringify({ expectedRevision }) }),
  querySavedFilter: (id: string, page = 1, pageSize = 100) => apiRequest<ApiSubjectList>(`/saved-filters/${id}/query/subjects`, { method: 'POST', body: JSON.stringify({ page, pageSize }) }),
  queryAllSavedFilterSubjects: (id: string) => collectSubjectPages(
    (page, pageSize) => apiRequest<ApiSubjectList>(`/saved-filters/${id}/query/subjects`, { method: 'POST', body: JSON.stringify({ page, pageSize }) }),
  ),
  exportSavedFilter: (id: string) => apiDownload(`/saved-filters/${id}/export/subjects`, 'zero2-saved-filter-subjects.csv'),
  exportSubjects: (query: Record<string, string | number | boolean | null | undefined> = {}) => apiDownload(`/export/subjects${queryString(query)}`, 'zero2-subjects.csv'),
  exportSubjectSelection: (subjectIds: string[]) => apiDownload('/export/subjects/selection', 'zero2-subjects.csv', { method: 'POST', body: JSON.stringify({ subjectIds }) }),
  configurations: () => apiRequest<ApiConfigurationProfile[]>('/configurations'),
  configuration: (key: string) => apiRequest<ApiConfigurationProfile>(`/configurations/${encodeURIComponent(key)}`),
  configurationVersion: (key: string, version: number) => apiRequest<ApiConfigurationVersion>(`/configurations/${encodeURIComponent(key)}/versions/${version}`),
  createProfile: (body: { key: string; name: string; description: string }) => apiRequest<ApiConfigurationProfile>('/configurations/profiles', { method: 'POST', body: JSON.stringify(body) }),
  deleteProfile: (key: string) => apiRequest<{ deleted: boolean; profileKey: string; deletedVersions: number; deletedSavedFilters: number }>(`/configurations/profiles/${encodeURIComponent(key)}`, { method: 'DELETE' }),
  importConfiguration: (body: unknown) => apiRequest<ApiConfigurationProfile>('/configurations/import', { method: 'POST', body: JSON.stringify(body) }),
  cloneVersion: (key: string, sourceVersion: number) => apiRequest<ApiConfigurationVersion>(`/configurations/${encodeURIComponent(key)}/versions`, { method: 'POST', body: JSON.stringify({ sourceVersion }) }),
  validateVersion: (key: string, version: number) => apiRequest<{ report: Record<string, unknown>; version: ApiConfigurationVersion }>(`/configurations/${encodeURIComponent(key)}/versions/${version}/validate`, { method: 'POST' }),
  activateVersion: (key: string, version: number) => apiRequest<ApiConfigurationVersion>(`/configurations/${encodeURIComponent(key)}/versions/${version}/activate`, { method: 'POST' }),
  rollbackVersion: (key: string, versionNumber: number) => apiRequest<ApiConfigurationVersion>(`/configurations/${encodeURIComponent(key)}/rollback`, { method: 'POST', body: JSON.stringify({ versionNumber }) }),
  addConfigurationFilter: (key: string, version: number, filter: ApiConfigurationFilter) => apiRequest<ApiConfigurationVersion>(`/configurations/${encodeURIComponent(key)}/versions/${version}/filters`, { method: 'POST', body: JSON.stringify(filter) }),
  updateConfigurationFilter: (key: string, version: number, filterKey: string, filter: Partial<ApiConfigurationFilter>) => apiRequest<ApiConfigurationVersion>(`/configurations/${encodeURIComponent(key)}/versions/${version}/filters/${encodeURIComponent(filterKey)}`, { method: 'PATCH', body: JSON.stringify(filter) }),
  deleteConfigurationFilter: (key: string, version: number, filterKey: string) => apiRequest<ApiConfigurationVersion>(`/configurations/${encodeURIComponent(key)}/versions/${version}/filters/${encodeURIComponent(filterKey)}`, { method: 'DELETE' }),
  queryConfigurationSubjects: (key: string, filters: ApiSavedCriterion[], query: { page?: number; pageSize?: number; sortBy?: string; sortOrder?: 'asc' | 'desc' } = {}) => apiRequest<ApiSubjectList & { configuration?: { profileKey: string; versionNumber: number; checksum: string } }>(`/configurations/${encodeURIComponent(key)}/query/subjects`, { method: 'POST', body: JSON.stringify({ filters, page: query.page ?? 1, pageSize: query.pageSize ?? 100, sortBy: query.sortBy ?? 'subjectNumber', sortOrder: query.sortOrder ?? 'asc' }) }),
  queryAllConfigurationSubjects: (key: string, filters: ApiSavedCriterion[], query: { sortBy?: string; sortOrder?: 'asc' | 'desc' } = {}) => collectSubjectPages(
    (page, pageSize) => apiRequest<ApiSubjectList & { configuration?: { profileKey: string; versionNumber: number; checksum: string } }>(`/configurations/${encodeURIComponent(key)}/query/subjects`, { method: 'POST', body: JSON.stringify({ filters, page, pageSize, sortBy: query.sortBy ?? 'subjectNumber', sortOrder: query.sortOrder ?? 'asc' }) }),
  ),
  exportConfiguration: (key: string, version?: number) => apiDownload(`/configurations/${encodeURIComponent(key)}/export${queryString({ version })}`, `${key}.json`),
  importBaseline: (file: File) => { const form = new FormData(); form.append('file', file); return apiRequest<ApiImportBatch>('/import/baseline', { method: 'POST', body: form }); },
  importBatches: () => apiRequest<ApiImportBatch[]>('/import/batches'),
  importBatch: (id: string) => apiRequest<ApiImportBatch>(`/import/batches/${encodeURIComponent(id)}`),
  jobs: () => apiRequest<{ data: ApiJob[] } | ApiJob[]>('/jobs?page=1&pageSize=100'),
  job: (id: string) => apiRequest<ApiJob>(`/jobs/${id}`),
  jobLogFolder: (id: string) => apiRequest<ApiLogFolder>(`/jobs/${encodeURIComponent(id)}/logs`),
  jobLog: (id: string, fileName: string) => apiRequest<string>(`/jobs/${encodeURIComponent(id)}/logs/${encodeURIComponent(fileName)}`),
  downloadJobLog: (id: string, fileName: string) => apiDownload(`/jobs/${encodeURIComponent(id)}/logs/${encodeURIComponent(fileName)}`, fileName),
  retryJob: (id: string) => apiRequest<ApiJob>(`/jobs/${id}/retry`, { method: 'POST' }),
  recalculate: () => apiRequest<ApiJob>('/jobs/recalculate-status', { method: 'POST', body: JSON.stringify({ stageKey: 'stage1' }) }),
  audit: () => apiRequest<ApiAuditEntry[]>('/audit?take=250'),
  auditDetail: (id: string) => apiRequest<ApiAuditDetail>(`/audit/${encodeURIComponent(id)}`),
  auditSensitiveDetails: (id: string) => apiRequest<ApiAuditSensitiveDetails>(`/audit/${encodeURIComponent(id)}/sensitive-details`),
  auditLogFolder: (id: string) => apiRequest<ApiLogFolder>(`/audit/${encodeURIComponent(id)}/logs`),
  auditLog: (id: string, fileName: string) => apiRequest<string>(`/audit/${encodeURIComponent(id)}/logs/${encodeURIComponent(fileName)}`),
  downloadAuditLog: (id: string, fileName: string) => apiDownload(`/audit/${encodeURIComponent(id)}/logs/${encodeURIComponent(fileName)}`, fileName),
  health: () => apiRequest<ApiHealth>('/health/system', {}, [503]),
  operationalStatus: () => apiRequest<ApiOperationalStatus>('/health/operations'),
  c1Status: () => apiRequest<ApiC1Status>('/sync/clinical-one/status'),
  c1Runs: () => apiRequest<{ data: ApiC1Run[] } | ApiC1Run[]>('/sync/clinical-one/runs?page=1&pageSize=100'),
  c1Run: (id: string) => apiRequest<ApiC1Run>(`/sync/clinical-one/runs/${encodeURIComponent(id)}`),
  triggerC1: (execution: 'FULL' | 'INCREMENTAL' | 'REPROCESS', window?: { windowStart: string; windowEnd: string }) => apiRequest<ApiC1ActionResponse>('/sync/clinical-one/runs', { method: 'POST', body: JSON.stringify({ execution, ...window }) }),
  retryC1: (id: string) => apiRequest<ApiC1ActionResponse>(`/sync/clinical-one/runs/${id}/retry`, { method: 'POST' }),
  reprocessC1: (id: string) => apiRequest<ApiC1ActionResponse>(`/sync/clinical-one/runs/${id}/reprocess`, { method: 'POST' }),
  updateC1Schedule: (body: { enabled: boolean; intervalMinutes: number; overlapSeconds: number; initialLookbackMinutes: number }) => apiRequest<Record<string, unknown>>(`/sync/clinical-one/schedule`, { method: 'PATCH', body: JSON.stringify(body) }),
  c1CredentialStatus: () => apiRequest<ApiClinicalOneCredentialStatus>('/sync/clinical-one/credentials'),
  configureC1Credentials: (clientId: string, clientSecret: string) => apiRequest<ApiClinicalOneCredentialStatus>('/sync/clinical-one/credentials', { method: 'POST', body: JSON.stringify({ clientId, clientSecret }) }),
  discoverC1Credentials: () => apiRequest<ApiClinicalOneCredentialStatus>('/sync/clinical-one/credentials/discover', { method: 'POST' }),
  clearC1Credentials: () => apiRequest<ApiClinicalOneCredentialStatus>('/sync/clinical-one/credentials', { method: 'DELETE' }),
};
