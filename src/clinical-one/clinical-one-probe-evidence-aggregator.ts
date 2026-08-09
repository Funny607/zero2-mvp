import { createHash } from 'crypto';
import { clinicalOneMappingFingerprint } from './clinical-one-mapping';
import { ClinicalOneMappingDocument } from './clinical-one-mapping.types';

const MAX_DOCUMENT_BYTES = 20 * 1024 * 1024;
const MAX_REPORTS = 100;
const KEY_PATTERN = /^[a-z0-9][a-z0-9_.-]{0,127}$/;
const STATUS_PATTERN = /^[A-Z][A-Z0-9_]{0,99}$/;
const EVIDENCE_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/;
const REQUIRED_EVENT_FILTERS = [
  'DataElement_Change',
  'Enrolled',
  'New',
  'Screened',
  'Visit_Complete',
] as const;
const ALLOWED_VERIFICATION_STATUSES = new Set([
  'NEVER_VERIFIED',
  'VERIFIED',
]);

type JsonRecord = Record<string, unknown>;

export class ClinicalOneProbeEvidenceError extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = 'ClinicalOneProbeEvidenceError';
  }
}

export interface ClinicalOneProbeEvidenceAggregationOptions {
  evidenceId: string;
  generatedAt: string;
  sourceMapping: ClinicalOneMappingDocument;
  sourceMappingFingerprint: string;
  successorMapping: ClinicalOneMappingDocument;
  successorMappingFingerprint: string;
}

interface SourceCoverageAggregate {
  sourceKey: string;
  reportPresenceCount: number;
  observationCount: number;
}

interface ExactContextAggregate {
  mappedSourceCountWithPairs: number;
  v2ContextGroupCount: number;
  v3ContextGroupCount: number;
  exactContextPairCount: number;
  v2RowsWithoutExactContextPairCount: number;
  v3ContextGroupsWithoutV2Count: number;
  duplicateV2ContextGroupCount: number;
  duplicateV3ContextGroupCount: number;
  v2ValuePresenceCount: number;
  v3ValuePresenceCount: number;
  v2DateTimeValueUTCPresenceCount: number;
  exactV2ValueToV3ValueMatchCount: number;
  comparableV2V3ValuePairCount: number;
  potentialValueMismatchCount: number;
  nonComparableContextPairCount: number;
}

interface RepeatAggregate {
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
    differentRepeatSequenceNumberCount: number;
  }>;
  sufficientForBusinessRuleApproval: false;
}

export interface ClinicalOneSanitizedMultiProbeEvidence {
  schemaVersion: 2;
  evidenceId: string;
  sourceReportVersion: 2;
  generatedAt: string;
  overall: 'PASS';
  sourceMappingVersion: string;
  sourceMappingFingerprint: string;
  reportSetEvidence: {
    inputDocumentCount: number;
    parsedReportCount: number;
    uniqueReportCount: number;
    duplicateReportCount: number;
    reportSetFingerprint: string;
    firstGeneratedAt: string;
    lastGeneratedAt: string;
  };
  studyVersionEvidence: {
    expected: string[];
    observed: string[];
    allMatchExpected: true;
  };
  eventFilterEvidence: {
    allSupported: true;
    filters: Array<{ filter: string; supportedReportCount: number }>;
  };
  sourceCoverageEvidence: {
    configuredSourceCount: number;
    observedSourceCount: number;
    zeroCountSourceCount: number;
    zeroCountSourceKeys: string[];
    fullyCoveredReportCount: number;
    totalObservationCount: number;
    sources: SourceCoverageAggregate[];
    sufficientForTechnicalContract: boolean;
  };
  exactContextEvidence: ExactContextAggregate;
  verificationEvidence: {
    observedStatuses: string[];
    mappedSourceStatusEvidence: Array<{
      sourceKey: string;
      statuses: string[];
    }>;
    verifiedMappedSourceKeys: string[];
    sufficientForTechnicalContract: boolean;
  };
  repeatAssociationEvidence: RepeatAggregate;
  decisions: {
    resolvedBlockers: string[];
    successorMappingVersion: string;
    successorMappingFingerprint: string;
    successorStatus: 'DRAFT';
    successorActivationBlockers: string[];
  };
}

interface ValidatedReport {
  digest: string;
  generatedAt: string;
  studyVersion: string;
  eventFilters: string[];
  totalObservationCount: number;
  fullyCovered: boolean;
  sourceCoverage: Array<{ sourceKey: string; observationCount: number }>;
  exactContext: Omit<ExactContextAggregate, 'mappedSourceCountWithPairs' | 'comparableV2V3ValuePairCount' | 'potentialValueMismatchCount' | 'nonComparableContextPairCount'>;
  mappedSourcesWithPairs: string[];
  sourceVerificationStatuses: Array<{ sourceKey: string; statuses: string[] }>;
  repeat: Omit<RepeatAggregate, 'mappedSourceCoverage' | 'sufficientForBusinessRuleApproval'> & {
    mappedSourceCoverage: RepeatAggregate['mappedSourceCoverage'];
  };
}

