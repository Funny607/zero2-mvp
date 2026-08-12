import { ClinicalOneConfigError, ClinicalOneContractError, ClinicalOneRequestError } from './clinical-one.errors';
import {
  ClinicalOneJsonShape,
  summarizeClinicalOneJsonShape,
} from './clinical-one-json-shape';
import {
  ClinicalOneConfig,
  ClinicalOneEventFilter,
  ClinicalOneFormAssociationsResponse,
  ClinicalOneItem,
  ClinicalOneSubjectEventsResponse,
  ClinicalOneSubjectIdentity,
  DOCUMENTED_EVENT_FILTERS,
  SubjectEventsQuery,
  ZERO2_NEW_SUBJECT_EVENTS,
} from './clinical-one.types';
import {
  parseFormAssociations,
  parseItems,
  parseSubjectEvents,
  parseSubjectIdentity,
} from './clinical-one.validation';

const ORACLE_ID_PATTERN = /^[A-F0-9]{32}$/;
const ORACLE_ID_CASE_INSENSITIVE_PATTERN = /^[A-Fa-f0-9]{32}$/;
const SUBJECT_NUMBER_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,99}$/;
const SAFE_ERROR_CODE_PATTERN = /^[A-Za-z0-9_.:-]{1,80}$/;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const EVENT_FILTERS = new Set<string>([
  ...DOCUMENTED_EVENT_FILTERS,
  ...ZERO2_NEW_SUBJECT_EVENTS,
]);

type FetchFunction = (input: string | URL, init?: RequestInit) => Promise<Response>;

export interface ClinicalOneClientDependencies {
  fetch?: FetchFunction;
  now?: () => number;
  sleep?: (milliseconds: number) => Promise<void>;
  random?: () => number;
  observeResponseSchema?: (observation: ClinicalOneResponseSchemaObservation) => void;
}

export interface ClinicalOneResponseSchemaObservation {
  endpoint: string;
  shape: ClinicalOneJsonShape;
}

interface CachedToken {
  accessToken: string;
  expiresAt: number;
}

function jsonRecord(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return undefined;
  }
  return value as Record<string, unknown>;
}

function safeOracleErrorCode(value: unknown): string | undefined {
  const body = jsonRecord(value);
  const errorData = jsonRecord(body?.errorData);
  const candidate =
    errorData?.errorCode ?? body?.errorCode ?? body?.code ?? body?.error;
  return typeof candidate === 'string' && SAFE_ERROR_CODE_PATTERN.test(candidate)
    ? candidate
    : undefined;
}

function pad(value: number, length = 2): string {
  return String(value).padStart(length, '0');
}

export function formatClinicalOneUtcDate(date: Date): string {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
    throw new ClinicalOneConfigError('Clinical One event dates must be valid Date values');
  }
  return `${pad(date.getUTCDate())}-${MONTHS[date.getUTCMonth()]}-${date.getUTCFullYear()} ${pad(
    date.getUTCHours(),
  )}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())}.${pad(
    date.getUTCMilliseconds(),
    3,
  )}`;
}

export class ClinicalOneClient {
  private readonly fetch: FetchFunction;
  private readonly now: () => number;
  private readonly sleep: (milliseconds: number) => Promise<void>;
  private readonly random: () => number;
  private readonly observeResponseSchema?: (
    observation: ClinicalOneResponseSchemaObservation,
  ) => void;
  private cachedToken?: CachedToken;
  private tokenRequest?: Promise<CachedToken>;
  private resolvedCompositeNewSubjectEvent?: ClinicalOneEventFilter;

