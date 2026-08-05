import {
  ClinicalOneClient,
  ClinicalOneResponseSchemaObservation,
} from './clinical-one.client';
import {
  ClinicalOneConfigError,
  ClinicalOneContractError,
  ClinicalOneRequestError,
} from './clinical-one.errors';
import {
  ClinicalOneEventFilter,
  ClinicalOneFormAssociationsResponse,
  ClinicalOneItem,
  ClinicalOneSubjectIdentity,
  ClinicalOneVisitDataElement,
} from './clinical-one.types';

const ORACLE_ID = /^[A-F0-9]{32}$/;
const DEFAULT_MAX_WINDOW_MS = 60 * 60 * 1_000;

type ProbeOutcome = 'SUPPORTED' | 'REJECTED';

export interface ClinicalOneProbeError {
  kind: 'CONFIG' | 'CONTRACT' | 'REQUEST' | 'UNEXPECTED';
  endpoint?: string;
  status?: number;
  oracleCode?: string;
  retryable?: boolean;
}

export interface ClinicalOneProbeCallResult<T> {
  outcome: ProbeOutcome;
  durationMs: number;
  result?: T;
  error?: ClinicalOneProbeError;
}

export interface ClinicalOneContractProbeOptions {
  startDate: Date;
  endDate: Date;
  events: ClinicalOneEventFilter[];
  subjectId?: string;
  itemIds: string[];
  associationEventIds: string[];
  expectedStudyVersions: string[];
  mappingVersion: string;
  mappingStatus: string;
  mappingFingerprint: string;
  responseSchemas?: ClinicalOneResponseSchemaObservation[];
  maxWindowMs?: number;
  now?: () => number;
}

export interface ClinicalOneContractProbeReport {
  reportVersion: 1;
  generatedAt: string;
  purpose: 'READ_ONLY_TEST_TENANT_CONTRACT_PROBE';
  persistence: 'NONE';
  mapping: {
    version: string;
    status: string;
    fingerprint: string;
    expectedStudyVersions: string[];
  };
  window: {
    startUtc: string;
    endUtc: string;
    durationSeconds: number;
  };
  eventFilters: Array<{
    filter: ClinicalOneEventFilter;
    outcome: ProbeOutcome;
    durationMs: number;
    responseEventTypes?: string[];
    subjectReferenceCount?: number;
    uniqueSubjectCount?: number;
    error?: ClinicalOneProbeError;
  }>;
  subjectProbe:
    | {
        outcome: 'SKIPPED';
        reason:
          | 'C1_PROBE_SUBJECT_ID_NOT_CONFIGURED'
          | 'ACCESS_NOT_ESTABLISHED';
      }
    | {
        outcome: 'COMPLETED';
        identity: ClinicalOneProbeCallResult<ClinicalOneIdentitySummary>;
        items: ClinicalOneProbeCallResult<ClinicalOneItemsSummary>;
        associations: Array<
          ClinicalOneProbeCallResult<ClinicalOneAssociationsSummary> & { eventId: string }
        >;
      };
  responseSchemas: ClinicalOneResponseSchemaObservation[];
  overall: 'PASS' | 'PARTIAL' | 'FAILED' | 'EVENTS_ONLY';
}

interface ClinicalOneIdentitySummary {
  studyVersion: string;
  matchesExpectedStudyVersion: boolean;
  fieldPresence: Record<string, boolean>;
}

interface ClinicalOneItemsSummary {
  requestedItemCount: number;
  returnedObservationCount: number;
  returnedUniqueItemCount: number;
  missingRequestedItemCount: number;
  studyVersions: string[];
  operationTypes: string[];
  fieldPresenceCounts: Record<string, number>;
}

interface ClinicalOneAssociationsSummary {
  dataElementCount: number;
  formAssociationCount: number;
  studyVersions: string[];
  verificationStatuses: string[];
  signedStatuses: string[];
  freezeStatuses: string[];
  operationTypes: string[];
  fieldPresenceCounts: Record<string, number>;
  formAssociationFieldPresenceCounts: Record<string, number>;
  v2ValueAgreement: {
    comparableRows: number;
    equalsItemR: number;
    equalsItemF: number;
    equalsItemD: number;
  };
}