function invalid(code: string): never {
  throw new ClinicalOneProbeEvidenceError(code);
}

function record(value: unknown, code: string): JsonRecord {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return invalid(code);
  }
  return value as JsonRecord;
}

function array(value: unknown, code: string, maximum = 1_000): unknown[] {
  if (!Array.isArray(value) || value.length > maximum) return invalid(code);
  return value;
}

function text(value: unknown, code: string, maximum = 500): string {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    Buffer.byteLength(value, 'utf8') > maximum
  ) {
    return invalid(code);
  }
  return value;
}

function count(value: unknown, code: string): number {
  if (!Number.isSafeInteger(value) || (value as number) < 0) {
    return invalid(code);
  }
  return value as number;
}

function stringArray(
  value: unknown,
  code: string,
  pattern?: RegExp,
): string[] {
  const result = array(value, code, 500).map((entry) => text(entry, code));
  if (new Set(result).size !== result.length) return invalid(code);
  if (pattern && result.some((entry) => !pattern.test(entry))) {
    return invalid(code);
  }
  return result;
}

function sortedUnique(values: string[]): string[] {
  return [...new Set(values)].sort((left, right) => left.localeCompare(right));
}

function sameStrings(left: string[], right: string[]): boolean {
  return JSON.stringify([...left].sort()) === JSON.stringify([...right].sort());
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function isCanonicalIsoInstant(value: string): boolean {
  const milliseconds = Date.parse(value);
  return (
    Number.isFinite(milliseconds) &&
    new Date(milliseconds).toISOString() === value
  );
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map((entry) => canonicalJson(entry)).join(',')}]`;
  }
  if (value && typeof value === 'object') {
    const source = value as JsonRecord;
    return `{${Object.keys(source)
      .sort((left, right) => left.localeCompare(right))
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(source[key])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

function decodeDocument(document: Buffer): string {
  if (!Buffer.isBuffer(document) || document.length === 0) {
    return invalid('INPUT_DOCUMENT_EMPTY');
  }
  if (document.length > MAX_DOCUMENT_BYTES) {
    return invalid('INPUT_DOCUMENT_TOO_LARGE');
  }
  if (document[0] === 0xfe && document[1] === 0xff) {
    return invalid('INPUT_ENCODING_UNSUPPORTED');
  }
  if (document[0] === 0xff && document[1] === 0xfe) {
    return document.subarray(2).toString('utf16le');
  }
  const decoded = document.toString('utf8').replace(/^\uFEFF/, '');
  if (decoded.includes('\u0000')) return invalid('INPUT_ENCODING_UNSUPPORTED');
  return decoded;
}

function balancedObjectEnd(source: string, start: number): number {
  let depth = 0;
  let quoted = false;
  let escaped = false;
  for (let index = start; index < source.length; index += 1) {
    const character = source[index];
    if (quoted) {
      if (escaped) escaped = false;
      else if (character === '\\') escaped = true;
      else if (character === '"') quoted = false;
      continue;
    }
    if (character === '"') quoted = true;
    else if (character === '{') depth += 1;
    else if (character === '}' && --depth === 0) return index + 1;
  }
  return invalid('REPORT_JSON_UNTERMINATED');
}

export function extractClinicalOneProbeReports(document: Buffer): unknown[] {
  const source = decodeDocument(document);
  const reports: unknown[] = [];
  const startPattern = /^[\t ]*\{[\t ]*\r?$/gm;
  let match: RegExpExecArray | null;
  while ((match = startPattern.exec(source)) !== null) {
    const start = source.indexOf('{', match.index);
    const end = balancedObjectEnd(source, start);
    let candidate: unknown;
    try {
      candidate = JSON.parse(source.slice(start, end));
    } catch {
      return invalid('REPORT_JSON_INVALID');
    }
    const candidateRecord = record(candidate, 'REPORT_OBJECT');
    if ('reportVersion' in candidateRecord || 'purpose' in candidateRecord) {
      reports.push(candidate);
      if (reports.length > MAX_REPORTS) return invalid('REPORT_LIMIT_EXCEEDED');
    }
    startPattern.lastIndex = end;
  }
  if (reports.length === 0) return invalid('REPORT_NOT_FOUND');
  return reports;
}

function numericRecord(value: unknown, code: string): Record<string, number> {
  const source = record(value, code);
  return Object.fromEntries(
    Object.entries(source).map(([key, entry]) => [key, count(entry, code)]),
  );
}

function addNumericRecord(
  target: Record<string, number>,
  source: Record<string, number>,
): void {
  for (const [key, value] of Object.entries(source)) {
    target[key] = (target[key] ?? 0) + value;
  }
}

function validateMappingTransition(
  options: ClinicalOneProbeEvidenceAggregationOptions,
): string[] {
  if (!EVIDENCE_ID_PATTERN.test(options.evidenceId)) invalid('EVIDENCE_ID');
  if (!isCanonicalIsoInstant(options.generatedAt)) {
    invalid('EVIDENCE_GENERATED_AT');
  }
  const source = options.sourceMapping;
  const successor = options.successorMapping;
  if (
    source.status !== 'DRAFT' ||
    successor.status !== 'DRAFT' ||
    source.mappingVersion === successor.mappingVersion ||
    source.studyId !== successor.studyId ||
    source.mode !== successor.mode ||
    source.stage !== successor.stage ||
    !sameStrings(source.studyVersions, successor.studyVersions) ||
    canonicalJson(source.sources) !== canonicalJson(successor.sources) ||
    canonicalJson(source.fields) !== canonicalJson(successor.fields)
  ) {
    invalid('MAPPING_TRANSITION');
  }
  for (const fingerprint of [
    options.sourceMappingFingerprint,
    options.successorMappingFingerprint,
  ]) {
    if (!/^[a-f0-9]{64}$/.test(fingerprint)) invalid('MAPPING_FINGERPRINT');
  }
  if (
    options.sourceMappingFingerprint !==
      clinicalOneMappingFingerprint(source) ||
    options.successorMappingFingerprint !==
      clinicalOneMappingFingerprint(successor)
  ) {
    invalid('MAPPING_FINGERPRINT_MISMATCH');
  }
  const added = successor.activationBlockers.filter(
    (blocker) => !source.activationBlockers.includes(blocker),
  );
  if (added.length > 0) invalid('MAPPING_BLOCKER_ADDED');
  const resolved = source.activationBlockers.filter(
    (blocker) => !successor.activationBlockers.includes(blocker),
  );
  const allowedResolved = new Set([
    'C1_VERIFICATION_BEHAVIOUR_PROBE_REQUIRED',
    'C1_ZERO_COUNT_SOURCE_COVERAGE_REVIEW_REQUIRED',
  ]);
  if (resolved.length === 0 || resolved.some((entry) => !allowedResolved.has(entry))) {
    invalid('MAPPING_BLOCKER_RESOLUTION');
  }
  for (const required of [
    'C1_REPEAT_ASSOCIATION_RULE_REVIEW_REQUIRED',
    'C1_BUSINESS_MAPPING_APPROVAL_REQUIRED',
  ]) {
    if (!successor.activationBlockers.includes(required)) {
      invalid('MAPPING_REQUIRED_BLOCKER');
    }
  }
  return resolved;
}

function validateReport(
  value: unknown,
  options: ClinicalOneProbeEvidenceAggregationOptions,
): ValidatedReport {
  const report = record(value, 'REPORT_OBJECT');
  if (report.reportVersion !== 2) invalid('REPORT_VERSION');
  if (report.purpose !== 'READ_ONLY_TEST_TENANT_CONTRACT_PROBE') {
    invalid('REPORT_PURPOSE');
  }
  if (report.persistence !== 'NONE' || report.overall !== 'PASS') {
    invalid('REPORT_NOT_PASS');
  }
  const generatedAt = text(report.generatedAt, 'REPORT_GENERATED_AT', 50);
  if (!isCanonicalIsoInstant(generatedAt)) {
    invalid('REPORT_GENERATED_AT');
  }

  const mapping = record(report.mapping, 'REPORT_MAPPING');
  if (
    mapping.version !== options.sourceMapping.mappingVersion ||
    mapping.status !== options.sourceMapping.status ||
    mapping.fingerprint !== options.sourceMappingFingerprint ||
    !sameStrings(
      stringArray(mapping.expectedStudyVersions, 'REPORT_STUDY_VERSIONS'),
      options.sourceMapping.studyVersions,
    )
  ) {
    invalid('REPORT_MAPPING_MISMATCH');
  }

  const eventFilters = array(report.eventFilters, 'REPORT_EVENT_FILTERS', 50).map(
    (entry) => {
      const event = record(entry, 'REPORT_EVENT_FILTER');
      if (event.outcome !== 'SUPPORTED') invalid('REPORT_EVENT_REJECTED');
      return text(event.filter, 'REPORT_EVENT_FILTER_NAME', 100);
    },
  );
  if (!sameStrings(eventFilters, [...REQUIRED_EVENT_FILTERS])) {
    invalid('REPORT_EVENT_FILTERS');
  }

  const subjectProbe = record(report.subjectProbe, 'REPORT_SUBJECT_PROBE');
  if (subjectProbe.outcome !== 'COMPLETED') invalid('REPORT_SUBJECT_INCOMPLETE');
  const identity = record(subjectProbe.identity, 'REPORT_IDENTITY');
  if (identity.outcome !== 'SUPPORTED') invalid('REPORT_IDENTITY_REJECTED');
  const identityResult = record(identity.result, 'REPORT_IDENTITY_RESULT');
  const studyVersion = text(
    identityResult.studyVersion,
    'REPORT_IDENTITY_STUDY_VERSION',
    100,
  );
  if (
    identityResult.matchesExpectedStudyVersion !== true ||
    !options.sourceMapping.studyVersions.includes(studyVersion)
  ) {
    invalid('REPORT_STUDY_VERSION_MISMATCH');
  }

  const itemsCall = record(subjectProbe.items, 'REPORT_ITEMS');
  if (itemsCall.outcome !== 'SUPPORTED') invalid('REPORT_ITEMS_REJECTED');
  const items = record(itemsCall.result, 'REPORT_ITEMS_RESULT');
  if (count(items.requestedItemCount, 'REPORT_ITEM_COUNT') !== options.sourceMapping.sources.length) {
    invalid('REPORT_ITEM_COUNT');
  }
  const totalObservationCount = count(
    items.returnedObservationCount,
    'REPORT_OBSERVATION_COUNT',
  );
  const coverage = array(items.mappedSourceCoverage, 'REPORT_SOURCE_COVERAGE', 500).map(
    (entry) => {
      const source = record(entry, 'REPORT_SOURCE_COVERAGE_ENTRY');
      const sourceKey = text(source.sourceKey, 'REPORT_SOURCE_KEY', 128);
      if (!KEY_PATTERN.test(sourceKey)) invalid('REPORT_SOURCE_KEY');
      return {
        sourceKey,
        observationCount: count(
          source.observationCount,
          'REPORT_SOURCE_OBSERVATION_COUNT',
        ),
      };
    },
  );
  const expectedSourceKeys = options.sourceMapping.sources.map((source) => source.sourceKey);
  if (
    coverage.length !== expectedSourceKeys.length ||
    !sameStrings(coverage.map((entry) => entry.sourceKey), expectedSourceKeys)
  ) {
    invalid('REPORT_SOURCE_COVERAGE');
  }
  if (
    coverage.reduce((total, entry) => total + entry.observationCount, 0) !==
    totalObservationCount
  ) {
    invalid('REPORT_SOURCE_OBSERVATION_TOTAL');
  }

  const sourceObservationCounts = new Map(
    coverage.map((entry) => [entry.sourceKey, entry.observationCount]),
  );
  const expectedAssociationVisits = sortedUnique(
    options.sourceMapping.sources
      .filter((source) => source.fetchStrategy === 'SUBJECT_ITEMS_AND_VISIT_ASSOCIATIONS')
      .map((source) => source.visitId),
  );
  const associationCalls = array(
    subjectProbe.associations,
    'REPORT_ASSOCIATIONS',
    100,
  );
  const associationVisitIds: string[] = [];
  const exactTotals = {
    v2ContextGroupCount: 0,
    v3ContextGroupCount: 0,
    exactContextPairCount: 0,
    v2RowsWithoutExactContextPairCount: 0,
    v3ContextGroupsWithoutV2Count: 0,
    duplicateV2ContextGroupCount: 0,
    duplicateV3ContextGroupCount: 0,
    v2ValuePresenceCount: 0,
    v3ValuePresenceCount: 0,
    v2DateTimeValueUTCPresenceCount: 0,
    exactV2ValueToV3ValueMatchCount: 0,
  };
  const mappedSourcesWithPairs = new Set<string>();
  const sourceStatuses = new Map<string, Set<string>>();
  const repeatTotals = {
    totalAssociationCount: 0,
    mappedSourceAssociationCount: 0,
    unmappedSourceAssociationCount: 0,
    sourceRepeatSequenceNumberPresentCount: 0,
    associatedRepeatSequenceNumberPresentCount: 0,
    bothRepeatSequenceNumbersPresentCount: 0,
    equalRepeatSequenceNumberCount: 0,
    differentRepeatSequenceNumberCount: 0,
  };
  const repeatSourceTotals = new Map<
    string,
    RepeatAggregate['mappedSourceCoverage'][number]
  >();

  for (const entry of associationCalls) {
    const call = record(entry, 'REPORT_ASSOCIATION');
    if (call.outcome !== 'SUPPORTED') invalid('REPORT_ASSOCIATION_REJECTED');
    const eventId = text(call.eventId, 'REPORT_ASSOCIATION_EVENT_ID', 32);
    associationVisitIds.push(eventId);
    const result = record(call.result, 'REPORT_ASSOCIATION_RESULT');
    const expectedEventSourceKeys = options.sourceMapping.sources
      .filter(
        (source) =>
          source.fetchStrategy === 'SUBJECT_ITEMS_AND_VISIT_ASSOCIATIONS' &&
          source.visitId === eventId,
      )
      .map((source) => source.sourceKey);
    const mappedEvidence = array(
      result.mappedSourceEvidence,
      'REPORT_MAPPED_SOURCE_EVIDENCE',
      500,
    );
    const actualEventSourceKeys: string[] = [];
    for (const mappedEntry of mappedEvidence) {
      const mapped = record(mappedEntry, 'REPORT_MAPPED_SOURCE_ENTRY');
      const sourceKey = text(mapped.sourceKey, 'REPORT_MAPPED_SOURCE_KEY', 128);
      actualEventSourceKeys.push(sourceKey);
      const v2ObservationCount = count(
        mapped.v2ObservationCount,
        'REPORT_MAPPED_V2_COUNT',
      );
      if (sourceObservationCounts.get(sourceKey) !== v2ObservationCount) {
        invalid('REPORT_MAPPED_V2_COVERAGE_MISMATCH');
      }
      const statuses = stringArray(
        mapped.verificationStatuses,
        'REPORT_VERIFICATION_STATUSES',
        STATUS_PATTERN,
      );
      if (
        statuses.some((status) => !ALLOWED_VERIFICATION_STATUSES.has(status))
      ) {
        invalid('REPORT_VERIFICATION_STATUS');
      }
      const v3DataElementCount = count(
        mapped.v3DataElementCount,
        'REPORT_MAPPED_V3_COUNT',
      );
      const statusSet = sourceStatuses.get(sourceKey) ?? new Set<string>();
      statuses.forEach((status) => statusSet.add(status));
      sourceStatuses.set(sourceKey, statusSet);

      const context = record(mapped.exactContextEvidence, 'REPORT_EXACT_CONTEXT');
      for (const key of [
        'v2ContextGroupCount',
        'v3ContextGroupCount',
        'exactContextPairCount',
        'v2RowsWithoutExactContextPairCount',
        'v3ContextGroupsWithoutV2Count',
        'duplicateV2ContextGroupCount',
        'duplicateV3ContextGroupCount',
      ] as const) {
        exactTotals[key] += count(context[key], 'REPORT_EXACT_CONTEXT_COUNT');
      }
      const contextPairCount = count(
        context.exactContextPairCount,
        'REPORT_EXACT_CONTEXT_COUNT',
      );
      const v2ContextGroupCount = count(
        context.v2ContextGroupCount,
        'REPORT_EXACT_CONTEXT_COUNT',
      );
      const v3ContextGroupCount = count(
        context.v3ContextGroupCount,
        'REPORT_EXACT_CONTEXT_COUNT',
      );
      const v2WithoutPairCount = count(
        context.v2RowsWithoutExactContextPairCount,
        'REPORT_EXACT_CONTEXT_COUNT',
      );
      const v3WithoutPairCount = count(
        context.v3ContextGroupsWithoutV2Count,
        'REPORT_EXACT_CONTEXT_COUNT',
      );
      if (
        contextPairCount + v2WithoutPairCount !== v2ContextGroupCount ||
        contextPairCount + v3WithoutPairCount !== v3ContextGroupCount ||
        v2ContextGroupCount > v2ObservationCount ||
        v3ContextGroupCount > v3DataElementCount
      ) {
        invalid('REPORT_EXACT_CONTEXT_RELATIONSHIP');
      }
      if (contextPairCount > 0) mappedSourcesWithPairs.add(sourceKey);
      const pairFields = numericRecord(
        context.pairFieldPresenceCounts,
        'REPORT_PAIR_FIELD_COUNTS',
      );
      const valueMatches = numericRecord(
        context.exactValueMatchCounts,
        'REPORT_EXACT_VALUE_MATCH_COUNTS',
      );
      if (
        [
          pairFields.v2Value ?? 0,
          pairFields.v3Value ?? 0,
          pairFields.v2DateTimeValueUTC ?? 0,
        ].some((value) => value > contextPairCount) ||
        (valueMatches.v2ValueToV3Value ?? 0) >
          Math.min(pairFields.v2Value ?? 0, pairFields.v3Value ?? 0) ||
        (statuses.includes('VERIFIED') && contextPairCount === 0)
      ) {
        invalid('REPORT_EXACT_VALUE_RELATIONSHIP');
      }
      exactTotals.v2ValuePresenceCount += pairFields.v2Value ?? 0;
      exactTotals.v3ValuePresenceCount += pairFields.v3Value ?? 0;
      exactTotals.v2DateTimeValueUTCPresenceCount +=
        pairFields.v2DateTimeValueUTC ?? 0;
      exactTotals.exactV2ValueToV3ValueMatchCount +=
        valueMatches.v2ValueToV3Value ?? 0;
    }
    if (!sameStrings(actualEventSourceKeys, expectedEventSourceKeys)) {
      invalid('REPORT_EVENT_SOURCE_EVIDENCE');
    }

    const repeat = record(
      result.repeatAssociationEvidence,
      'REPORT_REPEAT_EVIDENCE',
    );
    for (const key of Object.keys(repeatTotals) as Array<keyof typeof repeatTotals>) {
      repeatTotals[key] += count(repeat[key], 'REPORT_REPEAT_COUNT');
    }
    const repeatTotal = count(repeat.totalAssociationCount, 'REPORT_REPEAT_COUNT');
    const repeatMapped = count(
      repeat.mappedSourceAssociationCount,
      'REPORT_REPEAT_COUNT',
    );
    const repeatUnmapped = count(
      repeat.unmappedSourceAssociationCount,
      'REPORT_REPEAT_COUNT',
    );
    const repeatBoth = count(
      repeat.bothRepeatSequenceNumbersPresentCount,
      'REPORT_REPEAT_COUNT',
    );
    const repeatEqual = count(
      repeat.equalRepeatSequenceNumberCount,
      'REPORT_REPEAT_COUNT',
    );
    const repeatDifferent = count(
      repeat.differentRepeatSequenceNumberCount,
      'REPORT_REPEAT_COUNT',
    );
    const repeatSourcePresent = count(
      repeat.sourceRepeatSequenceNumberPresentCount,
      'REPORT_REPEAT_COUNT',
    );
    const repeatAssociatedPresent = count(
      repeat.associatedRepeatSequenceNumberPresentCount,
      'REPORT_REPEAT_COUNT',
    );
    if (
      repeatTotal !== repeatMapped + repeatUnmapped ||
      repeatBoth !== repeatEqual + repeatDifferent ||
      repeatBoth > repeatTotal ||
      repeatBoth > Math.min(repeatSourcePresent, repeatAssociatedPresent) ||
      repeatSourcePresent > repeatTotal ||
      repeatAssociatedPresent > repeatTotal
    ) {
      invalid('REPORT_REPEAT_RELATIONSHIP');
    }
    let mappedCoverageCount = 0;
    const repeatSourceKeys = new Set<string>();
    for (const sourceEntry of array(
      repeat.mappedSourceCoverage,
      'REPORT_REPEAT_SOURCE_COVERAGE',
      500,
    )) {
      const source = record(sourceEntry, 'REPORT_REPEAT_SOURCE_ENTRY');
      const sourceKey = text(source.sourceKey, 'REPORT_REPEAT_SOURCE_KEY', 128);
      if (
        !expectedSourceKeys.includes(sourceKey) ||
        repeatSourceKeys.has(sourceKey)
      ) {
        invalid('REPORT_REPEAT_SOURCE_KEY');
      }
      repeatSourceKeys.add(sourceKey);
      const associationCount = count(
        source.associationCount,
        'REPORT_REPEAT_SOURCE_COUNT',
      );
      const sourcePresent = count(
        source.sourceRepeatSequenceNumberPresentCount,
        'REPORT_REPEAT_SOURCE_COUNT',
      );
      const associatedPresent = count(
        source.associatedRepeatSequenceNumberPresentCount,
        'REPORT_REPEAT_SOURCE_COUNT',
      );
      const equal = count(
        source.equalRepeatSequenceNumberCount,
        'REPORT_REPEAT_SOURCE_COUNT',
      );
      if (
        sourcePresent !== associationCount ||
        associatedPresent !== associationCount ||
        equal > associationCount
      ) {
        invalid('REPORT_REPEAT_SOURCE_RELATIONSHIP');
      }
      mappedCoverageCount += associationCount;
      const aggregate = repeatSourceTotals.get(sourceKey) ?? {
        sourceKey,
        associationCount: 0,
        sourceRepeatSequenceNumberPresentCount: 0,
        associatedRepeatSequenceNumberPresentCount: 0,
        equalRepeatSequenceNumberCount: 0,
        differentRepeatSequenceNumberCount: 0,
      };
      aggregate.associationCount += associationCount;
      aggregate.sourceRepeatSequenceNumberPresentCount += sourcePresent;
      aggregate.associatedRepeatSequenceNumberPresentCount += associatedPresent;
      aggregate.equalRepeatSequenceNumberCount += equal;
      aggregate.differentRepeatSequenceNumberCount += associationCount - equal;
      repeatSourceTotals.set(sourceKey, aggregate);
    }
    if (mappedCoverageCount !== repeatMapped) {
      invalid('REPORT_REPEAT_MAPPED_COVERAGE');
    }
  }
  if (!sameStrings(associationVisitIds, expectedAssociationVisits)) {
    invalid('REPORT_ASSOCIATION_VISITS');
  }

  return {
    digest: sha256(canonicalJson(report)),
    generatedAt,
    studyVersion,
    eventFilters: [...eventFilters].sort(),
    totalObservationCount,
    fullyCovered: coverage.every((entry) => entry.observationCount > 0),
    sourceCoverage: coverage,
    exactContext: exactTotals,
    mappedSourcesWithPairs: [...mappedSourcesWithPairs].sort(),
    sourceVerificationStatuses: [...sourceStatuses.entries()]
      .map(([sourceKey, statuses]) => ({
        sourceKey,
        statuses: [...statuses].sort(),
      }))
      .sort((left, right) => left.sourceKey.localeCompare(right.sourceKey)),
    repeat: {
      ...repeatTotals,
      mappedSourceCoverage: [...repeatSourceTotals.values()].sort((left, right) =>
        left.sourceKey.localeCompare(right.sourceKey),
      ),
    },
  };
}

export function aggregateClinicalOneProbeEvidence(
  documents: readonly Buffer[],
  options: ClinicalOneProbeEvidenceAggregationOptions,
): ClinicalOneSanitizedMultiProbeEvidence {
  if (!Array.isArray(documents) || documents.length === 0 || documents.length > 20) {
    return invalid('INPUT_DOCUMENT_COUNT');
  }
  const resolvedBlockers = validateMappingTransition(options);
  const parsed = documents.flatMap((document) =>
    extractClinicalOneProbeReports(document),
  );
  if (parsed.length > MAX_REPORTS) invalid('REPORT_LIMIT_EXCEEDED');

  const validated = parsed.map((report) => validateReport(report, options));
  const byDigest = new Map<string, ValidatedReport>();
  const byGeneratedAt = new Map<string, string>();
  for (const report of validated) {
    const existingDigest = byGeneratedAt.get(report.generatedAt);
    if (existingDigest && existingDigest !== report.digest) {
      invalid('REPORT_GENERATED_AT_COLLISION');
    }
    byGeneratedAt.set(report.generatedAt, report.digest);
    byDigest.set(report.digest, report);
  }
  const reports = [...byDigest.values()].sort((left, right) =>
    left.generatedAt.localeCompare(right.generatedAt),
  );
  if (reports.length === 0) invalid('REPORT_NOT_FOUND');
  const firstFilters = reports[0].eventFilters;
  if (reports.some((report) => !sameStrings(report.eventFilters, firstFilters))) {
    invalid('REPORT_EVENT_FILTER_DRIFT');
  }

  const sourceTotals = new Map<string, SourceCoverageAggregate>(
    options.sourceMapping.sources.map((source) => [
      source.sourceKey,
      {
        sourceKey: source.sourceKey,
        reportPresenceCount: 0,
        observationCount: 0,
      },
    ]),
  );
  const exactTotals = {
    v2ContextGroupCount: 0,
    v3ContextGroupCount: 0,
    exactContextPairCount: 0,
    v2RowsWithoutExactContextPairCount: 0,
    v3ContextGroupsWithoutV2Count: 0,
    duplicateV2ContextGroupCount: 0,
    duplicateV3ContextGroupCount: 0,
    v2ValuePresenceCount: 0,
    v3ValuePresenceCount: 0,
    v2DateTimeValueUTCPresenceCount: 0,
    exactV2ValueToV3ValueMatchCount: 0,
  };
  const mappedSourcesWithPairs = new Set<string>();
  const sourceStatuses = new Map<string, Set<string>>();
  const repeatTotals = {
    totalAssociationCount: 0,
    mappedSourceAssociationCount: 0,
    unmappedSourceAssociationCount: 0,
    sourceRepeatSequenceNumberPresentCount: 0,
    associatedRepeatSequenceNumberPresentCount: 0,
    bothRepeatSequenceNumbersPresentCount: 0,
    equalRepeatSequenceNumberCount: 0,
    differentRepeatSequenceNumberCount: 0,
  };
  const repeatSourceTotals = new Map<
    string,
    RepeatAggregate['mappedSourceCoverage'][number]
  >();
  let fullyCoveredReportCount = 0;
  let totalObservationCount = 0;

  for (const report of reports) {
    totalObservationCount += report.totalObservationCount;
    if (report.fullyCovered) fullyCoveredReportCount += 1;
    for (const source of report.sourceCoverage) {
      const aggregate = sourceTotals.get(source.sourceKey)!;
      aggregate.observationCount += source.observationCount;
      if (source.observationCount > 0) aggregate.reportPresenceCount += 1;
    }
    addNumericRecord(exactTotals, report.exactContext);
    report.mappedSourcesWithPairs.forEach((sourceKey) =>
      mappedSourcesWithPairs.add(sourceKey),
    );
    for (const source of report.sourceVerificationStatuses) {
      const statuses = sourceStatuses.get(source.sourceKey) ?? new Set<string>();
      source.statuses.forEach((status) => statuses.add(status));
      sourceStatuses.set(source.sourceKey, statuses);
    }
    const { mappedSourceCoverage, ...repeatCounts } = report.repeat;
    addNumericRecord(repeatTotals, repeatCounts);
    for (const source of mappedSourceCoverage) {
      const aggregate = repeatSourceTotals.get(source.sourceKey) ?? {
        sourceKey: source.sourceKey,
        associationCount: 0,
        sourceRepeatSequenceNumberPresentCount: 0,
        associatedRepeatSequenceNumberPresentCount: 0,
        equalRepeatSequenceNumberCount: 0,
        differentRepeatSequenceNumberCount: 0,
      };
      for (const key of [
        'associationCount',
        'sourceRepeatSequenceNumberPresentCount',
        'associatedRepeatSequenceNumberPresentCount',
        'equalRepeatSequenceNumberCount',
        'differentRepeatSequenceNumberCount',
      ] as const) {
        aggregate[key] += source[key];
      }
      repeatSourceTotals.set(source.sourceKey, aggregate);
    }
  }

  const sources = [...sourceTotals.values()].sort((left, right) =>
    left.sourceKey.localeCompare(right.sourceKey),
  );
  const zeroCountSourceKeys = sources
    .filter((source) => source.observationCount === 0)
    .map((source) => source.sourceKey);
  const mappedSourceStatusEvidence = [...sourceStatuses.entries()]
    .map(([sourceKey, statuses]) => ({
      sourceKey,
      statuses: [...statuses].sort(),
    }))
    .filter((entry) => entry.statuses.length > 0)
    .sort((left, right) => left.sourceKey.localeCompare(right.sourceKey));
  const observedStatuses = sortedUnique(
    mappedSourceStatusEvidence.flatMap((entry) => entry.statuses),
  );
  const verifiedMappedSourceKeys = mappedSourceStatusEvidence
    .filter((entry) => entry.statuses.includes('VERIFIED'))
    .map((entry) => entry.sourceKey);
  const comparableV2V3ValuePairCount = Math.min(
    exactTotals.v2ValuePresenceCount,
    exactTotals.v3ValuePresenceCount,
  );
  const potentialValueMismatchCount =
    comparableV2V3ValuePairCount -
    exactTotals.exactV2ValueToV3ValueMatchCount;
  const nonComparableContextPairCount =
    exactTotals.exactContextPairCount - comparableV2V3ValuePairCount;
  if (potentialValueMismatchCount < 0 || nonComparableContextPairCount < 0) {
    invalid('AGGREGATE_EXACT_VALUE_COUNTS');
  }

  const coverageSufficient = zeroCountSourceKeys.length === 0;
  const verificationSufficient =
    verifiedMappedSourceKeys.length > 0 &&
    observedStatuses.includes('NEVER_VERIFIED') &&
    observedStatuses.includes('VERIFIED') &&
    exactTotals.v2RowsWithoutExactContextPairCount === 0 &&
    exactTotals.v3ContextGroupsWithoutV2Count === 0;
  if (
    resolvedBlockers.includes('C1_ZERO_COUNT_SOURCE_COVERAGE_REVIEW_REQUIRED') &&
    !coverageSufficient
  ) {
    invalid('EVIDENCE_COVERAGE_INSUFFICIENT');
  }
  if (
    resolvedBlockers.includes('C1_VERIFICATION_BEHAVIOUR_PROBE_REQUIRED') &&
    !verificationSufficient
  ) {
    invalid('EVIDENCE_VERIFICATION_INSUFFICIENT');
  }

  const reportDigests = reports.map((report) => report.digest).sort();
  const eventFilterEvidence = firstFilters.map((filter) => ({
    filter,
    supportedReportCount: reports.length,
  }));
  return {
    schemaVersion: 2,
    evidenceId: options.evidenceId,
    sourceReportVersion: 2,
    generatedAt: options.generatedAt,
    overall: 'PASS',
    sourceMappingVersion: options.sourceMapping.mappingVersion,
    sourceMappingFingerprint: options.sourceMappingFingerprint,
    reportSetEvidence: {
      inputDocumentCount: documents.length,
      parsedReportCount: parsed.length,
      uniqueReportCount: reports.length,
      duplicateReportCount: parsed.length - reports.length,
      reportSetFingerprint: sha256(reportDigests.join('\n')),
      firstGeneratedAt: reports[0].generatedAt,
      lastGeneratedAt: reports.at(-1)!.generatedAt,
    },
    studyVersionEvidence: {
      expected: [...options.sourceMapping.studyVersions],
      observed: sortedUnique(reports.map((report) => report.studyVersion)),
      allMatchExpected: true,
    },
    eventFilterEvidence: {
      allSupported: true,
      filters: eventFilterEvidence,
    },
    sourceCoverageEvidence: {
      configuredSourceCount: sources.length,
      observedSourceCount: sources.length - zeroCountSourceKeys.length,
      zeroCountSourceCount: zeroCountSourceKeys.length,
      zeroCountSourceKeys,
      fullyCoveredReportCount,
      totalObservationCount,
      sources,
      sufficientForTechnicalContract: coverageSufficient,
    },
    exactContextEvidence: {
      mappedSourceCountWithPairs: mappedSourcesWithPairs.size,
      ...exactTotals,
      comparableV2V3ValuePairCount,
      potentialValueMismatchCount,
      nonComparableContextPairCount,
    },
    verificationEvidence: {
      observedStatuses,
      mappedSourceStatusEvidence,
      verifiedMappedSourceKeys,
      sufficientForTechnicalContract: verificationSufficient,
    },
    repeatAssociationEvidence: {
      ...repeatTotals,
      mappedSourceCoverage: [...repeatSourceTotals.values()].sort((left, right) =>
        left.sourceKey.localeCompare(right.sourceKey),
      ),
      sufficientForBusinessRuleApproval: false,
    },
    decisions: {
      resolvedBlockers,
      successorMappingVersion: options.successorMapping.mappingVersion,
      successorMappingFingerprint: options.successorMappingFingerprint,
      successorStatus: 'DRAFT',
      successorActivationBlockers: [...options.successorMapping.activationBlockers],
    },
  };
}