  constructor(
    private readonly config: ClinicalOneConfig,
    dependencies: ClinicalOneClientDependencies = {},
  ) {
    this.fetch = dependencies.fetch ?? ((input, init) => globalThis.fetch(input, init));
    this.now = dependencies.now ?? Date.now;
    this.sleep =
      dependencies.sleep ??
      ((milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)));
    this.random = dependencies.random ?? Math.random;
    this.observeResponseSchema = dependencies.observeResponseSchema;
    this.assertAllowedUrl(config.apiBaseUrl, config.allowedApiHosts, 'API');
    this.assertAllowedUrl(config.tokenUrl, config.allowedTokenHosts, 'token');
  }

  dispose(): void {
    this.cachedToken = undefined;
    this.tokenRequest = undefined;
    this.resolvedCompositeNewSubjectEvent = undefined;
    this.config.clientId = '';
    this.config.clientSecret = '';
  }

  async getNewSubjectEvents(
    range: Omit<SubjectEventsQuery, 'events'> = {},
  ): Promise<ClinicalOneSubjectEventsResponse> {
    return this.getSubjectEvents({ ...range, events: [this.config.newSubjectEvent] });
  }

  async getFullSubjectEvents(
    range: Omit<SubjectEventsQuery, 'events'>,
  ): Promise<ClinicalOneSubjectEventsResponse> {
    if (!range.startDate || !range.endDate) {
      throw new ClinicalOneConfigError(
        'Clinical One full discovery requires a bounded event date range',
      );
    }
    return this.getZero2SubjectEventsByType(range);
  }

  async getIncrementalSubjectEvents(
    range: Omit<SubjectEventsQuery, 'events'> = {},
  ): Promise<ClinicalOneSubjectEventsResponse> {
    return this.getZero2SubjectEventsByType(range);
  }

  private async getZero2SubjectEventsByType(
    range: Omit<SubjectEventsQuery, 'events'> = {},
  ): Promise<ClinicalOneSubjectEventsResponse> {
    const responses: ClinicalOneSubjectEventsResponse[] = [];
    responses.push(await this.getNewSubjectEventsWithFallback(range));
    for (const event of ['DataElement_Change', 'Visit_Complete'] as const) {
      responses.push(await this.getSubjectEvents({ ...range, events: [event] }));
    }
    const first = responses[0];
    return {
      tenant: first?.tenant,
      studyId: first?.studyId,
      mode: first?.mode,
      events: responses.flatMap((response) => response.events),
    };
  }

  private async getNewSubjectEventsWithFallback(
    range: Omit<SubjectEventsQuery, 'events'>,
  ): Promise<ClinicalOneSubjectEventsResponse> {
    const candidates = this.resolvedCompositeNewSubjectEvent
      ? [this.resolvedCompositeNewSubjectEvent]
      : [
          ...new Set<ClinicalOneEventFilter>([
            this.config.newSubjectEvent,
            'New',
            'Screened',
          ]),
        ];
    let firstValidationError: ClinicalOneRequestError | undefined;
    for (const event of candidates) {
      try {
        const response = await this.getSubjectEvents({ ...range, events: [event] });
        this.resolvedCompositeNewSubjectEvent = event;
        return response;
      } catch (error) {
        if (
          error instanceof ClinicalOneRequestError &&
          error.status === 400 &&
          error.oracleCode?.toUpperCase() === 'VALIDATION_ERROR'
        ) {
          firstValidationError ??= error;
          continue;
        }
        throw error;
      }
    }
    throw firstValidationError ?? new ClinicalOneConfigError(
      'No Clinical One new-subject event filter is available',
    );
  }

  async getSubjectEvents(query: SubjectEventsQuery): Promise<ClinicalOneSubjectEventsResponse> {
    if (!Array.isArray(query.events) || query.events.length === 0) {
      throw new ClinicalOneConfigError('At least one Clinical One event filter is required');
    }
    if (query.events.some((event) => !EVENT_FILTERS.has(event))) {
      throw new ClinicalOneConfigError('Clinical One event filter is not supported');
    }
    if (query.startDate && query.endDate && query.endDate < query.startDate) {
      throw new ClinicalOneConfigError('Clinical One event endDate cannot be before startDate');
    }

    const url = this.apiUrl(
      `/ec-dataintegration-svc/rest/v1.0/studies/${this.config.studyId}/${this.config.mode}/subjects/events`,
    );
    for (const event of [...new Set<ClinicalOneEventFilter>(query.events)]) {
      url.searchParams.append('events', event);
    }
    if (query.startDate) {
      url.searchParams.set('startDate', formatClinicalOneUtcDate(query.startDate));
    }
    if (query.endDate) {
      url.searchParams.set('endDate', formatClinicalOneUtcDate(query.endDate));
    }

    let value: unknown;
    try {
      value = await this.authorizedJson('subject events', url);
    } catch (error) {
      if (error instanceof ClinicalOneRequestError) {
        const eventCode = [...new Set(query.events)]
          .join('_')
          .toUpperCase()
          .replace(/[^A-Z0-9]+/g, '_')
          .slice(0, 60);
        throw new ClinicalOneRequestError(
          error.endpoint,
          error.status,
          error.oracleCode,
          error.retryable,
          `EVENT_${eventCode}`,
        );
      }
      throw error;
    }
    const result = parseSubjectEvents(value);
    if (
      result.studyId &&
      result.studyId.toUpperCase() !== this.config.studyId.toUpperCase()
    ) {
      throw new ClinicalOneContractError(
        'subject events',
        'STUDY_ID_MISMATCH',
      );
    }
    if (result.mode && result.mode.toLowerCase() !== this.config.mode.toLowerCase()) {
      throw new ClinicalOneContractError('subject events', 'MODE_MISMATCH');
    }
    if (
      result.events.some((event) =>
        event.subjects.some((subjectId) => !ORACLE_ID_PATTERN.test(subjectId)),
      )
    ) {
      throw new ClinicalOneContractError('subject events', 'SUBJECT_ID_FORMAT');
    }
    return result;
  }

  async getSubject(subjectId: string): Promise<ClinicalOneSubjectIdentity> {
    this.assertOracleId(subjectId, 'subjectId');
    const url = this.apiUrl(
      `/ec-dc-svc/rest/v7.0/studies/${this.config.studyId}/${this.config.mode}/subjects/${subjectId}`,
    );
    const result = parseSubjectIdentity(await this.authorizedJson('subject details', url));
    if (result.id !== subjectId) {
      throw new ClinicalOneContractError('subject details');
    }
    return result;
  }

  async getAllSubjectIds(): Promise<string[]> {
    const url = this.apiUrl(
      `/ec-dc-svc/rest/v6.0/studies/${this.config.studyId}/${this.config.mode}/subjects`,
    );
    const value = await this.authorizedJson('subject list', url);
    if (!Array.isArray(value)) {
      throw new ClinicalOneContractError('subject list');
    }

    return value.map((entry) => {
      const source = jsonRecord(entry);
      const returnedStudyId = source?.studyId;
      if (
        returnedStudyId !== undefined &&
        (typeof returnedStudyId !== 'string' ||
          returnedStudyId.toUpperCase() !== this.config.studyId.toUpperCase())
      ) {
        throw new ClinicalOneContractError(
          'subject list',
          'STUDY_ID_MISMATCH',
        );
      }
      const subject = parseSubjectIdentity(entry, 'subject list');
      if (!ORACLE_ID_CASE_INSENSITIVE_PATTERN.test(subject.id)) {
        throw new ClinicalOneContractError(
          'subject list',
          'SUBJECT_ID_FORMAT',
        );
      }
      return subject.id.toUpperCase();
    });
  }

  async findSubjectIdByExactNumber(subjectNumber: string): Promise<string | null> {
    if (
      typeof subjectNumber !== 'string' ||
      !SUBJECT_NUMBER_PATTERN.test(subjectNumber)
    ) {
      throw new ClinicalOneConfigError('Clinical One subject number is invalid');
    }
    const url = this.apiUrl(
      `/ec-dc-svc/rest/v8.0/studies/${this.config.studyId}/${this.config.mode}/subjects/sitestudyversion`,
    );
    url.searchParams.append('exactSearchKeyword', subjectNumber);

    const value = await this.authorizedJson('subject lookup', url);
    const candidates = (Array.isArray(value) ? value : [value]).map((entry) => {
      const source = jsonRecord(entry);
      const returnedStudyId = source?.studyId;
      if (
        returnedStudyId !== undefined &&
        (typeof returnedStudyId !== 'string' ||
          returnedStudyId.toUpperCase() !== this.config.studyId.toUpperCase())
      ) {
        throw new ClinicalOneContractError(
          'subject lookup',
          'STUDY_ID_MISMATCH',
        );
      }
      return parseSubjectIdentity(entry);
    });
    const exactMatches = candidates.filter(
      (candidate) => candidate.subjectNumber === subjectNumber,
    );
    if (exactMatches.length === 0) return null;
    if (exactMatches.length !== 1) {
      throw new ClinicalOneContractError(
        'subject lookup',
        'SUBJECT_NUMBER_AMBIGUOUS',
      );
    }
    const subjectId = exactMatches[0].id;
    if (!ORACLE_ID_CASE_INSENSITIVE_PATTERN.test(subjectId)) {
      throw new ClinicalOneContractError(
        'subject lookup',
        'SUBJECT_ID_FORMAT',
      );
    }
    return subjectId.toUpperCase();
  }

  async getSubjectItems(subjectId: string, itemIds: string[]): Promise<ClinicalOneItem[]> {
    this.assertOracleId(subjectId, 'subjectId');
    if (!Array.isArray(itemIds)) {
      throw new ClinicalOneConfigError('itemIds must be an array');
    }
    const uniqueItemIds = [...new Set(itemIds)];
    for (const itemId of uniqueItemIds) {
      this.assertOracleId(itemId, 'itemId');
    }
    if (uniqueItemIds.length === 0) {
      return [];
    }

    const result: ClinicalOneItem[] = [];
    for (let offset = 0; offset < uniqueItemIds.length; offset += this.config.itemIdsPerRequest) {
      const chunk = uniqueItemIds.slice(offset, offset + this.config.itemIdsPerRequest);
      const url = this.apiUrl(
        `/ec-dataintegration-svc/rest/v2.0/studies/${this.config.studyId}/${this.config.mode}/dataelements/subjects/${subjectId}/items`,
      );
      url.searchParams.set('itemIds', chunk.join(','));
      const rows = parseItems(await this.authorizedJson('subject items', url));
      const allowedItems = new Set(chunk);
      if (
        rows.some(
          (row) => row.subjectId !== subjectId || !allowedItems.has(row.itemId),
        )
      ) {
        throw new ClinicalOneContractError('subject items');
      }
      result.push(...rows);
    }
    return result;
  }

  async getFormAssociations(
    subjectId: string,
    eventId: string,
    eventInstanceNum?: number,
  ): Promise<ClinicalOneFormAssociationsResponse> {
    this.assertOracleId(subjectId, 'subjectId');
    this.assertOracleId(eventId, 'eventId');
    if (
      eventInstanceNum !== undefined &&
      (!Number.isSafeInteger(eventInstanceNum) || eventInstanceNum < 1)
    ) {
      throw new ClinicalOneConfigError('eventInstanceNum must be a positive integer');
    }
    const url = this.apiUrl(
      `/ec-dc-svc/rest/v3.0/studies/${this.config.studyId}/${this.config.mode}/subject/${subjectId}/event/${eventId}/dataelements/formassociations`,
    );
    if (eventInstanceNum !== undefined) {
      url.searchParams.set('eventInstanceNum', String(eventInstanceNum));
    }
    const result = parseFormAssociations(
      await this.authorizedJson('form associations', url),
    );
    if (
      result.dataElements.some((row) => row.subjectId && row.subjectId !== subjectId) ||
      result.formsAssociations.some(
        (association) => association.subjectId && association.subjectId !== subjectId,
      )
    ) {
      throw new ClinicalOneContractError('form associations');
    }
    return result;
  }

  private apiUrl(path: string): URL {
    const url = new URL(path, this.config.apiBaseUrl);
    this.assertAllowedUrl(url, this.config.allowedApiHosts, 'API');
    return url;
  }

  private assertAllowedUrl(url: URL, allowedHosts: ReadonlySet<string>, purpose: string): void {
    if (url.protocol !== 'https:' || !allowedHosts.has(url.hostname.toLowerCase())) {
      throw new ClinicalOneConfigError(`Clinical One ${purpose} URL is not allowed`);
    }
  }

  private assertOracleId(value: string, name: string): void {
    if (typeof value !== 'string' || !ORACLE_ID_PATTERN.test(value)) {
      throw new ClinicalOneConfigError(
        `${name} must be a 32-character uppercase hexadecimal Clinical One ID`,
      );
    }
  }

  private async authorizedJson(endpoint: string, url: URL): Promise<unknown> {
    let token = (await this.getToken()).accessToken;
    let response = await this.fetchWithRetry(endpoint, url, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
      },
    });

    if (response.status === 401) {
      token = (await this.refreshTokenAfterUnauthorized(token)).accessToken;
      response = await this.fetchWithRetry(endpoint, url, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${token}`,
        },
      });
    }

    if (!response.ok) {
      throw await this.requestError(endpoint, response);
    }
    const value = await this.readJson(response, endpoint);
    return this.unwrapApiResponse(endpoint, response.status, value);
  }

  private unwrapApiResponse(
    endpoint: string,
    httpStatus: number,
    value: unknown,
  ): unknown {
    const envelope = jsonRecord(value);
    if (
      !envelope ||
      !('status' in envelope) ||
      !('result' in envelope) ||
      !('errorData' in envelope)
    ) {
      // Oracle documents direct 200 payloads for these endpoints. The ZERO2
      // test tenant can additionally wrap the same payload in RestResponse.
      return value;
    }

    const envelopeStatus =
      typeof envelope.status === 'string'
        ? envelope.status.toLowerCase()
        : undefined;
    if (envelopeStatus === 'failed') {
      throw new ClinicalOneRequestError(
        endpoint,
        httpStatus,
        safeOracleErrorCode(envelope),
        false,
      );
    }
    if (envelopeStatus !== 'success') {
      throw new ClinicalOneContractError(endpoint, 'ENVELOPE_STATUS_INVALID');
    }
    if (envelope.errorData !== null) {
      throw new ClinicalOneContractError(
        endpoint,
        'ENVELOPE_ERROR_DATA_INCONSISTENT',
      );
    }
    return envelope.result;
  }

  private async getToken(): Promise<CachedToken> {
    if (this.cachedToken && this.tokenIsUsable(this.cachedToken)) {
      return this.cachedToken;
    }
    if (this.tokenRequest) {
      return this.tokenRequest;
    }
    this.tokenRequest = this.requestToken();
    try {
      this.cachedToken = await this.tokenRequest;
      return this.cachedToken;
    } finally {
      this.tokenRequest = undefined;
    }
  }

  private tokenIsUsable(token: CachedToken): boolean {
    return this.now() + this.config.tokenRefreshSkewSeconds * 1_000 < token.expiresAt;
  }

  private async refreshTokenAfterUnauthorized(rejectedAccessToken: string): Promise<CachedToken> {
    if (
      this.cachedToken &&
      this.cachedToken.accessToken !== rejectedAccessToken &&
      this.tokenIsUsable(this.cachedToken)
    ) {
      return this.cachedToken;
    }
    if (this.cachedToken?.accessToken === rejectedAccessToken) {
      this.cachedToken = undefined;
    }
    return this.getToken();
  }

  private async requestToken(): Promise<CachedToken> {
    this.assertAllowedUrl(this.config.tokenUrl, this.config.allowedTokenHosts, 'token');
    const body = new URLSearchParams({
      grant_type: 'client_credentials',
      scope: this.config.scope,
    }).toString();
    const basicCredentials = Buffer.from(
      `${this.config.clientId}:${this.config.clientSecret}`,
      'utf8',
    ).toString('base64');
    const response = await this.fetchWithRetry('OAuth token', this.config.tokenUrl, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        Authorization: `Basic ${basicCredentials}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body,
    });
    if (!response.ok) {
      throw await this.requestError('OAuth token', response);
    }

    const value = await this.readJson(response, 'OAuth token');
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      throw new ClinicalOneContractError('OAuth token');
    }
    const source = value as Record<string, unknown>;
    const accessToken = source.access_token;
    const tokenType = source.token_type ?? source['token type'] ?? 'Bearer';
    const rawExpiresIn = source.expires_in ?? source['expires in'] ?? 600;
    const expiresIn =
      typeof rawExpiresIn === 'string' ? Number(rawExpiresIn) : rawExpiresIn;
    if (
      typeof accessToken !== 'string' ||
      accessToken.length === 0 ||
      typeof tokenType !== 'string' ||
      tokenType.toLowerCase() !== 'bearer' ||
      typeof expiresIn !== 'number' ||
      !Number.isFinite(expiresIn) ||
      expiresIn <= 0 ||
      expiresIn > 86_400
    ) {
      throw new ClinicalOneContractError('OAuth token');
    }
    return {
      accessToken,
      expiresAt: this.now() + expiresIn * 1_000,
    };
  }

  private async fetchWithRetry(
    endpoint: string,
    url: URL,
    init: RequestInit,
  ): Promise<Response> {
    for (let attempt = 0; attempt <= this.config.maxRetries; attempt += 1) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.config.requestTimeoutMs);
      try {
        const response = await this.fetch(url, {
          ...init,
          signal: controller.signal,
          redirect: 'error',
          cache: 'no-store',
        });
        if (this.shouldRetryStatus(response.status) && attempt < this.config.maxRetries) {
          await this.sleep(this.retryDelay(attempt, response.headers.get('retry-after')));
          continue;
        }
        return response;
      } catch {
        if (attempt >= this.config.maxRetries) {
          throw new ClinicalOneRequestError(endpoint, undefined, undefined, true);
        }
        await this.sleep(this.retryDelay(attempt));
      } finally {
        clearTimeout(timer);
      }
    }
    throw new ClinicalOneRequestError(endpoint, undefined, undefined, true);
  }

  private shouldRetryStatus(status: number): boolean {
    return status === 429 || status >= 500;
  }

  private retryDelay(attempt: number, retryAfter?: string | null): number {
    if (retryAfter) {
      const seconds = Number(retryAfter);
      const value = Number.isFinite(seconds)
        ? seconds * 1_000
        : Date.parse(retryAfter) - this.now();
      if (Number.isFinite(value) && value >= 0) {
        return Math.min(value, 60_000);
      }
    }
    const exponential = this.config.retryBaseDelayMs * 2 ** attempt;
    const jitter = this.config.retryBaseDelayMs * this.random();
    return Math.min(exponential + jitter, 60_000);
  }

  private async readJson(response: Response, endpoint: string): Promise<unknown> {
    let value: unknown;
    try {
      value = await response.json();
    } catch {
      throw new ClinicalOneContractError(endpoint);
    }
    if (this.observeResponseSchema) {
      try {
        this.observeResponseSchema({
          endpoint,
          shape: summarizeClinicalOneJsonShape(value),
        });
      } catch {
        // A diagnostic observer must never affect the API request path.
      }
    }
    return value;
  }

  private async requestError(
    endpoint: string,
    response: Response,
  ): Promise<ClinicalOneRequestError> {
    let code: string | undefined;
    try {
      code = safeOracleErrorCode(await response.json());
    } catch {
      // Error bodies are deliberately ignored except for a short, safe Oracle code.
    }
    return new ClinicalOneRequestError(
      endpoint,
      response.status,
      code,
      this.shouldRetryStatus(response.status),
    );
  }
}
