import {
  ClinicalOneClient,
  ClinicalOneResponseSchemaObservation,
} from './clinical-one.client';
import {
  ClinicalOneConfigError,
  ClinicalOneContractError,
  ClinicalOneRequestError,
} from './clinical-one.errors';
import { ClinicalOneMappingSource } from './clinical-one-mapping.types';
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
  contractCode?: string;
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
  mappingSources: ClinicalOneMappingSource[];
  expectedStudyVersions: string[];
  mappingVersion: string;
  mappingStatus: string;
  mappingFingerprint: string;
  responseSchemas?: ClinicalOneResponseSchemaObservation[];
  maxWindowMs?: number;
  now?: () => number;
}

export interface ClinicalOneContractProbeReport {
  reportVersion: 2;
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
  mappedSourceCoverage: ClinicalOneV2SourceCoverage[];
}

interface ClinicalOneV2SourceCoverage {
  sourceKey: string;
  fetchStrategy: ClinicalOneMappingSource['fetchStrategy'];
  observationCount: number;
  fieldPresenceCounts: Record<string, number>;
}

interface ClinicalOneExactContextEvidence {
  v2ContextGroupCount: number;
  v3ContextGroupCount: number;
  exactContextPairCount: number;
  v2RowsWithoutExactContextPairCount: number;
  v3ContextGroupsWithoutV2Count: number;
  duplicateV2ContextGroupCount: number;
  duplicateV3ContextGroupCount: number;
  pairFieldPresenceCounts: Record<string, number>;
  exactValueMatchCounts: Record<string, number>;
}

interface ClinicalOneMappedSourceEvidence {
  sourceKey: string;
  v2ObservationCount: number;
  v3DataElementCount: number;
  verificationStatuses: string[];
  v3RepeatSequenceNumberPresentCount: number;
  exactContextEvidence: ClinicalOneExactContextEvidence;
}

interface ClinicalOneRepeatAssociationEvidence {
  totalAssociationCount: number;
  mappedSourceAssociationCount: number;
  unmappedSourceAssociationCount: number;
  sourceRepeatSequenceNumberPresentCount: number;
  associatedRepeatSequenceNumberPresentCount: number;
  bothRepeatSequenceNumbersPresentCount: number;
  equalRepeatSequenceNumberCount: number;
  differentRepeatSequenceNumberCount: number;
  mappedSourceCoverage: Array<{
    sourceKey: string;
    associationCount: number;
    sourceRepeatSequenceNumberPresentCount: number;
    associatedRepeatSequenceNumberPresentCount: number;
    equalRepeatSequenceNumberCount: number;
  }>;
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
  mappedSourceEvidence: ClinicalOneMappedSourceEvidence[];
  repeatAssociationEvidence: ClinicalOneRepeatAssociationEvidence;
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
    return {
      kind: 'CONTRACT',
      endpoint: error.endpoint,
      ...(error.contractCode ? { contractCode: error.contractCode } : {}),
    };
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

function sourceMatchesV2(source: ClinicalOneMappingSource, row: ClinicalOneItem): boolean {
  return (
    row.eventId === source.visitId &&
    row.formId === source.formId &&
    row.itemId === source.itemId
  );
}

function sourceMatchesV3(
  source: ClinicalOneMappingSource,
  row: ClinicalOneVisitDataElement,
): boolean {
  return (
    row.eventId === source.visitId &&
    row.formId === source.formId &&
    row.itemId === source.itemId
  );
}

function mappedV2SourceCoverage(
  rows: ClinicalOneItem[],
  mappingSources: ClinicalOneMappingSource[],
): ClinicalOneV2SourceCoverage[] {
  return mappingSources
    .map((source) => {
      const observations = rows.filter((row) => sourceMatchesV2(source, row));
      return {
        sourceKey: source.sourceKey,
        fetchStrategy: source.fetchStrategy,
        observationCount: observations.length,
        fieldPresenceCounts: {
          ...countPresence(observations, [
            'value',
            'dateTimeValueUTC',
            'eventInstanceNum',
            'repeatSequenceNumber',
          ]),
          numberValue: observations.reduce(
            (count, row) => count + (present(row.numValue ?? row.floatValue) ? 1 : 0),
            0,
          ),
        },
      };
    })
    .sort((left, right) => left.sourceKey.localeCompare(right.sourceKey));
}

function itemsSummary(
  rows: ClinicalOneItem[],
  requestedItemIds: string[],
  mappingSources: ClinicalOneMappingSource[],
): ClinicalOneItemsSummary {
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
    mappedSourceCoverage: mappedV2SourceCoverage(rows, mappingSources),
  };
}

type ContextRow = ClinicalOneItem | ClinicalOneVisitDataElement;

function exactContextKey(row: ContextRow): string {
  return JSON.stringify([
    row.eventId ?? null,
    row.eventInstanceNum ?? null,
    row.formId ?? null,
    row.formSectionId ?? null,
    row.repeatSequenceNumber ?? null,
    row.itemId,
  ]);
}