export function safeClinicalOneProbeError(error: unknown): ClinicalOneProbeError {
  if (error instanceof ClinicalOneRequestError) {
    return {
      kind: 'REQUEST',
      endpoint: error.endpoint,
      ...(error.status ? { status: error.status } : {}),
      ...(error.oracleCode ? { oracleCode: error.oracleCode } : {}),
      retryable: error.retryable,
    };
  }
  if (error instanceof ClinicalOneContractError) {
    return { kind: 'CONTRACT', endpoint: error.endpoint };
  }
  if (error instanceof ClinicalOneConfigError) {
    return { kind: 'CONFIG' };
  }
  return { kind: 'UNEXPECTED' };
}

function assertDate(value: Date, name: string): void {
  if (!(value instanceof Date) || Number.isNaN(value.getTime())) {
    throw new ClinicalOneConfigError(`${name} must be a valid UTC date`);
  }
}

function unique<T>(values: Array<T | null | undefined>): T[] {
  return [...new Set(values.filter((value): value is T => value !== null && value !== undefined))];
}

function present(value: unknown): boolean {
  return value !== undefined && value !== null;
}

function countPresence<T extends object>(rows: T[], fields: Array<keyof T>): Record<string, number> {
  return Object.fromEntries(
    fields.map((field) => [
      String(field),
      rows.reduce((count, row) => count + (present(row[field]) ? 1 : 0), 0),
    ]),
  );
}

async function probeCall<TRaw, TResult>(
  operation: () => Promise<TRaw>,
  summarize: (value: TRaw) => TResult,
  now: () => number,
): Promise<ClinicalOneProbeCallResult<TResult>> {
  const startedAt = now();
  try {
    const result = await operation();
    return {
      outcome: 'SUPPORTED',
      durationMs: Math.max(0, now() - startedAt),
      result: summarize(result),
    };
  } catch (error) {
    return {
      outcome: 'REJECTED',
      durationMs: Math.max(0, now() - startedAt),
      error: safeClinicalOneProbeError(error),
    };
  }
}

function identitySummary(
  subject: ClinicalOneSubjectIdentity,
  expectedStudyVersions: string[],
): ClinicalOneIdentitySummary {
  return {
    studyVersion: subject.studyVersion,
    matchesExpectedStudyVersion: expectedStudyVersions.includes(subject.studyVersion),
    fieldPresence: {
      screeningNumber: present(subject.screeningNumber),
      siteId: present(subject.siteId),
      stateDate: present(subject.stateDate),
      eventType: present(subject.eventType),
      sourceTimeStamp: present(subject.sourceTimeStamp),
      operationType: present(subject.operationType),
      objectVersionNumber: present(subject.objectVersionNumber),
    },
  };
}

function itemsSummary(rows: ClinicalOneItem[], requestedItemIds: string[]): ClinicalOneItemsSummary {
  const returnedItemIds = new Set(rows.map((row) => row.itemId));
  return {
    requestedItemCount: requestedItemIds.length,
    returnedObservationCount: rows.length,
    returnedUniqueItemCount: returnedItemIds.size,
    missingRequestedItemCount: requestedItemIds.filter((itemId) => !returnedItemIds.has(itemId)).length,
    studyVersions: unique(rows.map((row) => row.studyVersion)).sort(),
    operationTypes: unique(rows.map((row) => row.operationType)).sort(),
    fieldPresenceCounts: countPresence(rows, [
      'value',
      'dateTimeValueUTC',
      'numValue',
      'floatValue',
      'eventInstanceNum',
      'repeatSequenceNumber',
      'transactionStart',
      'transactionEnd',
      'versionStart',
    ]),
  };
}