function groupByExactContext<T extends ContextRow>(rows: T[]): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const key = exactContextKey(row);
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  return groups;
}

function textRepresentation(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  return typeof value === 'string' ? value : String(value);
}

function v2Representations(row: ClinicalOneItem): Record<string, string | undefined> {
  return {
    v2Value: textRepresentation(row.value),
    v2DateTimeValueUTC: textRepresentation(row.dateTimeValueUTC),
    v2NumberValue: textRepresentation(row.numValue ?? row.floatValue),
  };
}

function v3Representations(
  row: ClinicalOneVisitDataElement,
): Record<string, string | undefined> {
  return {
    v3Value: textRepresentation(row.value),
    v3ItemR: textRepresentation(row.itemR),
    v3ItemF: textRepresentation(row.itemF),
    v3ItemD: textRepresentation(row.itemD),
  };
}

function latestV3Row(rows: ClinicalOneVisitDataElement[]): ClinicalOneVisitDataElement {
  return [...rows]
    .sort(
      (left, right) =>
        (left.objectVersionNumber ?? 0) - (right.objectVersionNumber ?? 0),
    )
    .at(-1)!;
}

function exactContextEvidence(
  v2Rows: ClinicalOneItem[],
  v3Rows: ClinicalOneVisitDataElement[],
): ClinicalOneExactContextEvidence {
  const v2Groups = groupByExactContext(v2Rows);
  const v3Groups = groupByExactContext(v3Rows);
  const pairFieldPresenceCounts: Record<string, number> = {
    v2Value: 0,
    v2DateTimeValueUTC: 0,
    v2NumberValue: 0,
    v3Value: 0,
    v3ItemR: 0,
    v3ItemF: 0,
    v3ItemD: 0,
  };
  const exactValueMatchCounts: Record<string, number> = {
    v2ValueToV3Value: 0,
    v2ValueToV3ItemR: 0,
    v2ValueToV3ItemF: 0,
    v2ValueToV3ItemD: 0,
    v2DateTimeValueUTCToV3Value: 0,
    v2DateTimeValueUTCToV3ItemR: 0,
    v2DateTimeValueUTCToV3ItemF: 0,
    v2DateTimeValueUTCToV3ItemD: 0,
    v2NumberValueToV3Value: 0,
    v2NumberValueToV3ItemR: 0,
    v2NumberValueToV3ItemF: 0,
    v2NumberValueToV3ItemD: 0,
  };
  let exactContextPairCount = 0;
  let v2RowsWithoutExactContextPairCount = 0;

  for (const v2Row of v2Rows) {
    const v3Candidates = v3Groups.get(exactContextKey(v2Row));
    if (!v3Candidates?.length) {
      v2RowsWithoutExactContextPairCount += 1;
      continue;
    }
    exactContextPairCount += 1;
    const v3Row = latestV3Row(v3Candidates);
    const left = v2Representations(v2Row);
    const right = v3Representations(v3Row);
    for (const [name, value] of [...Object.entries(left), ...Object.entries(right)]) {
      if (value !== undefined) pairFieldPresenceCounts[name] += 1;
    }
    for (const [leftName, leftValue] of Object.entries(left)) {
      if (leftValue === undefined) continue;
      for (const [rightName, rightValue] of Object.entries(right)) {
        if (rightValue === undefined || leftValue !== rightValue) continue;
        const key = `${leftName}To${rightName[0].toUpperCase()}${rightName.slice(1)}`;
        exactValueMatchCounts[key] += 1;
      }
    }
  }

  return {
    v2ContextGroupCount: v2Groups.size,
    v3ContextGroupCount: v3Groups.size,
    exactContextPairCount,
    v2RowsWithoutExactContextPairCount,
    v3ContextGroupsWithoutV2Count: [...v3Groups.keys()].filter(
      (key) => !v2Groups.has(key),
    ).length,
    duplicateV2ContextGroupCount: [...v2Groups.values()].filter(
      (rows) => rows.length > 1,
    ).length,
    duplicateV3ContextGroupCount: [...v3Groups.values()].filter(
      (rows) => rows.length > 1,
    ).length,
    pairFieldPresenceCounts,
    exactValueMatchCounts,
  };
}