function valueAgreement(
  dataElements: ClinicalOneVisitDataElement[],
  v2Items: ClinicalOneItem[],
): ClinicalOneAssociationsSummary['v2ValueAgreement'] {
  const valuesByItem = new Map<string, string[]>();
  for (const item of v2Items) {
    if (item.value === undefined || item.value === null) continue;
    valuesByItem.set(item.itemId, [...(valuesByItem.get(item.itemId) ?? []), item.value]);
  }
  const result = { comparableRows: 0, equalsItemR: 0, equalsItemF: 0, equalsItemD: 0 };
  for (const row of dataElements) {
    const values = valuesByItem.get(row.itemId);
    if (!values?.length) continue;
    result.comparableRows += 1;
    if (row.itemR !== undefined && row.itemR !== null && values.includes(row.itemR)) {
      result.equalsItemR += 1;
    }
    if (row.itemF !== undefined && row.itemF !== null && values.includes(row.itemF)) {
      result.equalsItemF += 1;
    }
    if (row.itemD !== undefined && row.itemD !== null && values.includes(row.itemD)) {
      result.equalsItemD += 1;
    }
  }
  return result;
}

function associationsSummary(
  response: ClinicalOneFormAssociationsResponse,
  v2Items: ClinicalOneItem[],
): ClinicalOneAssociationsSummary {
  const rows = response.dataElements;
  const associations = response.formsAssociations;
  return {
    dataElementCount: rows.length,
    formAssociationCount: associations.length,
    studyVersions: unique(rows.map((row) => row.studyVersion)).sort(),
    verificationStatuses: unique(rows.map((row) => row.verifiedStatus)).sort(),
    signedStatuses: unique(rows.map((row) => row.signedStatus)).sort(),
    freezeStatuses: unique(rows.map((row) => row.freezedStatus)).sort(),
    operationTypes: unique(rows.map((row) => row.operationType)).sort(),
    fieldPresenceCounts: countPresence(rows, [
      'value',
      'itemR',
      'itemF',
      'itemD',
      'verifiedStatus',
      'eventInstanceNum',
      'repeatFormNumber',
      'repeatSequenceNumber',
    ]),
    formAssociationFieldPresenceCounts: countPresence(associations, [
      'srcEventInstanceNum',
      'srcRepeatFormNumber',
      'srcRepeatSequenceNumber',
      'associatedEventInstanceNum',
      'associatedRepeatFormNumber',
      'associatedRepeatSequenceNumber',
    ]),
    v2ValueAgreement: valueAgreement(rows, v2Items),
  };
}

function accessFailure(error: ClinicalOneProbeError | undefined): boolean {
  return Boolean(
    error?.kind === 'REQUEST' &&
      (error.endpoint === 'OAuth token' || error.status === 401 || error.status === 403),
  );
}

function overallOutcome(
  eventResults: ClinicalOneContractProbeReport['eventFilters'],
  subjectProbe: ClinicalOneContractProbeReport['subjectProbe'],
): ClinicalOneContractProbeReport['overall'] {
  const eventSuccess = eventResults.some((result) => result.outcome === 'SUPPORTED');
  if (!eventSuccess) return 'FAILED';
  if (subjectProbe.outcome === 'SKIPPED') {
    return eventResults.every((result) => result.outcome === 'SUPPORTED') ? 'EVENTS_ONLY' : 'PARTIAL';
  }
  const subjectResults = [subjectProbe.identity, subjectProbe.items, ...subjectProbe.associations];
  return eventResults.every((result) => result.outcome === 'SUPPORTED') &&
    subjectResults.every((result) => result.outcome === 'SUPPORTED')
    ? 'PASS'
    : 'PARTIAL';
}