function mappedSourceEvidence(
  v2Items: ClinicalOneItem[],
  v3Rows: ClinicalOneVisitDataElement[],
  mappingSources: ClinicalOneMappingSource[],
): ClinicalOneMappedSourceEvidence[] {
  return mappingSources
    .map((source) => {
      const v2Rows = v2Items.filter((row) => sourceMatchesV2(source, row));
      const sourceV3Rows = v3Rows.filter((row) => sourceMatchesV3(source, row));
      return {
        sourceKey: source.sourceKey,
        v2ObservationCount: v2Rows.length,
        v3DataElementCount: sourceV3Rows.length,
        verificationStatuses: unique(
          sourceV3Rows.map((row) => row.verifiedStatus),
        ).sort(),
        v3RepeatSequenceNumberPresentCount: sourceV3Rows.reduce(
          (count, row) => count + (present(row.repeatSequenceNumber) ? 1 : 0),
          0,
        ),
        exactContextEvidence: exactContextEvidence(v2Rows, sourceV3Rows),
      };
    })
    .sort((left, right) => left.sourceKey.localeCompare(right.sourceKey));
}

function associationMatchesSource(
  source: ClinicalOneMappingSource,
  association: ClinicalOneFormAssociationsResponse['formsAssociations'][number],
): boolean {
  return (
    association.srcEventId === source.visitId &&
    association.srcFormId === source.formId &&
    association.srcItemId === source.itemId
  );
}

function repeatAssociationEvidence(
  associations: ClinicalOneFormAssociationsResponse['formsAssociations'],
  mappingSources: ClinicalOneMappingSource[],
): ClinicalOneRepeatAssociationEvidence {
  const bothSequences = associations.filter(
    (row) =>
      present(row.srcRepeatSequenceNumber) &&
      present(row.associatedRepeatSequenceNumber),
  );
  const sourceCoverage = mappingSources
    .map((source) => {
      const matching = associations.filter((row) =>
        associationMatchesSource(source, row),
      );
      return {
        sourceKey: source.sourceKey,
        associationCount: matching.length,
        sourceRepeatSequenceNumberPresentCount: matching.filter((row) =>
          present(row.srcRepeatSequenceNumber),
        ).length,
        associatedRepeatSequenceNumberPresentCount: matching.filter((row) =>
          present(row.associatedRepeatSequenceNumber),
        ).length,
        equalRepeatSequenceNumberCount: matching.filter(
          (row) =>
            present(row.srcRepeatSequenceNumber) &&
            present(row.associatedRepeatSequenceNumber) &&
            row.srcRepeatSequenceNumber === row.associatedRepeatSequenceNumber,
        ).length,
      };
    })
    .filter((entry) => entry.associationCount > 0)
    .sort((left, right) => left.sourceKey.localeCompare(right.sourceKey));
  const mappedAssociationCount = associations.filter((association) =>
    mappingSources.some((source) => associationMatchesSource(source, association)),
  ).length;

  return {
    totalAssociationCount: associations.length,
    mappedSourceAssociationCount: mappedAssociationCount,
    unmappedSourceAssociationCount: associations.length - mappedAssociationCount,
    sourceRepeatSequenceNumberPresentCount: associations.filter((row) =>
      present(row.srcRepeatSequenceNumber),
    ).length,
    associatedRepeatSequenceNumberPresentCount: associations.filter((row) =>
      present(row.associatedRepeatSequenceNumber),
    ).length,
    bothRepeatSequenceNumbersPresentCount: bothSequences.length,
    equalRepeatSequenceNumberCount: bothSequences.filter(
      (row) => row.srcRepeatSequenceNumber === row.associatedRepeatSequenceNumber,
    ).length,
    differentRepeatSequenceNumberCount: bothSequences.filter(
      (row) => row.srcRepeatSequenceNumber !== row.associatedRepeatSequenceNumber,
    ).length,
    mappedSourceCoverage: sourceCoverage,
  };
}

function associationsSummary(
  response: ClinicalOneFormAssociationsResponse,
  v2Items: ClinicalOneItem[],
  mappingSources: ClinicalOneMappingSource[],
  eventId: string,
): ClinicalOneAssociationsSummary {
  const rows = response.dataElements;
  const associations = response.formsAssociations;
  const eventSources = mappingSources.filter(
    (source) =>
      source.fetchStrategy === 'SUBJECT_ITEMS_AND_VISIT_ASSOCIATIONS' &&
      source.visitId === eventId,
  );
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
    mappedSourceEvidence: mappedSourceEvidence(v2Items, rows, eventSources),
    repeatAssociationEvidence: repeatAssociationEvidence(
      associations,
      mappingSources,
    ),
  };
}

function uniqueResponseSchemas(
  schemas: ClinicalOneResponseSchemaObservation[],
): ClinicalOneResponseSchemaObservation[] {
  const seen = new Set<string>();
  return schemas.filter((schema) => {
    const key = JSON.stringify(schema);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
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
            result: itemsSummary(
              itemRows,
              options.itemIds,
              options.mappingSources,
            ),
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
        (response) =>
          associationsSummary(
            response,
            itemRows,
            options.mappingSources,
            eventId,
          ),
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
    reportVersion: 2,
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
    responseSchemas: uniqueResponseSchemas(options.responseSchemas ?? []),
    overall: overallOutcome(eventFilters, subjectProbe),
  };
}