export async function runClinicalOneContractProbe(
  client: Pick<
    ClinicalOneClient,
    'getSubjectEvents' | 'getSubject' | 'getSubjectItems' | 'getFormAssociations'
  >,
  options: ClinicalOneContractProbeOptions,
): Promise<ClinicalOneContractProbeReport> {
  assertDate(options.startDate, 'C1_PROBE_START_UTC');
  assertDate(options.endDate, 'C1_PROBE_END_UTC');
  const durationMs = options.endDate.getTime() - options.startDate.getTime();
  const maxWindowMs = options.maxWindowMs ?? DEFAULT_MAX_WINDOW_MS;
  if (durationMs <= 0 || durationMs > maxWindowMs) {
    throw new ClinicalOneConfigError('Clinical One probe window must be positive and no longer than 60 minutes');
  }
  if (options.events.length === 0) {
    throw new ClinicalOneConfigError('Clinical One probe requires at least one event filter');
  }
  if (options.subjectId && !ORACLE_ID.test(options.subjectId)) {
    throw new ClinicalOneConfigError('C1_PROBE_SUBJECT_ID is invalid');
  }

  const now = options.now ?? Date.now;
  const eventFilters: ClinicalOneContractProbeReport['eventFilters'] = [];
  for (const filter of unique(options.events)) {
    const call = await probeCall(
      () =>
        client.getSubjectEvents({
          events: [filter],
          startDate: options.startDate,
          endDate: options.endDate,
        }),
      (response) => response,
      now,
    );
    if (call.outcome === 'SUPPORTED' && call.result) {
      const subjects = call.result.events.flatMap((event) => event.subjects);
      eventFilters.push({
        filter,
        outcome: call.outcome,
        durationMs: call.durationMs,
        responseEventTypes: unique(call.result.events.map((event) => event.eventId)).sort(),
        subjectReferenceCount: subjects.length,
        uniqueSubjectCount: new Set(subjects).size,
      });
    } else {
      eventFilters.push({
        filter,
        outcome: call.outcome,
        durationMs: call.durationMs,
        error: call.error,
      });
      if (accessFailure(call.error)) break;
    }
  }

  let subjectProbe: ClinicalOneContractProbeReport['subjectProbe'];
  const eventAccessFailed = eventFilters.some((result) => accessFailure(result.error));
  if (eventAccessFailed) {
    subjectProbe = {
      outcome: 'SKIPPED',
      reason: 'ACCESS_NOT_ESTABLISHED',
    };
  } else if (!options.subjectId) {
    subjectProbe = {
      outcome: 'SKIPPED',
      reason: 'C1_PROBE_SUBJECT_ID_NOT_CONFIGURED',
    };
  } else {
    const identity = await probeCall(
      () => client.getSubject(options.subjectId!),
      (subject) => identitySummary(subject, options.expectedStudyVersions),
      now,
    );
    const rawItems = await probeCall(
      () => client.getSubjectItems(options.subjectId!, options.itemIds),
      (rows) => rows,
      now,
    );
    const itemRows = rawItems.outcome === 'SUPPORTED' ? rawItems.result ?? [] : [];
    const items: ClinicalOneProbeCallResult<ClinicalOneItemsSummary> =
      rawItems.outcome === 'SUPPORTED'
        ? {
            outcome: 'SUPPORTED',
            durationMs: rawItems.durationMs,
            result: itemsSummary(itemRows, options.itemIds),
          }
        : {
            outcome: 'REJECTED',
            durationMs: rawItems.durationMs,
            error: rawItems.error,
          };
    const associations: Array<
      ClinicalOneProbeCallResult<ClinicalOneAssociationsSummary> & { eventId: string }
    > = [];
    for (const eventId of unique(options.associationEventIds)) {
      const call = await probeCall(
        () => client.getFormAssociations(options.subjectId!, eventId),
        (response) => associationsSummary(response, itemRows),
        now,
      );
      associations.push({ eventId, ...call });
    }
    subjectProbe = {
      outcome: 'COMPLETED',
      identity,
      items,
      associations,
    };
  }

  return {
    reportVersion: 1,
    generatedAt: new Date(now()).toISOString(),
    purpose: 'READ_ONLY_TEST_TENANT_CONTRACT_PROBE',
    persistence: 'NONE',
    mapping: {
      version: options.mappingVersion,
      status: options.mappingStatus,
      fingerprint: options.mappingFingerprint,
      expectedStudyVersions: [...options.expectedStudyVersions],
    },
    window: {
      startUtc: options.startDate.toISOString(),
      endUtc: options.endDate.toISOString(),
      durationSeconds: durationMs / 1_000,
    },
    eventFilters,
    subjectProbe,
    responseSchemas: [...(options.responseSchemas ?? [])],
    overall: overallOutcome(eventFilters, subjectProbe),
  };
}
