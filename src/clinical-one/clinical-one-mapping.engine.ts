import { ValueType } from '@prisma/client';
import {
  ClinicalOneContractError,
  ClinicalOneConfigError,
} from './clinical-one.errors';
import {
  ClinicalOneFieldMapping,
  ClinicalOneMappingDocument,
  ClinicalOneMappingSource,
  ClinicalOneMappingValueSource,
  ClinicalOneRepeatTakeRule,
} from './clinical-one-mapping.types';
import {
  ClinicalOneSnapshotObservationInput,
  ClinicalOneSubjectSnapshotInput,
} from './clinical-one-sync.types';
import {
  ClinicalOneFormAssociation,
  ClinicalOneItem,
  ClinicalOneSubjectIdentity,
  ClinicalOneVisitDataElement,
} from './clinical-one.types';

const REMOVED_OPERATIONS = new Set(['CLEARED', 'DELETED', 'REMOVED']);
const TRUE_VALUES = new Set(['1', 'true', 'y', 'yes']);
const FALSE_VALUES = new Set(['0', 'false', 'n', 'no']);

export interface ClinicalOneMappingInput {
  studyVersion: string;
  items: ClinicalOneItem[];
  associationDataElements: ClinicalOneVisitDataElement[];
  formAssociations: ClinicalOneFormAssociation[];
}

export interface ClinicalOneSubjectMappingInput
  extends Omit<ClinicalOneMappingInput, 'studyVersion'> {
  subject: ClinicalOneSubjectIdentity;
}

interface Candidate {
  source: ClinicalOneMappingSource;
  v2?: ClinicalOneItem;
  v3?: ClinicalOneVisitDataElement;
  groupKey: string;
  eventInstance: number | null;
  formSectionId: string | null;
  repeatFormNumber: number | null;
  repeatSequenceNumber: number | null;
}

interface SelectedValue {
  candidate: Candidate | null;
  literal?: string | boolean | number | Date;
}

function invalidContract(): never {
  throw new ClinicalOneContractError('mapped item');
}

function invalidAssociation(): never {
  throw new ClinicalOneContractError('form association');
}

function normalized(value: unknown): string {
  return value === undefined || value === null
    ? ''
    : String(value).trim().replace(/\s+/g, ' ').toLowerCase();
}

function activeOperation(value: string | null | undefined): boolean {
  return !REMOVED_OPERATIONS.has((value ?? '').trim().toUpperCase());
}

function candidateOperation(candidate: Candidate): string | null {
  return candidate.v2?.operationType ?? candidate.v3?.operationType ?? null;
}

function sourceTime(candidate: Candidate): string | null {
  return (
    candidate.v2?.transactionStart ??
    candidate.v2?.versionStart ??
    candidate.v3?.transactionStart ??
    candidate.v3?.versionStart ??
    null
  );
}

function sourceVersion(candidate: Candidate): number {
  return (
    candidate.v2?.objectVersionNumber ??
    candidate.v3?.objectVersionNumber ??
    0
  );
}

function timeValue(value: string | null): number {
  if (!value) return 0;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return invalidContract();
  return parsed.getTime();
}

function candidateOrder(left: Candidate, right: Candidate): number {
  return (
    timeValue(sourceTime(left)) - timeValue(sourceTime(right)) ||
    sourceVersion(left) - sourceVersion(right)
  );
}

function nullableNumber(value: number | null | undefined): number | null {
  return value ?? null;
}

function candidateGroupKey(
  eventInstance: number | null | undefined,
  formSectionId: string | null | undefined,
  repeatSequenceNumber: number | null | undefined,
): string {
  return [
    eventInstance ?? '',
    formSectionId ?? '',
    repeatSequenceNumber ?? '',
  ].join('|');
}

function sameV2Group(
  row: ClinicalOneItem,
  element: ClinicalOneVisitDataElement,
): boolean {
  return (
    nullableNumber(row.eventInstanceNum) ===
      nullableNumber(element.eventInstanceNum) &&
    (row.formSectionId ?? null) === (element.formSectionId ?? null) &&
    nullableNumber(row.repeatSequenceNumber) ===
      nullableNumber(element.repeatSequenceNumber)
  );
}

function sourceMatchesV2(
  source: ClinicalOneMappingSource,
  row: ClinicalOneItem,
): boolean {
  return (
    row.itemId === source.itemId &&
    row.eventId === source.visitId &&
    row.formId === source.formId
  );
}

function sourceMatchesV3(
  source: ClinicalOneMappingSource,
  row: ClinicalOneVisitDataElement,
): boolean {
  return (
    row.itemId === source.itemId &&
    row.eventId === source.visitId &&
    row.formId === source.formId
  );
}

function buildCandidate(
  source: ClinicalOneMappingSource,
  v2?: ClinicalOneItem,
  v3?: ClinicalOneVisitDataElement,
): Candidate {
  const eventInstance = nullableNumber(
    v2?.eventInstanceNum ?? v3?.eventInstanceNum,
  );
  const formSectionId = v2?.formSectionId ?? v3?.formSectionId ?? null;
  const repeatSequenceNumber = nullableNumber(
    v2?.repeatSequenceNumber ?? v3?.repeatSequenceNumber,
  );
  return {
    source,
    v2,
    v3,
    groupKey: candidateGroupKey(
      eventInstance,
      formSectionId,
      repeatSequenceNumber,
    ),
    eventInstance,
    formSectionId,
    repeatFormNumber: nullableNumber(v3?.repeatFormNumber),
    repeatSequenceNumber,
  };
}

function candidatesForSource(
  source: ClinicalOneMappingSource,
  input: ClinicalOneMappingInput,
): Candidate[] {
  const v2Rows = input.items.filter((row) => sourceMatchesV2(source, row));
  const v3Rows = input.associationDataElements.filter((row) =>
    sourceMatchesV3(source, row),
  );
  const candidates = v2Rows.map((v2) => {
    const matchingV3 = v3Rows
      .filter((v3) => sameV2Group(v2, v3))
      .sort((left, right) => {
        const leftVersion = left.objectVersionNumber ?? 0;
        const rightVersion = right.objectVersionNumber ?? 0;
        return leftVersion - rightVersion;
      })
      .at(-1);
    return buildCandidate(source, v2, matchingV3);
  });
  const representedGroups = new Set(candidates.map((candidate) => candidate.groupKey));
  const v3ByGroup = new Map<string, Candidate[]>();
  for (const v3 of v3Rows) {
    const candidate = buildCandidate(source, undefined, v3);
    const rows = v3ByGroup.get(candidate.groupKey) ?? [];
    rows.push(candidate);
    v3ByGroup.set(candidate.groupKey, rows);
  }
  for (const [groupKey, rows] of v3ByGroup) {
    if (representedGroups.has(groupKey)) continue;
    candidates.push([...rows].sort(candidateOrder).at(-1)!);
    representedGroups.add(groupKey);
  }
  return candidates;
}

function assertKnownItemLocations(
  mapping: ClinicalOneMappingDocument,
  input: ClinicalOneMappingInput,
): void {
  const sourcesByItem = new Map<string, ClinicalOneMappingSource[]>();
  for (const source of mapping.sources) {
    const sources = sourcesByItem.get(source.itemId) ?? [];
    sources.push(source);
    sourcesByItem.set(source.itemId, sources);
  }
  for (const row of input.items) {
    const sources = sourcesByItem.get(row.itemId);
    if (
      sources &&
      !sources.some((source) => sourceMatchesV2(source, row))
    ) {
      invalidContract();
    }
  }
  for (const row of input.associationDataElements) {
    const sources = sourcesByItem.get(row.itemId);
    if (
      sources &&
      !sources.some((source) => sourceMatchesV3(source, row))
    ) {
      invalidContract();
    }
  }
}

function associationMatchesSource(
  source: ClinicalOneMappingSource,
  association: ClinicalOneFormAssociation,
): boolean {
  return (
    association.srcEventId === source.visitId &&
    association.srcFormId === source.formId &&
    association.srcItemId === source.itemId
  );
}

function applyRepeatAssociationRule(
  mapping: ClinicalOneMappingDocument,
  input: ClinicalOneMappingInput,
  candidates: Map<string, Candidate[]>,
): void {
  const rule = mapping.repeatAssociationRule;
  if (!rule) return;
  const source = mapping.sources.find(
    (entry) => entry.sourceKey === rule.associationSourceKey,
  );
  if (!source) invalidAssociation();

  const sourceSequenceNumbers = new Set<number>();
  for (const association of input.formAssociations.filter((entry) =>
    associationMatchesSource(source, entry),
  )) {
    if (
      (association.srcStudyVersion !== undefined &&
        association.srcStudyVersion !== null &&
        association.srcStudyVersion !== input.studyVersion) ||
      !Number.isSafeInteger(association.srcRepeatSequenceNumber) ||
      (association.srcRepeatSequenceNumber as number) < 1
    ) {
      invalidAssociation();
    }
    sourceSequenceNumbers.add(association.srcRepeatSequenceNumber as number);
  }

  const sourceCandidates = candidates.get(source.sourceKey) ?? [];
  if (
    sourceCandidates.some(
      (candidate) =>
        candidate.repeatSequenceNumber === null ||
        !Number.isSafeInteger(candidate.repeatSequenceNumber) ||
        candidate.repeatSequenceNumber < 1,
    )
  ) {
    invalidAssociation();
  }
  candidates.set(
    source.sourceKey,
    sourceCandidates.filter((candidate) =>
      sourceSequenceNumbers.has(candidate.repeatSequenceNumber!),
    ),
  );
}

function selectCandidate(
  candidates: Candidate[],
  take: 'EARLIEST' | 'LATEST',
  operationTypes?: string[],
): Candidate | null {
  const allowedOperations = operationTypes
    ? new Set(operationTypes.map((entry) => entry.toUpperCase()))
    : null;
  const filtered = candidates.filter((candidate) => {
    if (!allowedOperations) return true;
    return allowedOperations.has((candidateOperation(candidate) ?? '').toUpperCase());
  });
  if (filtered.length === 0) return null;
  const sorted = [...filtered].sort(candidateOrder);
  return take === 'EARLIEST' ? sorted[0] : sorted.at(-1)!;
}

function repeatOrder(left: Candidate, right: Candidate): number {
  const number = (value: number | null) => value ?? Number.MAX_SAFE_INTEGER;
  return (
    number(left.eventInstance) - number(right.eventInstance) ||
    number(left.repeatFormNumber) - number(right.repeatFormNumber) ||
    number(left.repeatSequenceNumber) - number(right.repeatSequenceNumber) ||
    (left.formSectionId ?? '').localeCompare(right.formSectionId ?? '') ||
    candidateOrder(left, right)
  );
}

function rawValue(
  candidate: Candidate,
  valueSource: ClinicalOneMappingValueSource,
): unknown {
  if (!activeOperation(candidateOperation(candidate))) return undefined;
  if (valueSource === 'V2_VALUE') return candidate.v2?.value;
  if (valueSource === 'V2_DATE_TIME_UTC') {
    return candidate.v2?.dateTimeValueUTC;
  }
  if (valueSource === 'V2_NUMBER') {
    return candidate.v2?.numValue ?? candidate.v2?.floatValue;
  }
  if (valueSource === 'V2_TRANSACTION_START') {
    return candidate.v2?.transactionStart;
  }
  if (valueSource === 'V3_VERIFIED_STATUS') {
    return candidate.v3?.verifiedStatus;
  }
  if (valueSource === 'PRESENCE') {
    const possibleValues = [
      candidate.v2?.value,
      candidate.v2?.dateTimeValueUTC,
      candidate.v2?.numValue,
      candidate.v2?.floatValue,
      candidate.v3?.itemR,
      candidate.v3?.itemF,
      candidate.v3?.itemD,
      candidate.v3?.value,
    ];
    return possibleValues.some(
      (value) => value !== null && value !== undefined && normalized(value) !== '',
    )
      ? true
      : undefined;
  }
  return undefined;
}

function candidateMatchesValues(
  candidate: Candidate,
  acceptedValues: string[],
): boolean {
  const accepted = new Set(acceptedValues.map(normalized));
  return accepted.has(normalized(rawValue(candidate, 'V2_VALUE')));
}

function matchingRepeatGroup(
  candidates: Map<string, Candidate[]>,
  selectorSourceKey: string,
  acceptedValues: string[],
  take: ClinicalOneRepeatTakeRule,
): string | null {
  const selectorsByGroup = new Map<string, Candidate[]>();
  for (const candidate of candidates.get(selectorSourceKey) ?? []) {
    const rows = selectorsByGroup.get(candidate.groupKey) ?? [];
    rows.push(candidate);
    selectorsByGroup.set(candidate.groupKey, rows);
  }
  const matches = [...selectorsByGroup.values()]
    .map((rows) => selectCandidate(rows, 'LATEST'))
    .filter(
      (candidate): candidate is Candidate =>
        Boolean(candidate) && candidateMatchesValues(candidate!, acceptedValues),
    )
    .sort(repeatOrder);
  if (matches.length === 0) return null;
  return take === 'EARLIEST_REPEAT'
    ? matches[0].groupKey
    : matches.at(-1)!.groupKey;
}

function candidateInGroup(
  candidates: Map<string, Candidate[]>,
  sourceKey: string,
  groupKey: string,
): Candidate | null {
  return selectCandidate(
    (candidates.get(sourceKey) ?? []).filter(
      (candidate) => candidate.groupKey === groupKey,
    ),
    'LATEST',
  );
}

function selectFieldValue(
  field: ClinicalOneFieldMapping,
  candidates: Map<string, Candidate[]>,
): SelectedValue | null {
  const strategy = field.strategy;
  if (strategy.kind === 'DIRECT') {
    const candidate = selectCandidate(
      candidates.get(strategy.sourceKey) ?? [],
      strategy.take,
      strategy.operationTypes,
    );
    return candidate ? { candidate } : null;
  }
  if (strategy.kind === 'REPEAT_MATCH') {
    const groupKey = matchingRepeatGroup(
      candidates,
      strategy.selectorSourceKey,
      strategy.acceptedValues,
      strategy.take,
    );
    if (!groupKey) return null;
    const candidate = candidateInGroup(candidates, strategy.sourceKey, groupKey);
    return candidate ? { candidate } : null;
  }
  if (strategy.kind === 'COHORT_CONFIRMATION') {
    const groupKey = matchingRepeatGroup(
      candidates,
      strategy.selectorSourceKey,
      strategy.selectorAcceptedValues,
      strategy.take,
    );
    if (!groupKey) return null;
    const decision = candidateInGroup(
      candidates,
      strategy.decisionSourceKey,
      groupKey,
    );
    const decisionValue = normalized(
      decision ? rawValue(decision, 'V2_VALUE') : undefined,
    );
    if (TRUE_VALUES.has(decisionValue)) {
      if (
        strategy.valueSource === 'V3_VERIFIED_STATUS' &&
        strategy.unchangedValue
      ) {
        return { candidate: decision, literal: strategy.unchangedValue };
      }
      const candidate = candidateInGroup(
        candidates,
        strategy.registrationCohortSourceKey,
        groupKey,
      );
      return candidate ? { candidate } : null;
    }
    if (FALSE_VALUES.has(decisionValue)) {
      const candidate = candidateInGroup(
        candidates,
        strategy.updatedCohortSourceKey,
        groupKey,
      );
      return candidate ? { candidate } : null;
    }
    return null;
  }
  return null;
}

function mappedRawValue(
  field: ClinicalOneFieldMapping,
  selected: SelectedValue,
): unknown {
  if (selected.literal !== undefined) return selected.literal;
  if (!selected.candidate || field.strategy.kind === 'EVENT_PRESENT') {
    return undefined;
  }
  return rawValue(selected.candidate, field.strategy.valueSource);
}

function mappedDate(value: unknown): Date {
  if (
    typeof value !== 'string' ||
    !/(?:Z|[+-]\d{2}:\d{2})$/i.test(value)
  ) {
    return invalidContract();
  }
  const result = new Date(value);
  if (Number.isNaN(result.getTime())) return invalidContract();
  return result;
}

function mappedBoolean(value: unknown): boolean {
  if (typeof value === 'boolean') return value;
  const token = normalized(value);
  if (TRUE_VALUES.has(token)) return true;
  if (FALSE_VALUES.has(token)) return false;
  return invalidContract();
}

function mappedText(value: unknown): string {
  if (typeof value !== 'string') return invalidContract();
  const result = value.trim();
  if (result.length === 0 || Buffer.byteLength(result, 'utf8') > 4_000) {
    return invalidContract();
  }
  return result;
}

function mappedNumber(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return invalidContract();
  }
  return value;
}

function optionalSourceDate(candidate: Candidate | null): Date | null {
  if (!candidate) return null;
  const value = sourceTime(candidate);
  if (!value) return null;
  const result = new Date(value);
  if (Number.isNaN(result.getTime())) return invalidContract();
  return result;
}

function observation(
  field: ClinicalOneFieldMapping,
  selected: SelectedValue,
): ClinicalOneSnapshotObservationInput | null {
  const value = mappedRawValue(field, selected);
  if (value === undefined || value === null || normalized(value) === '') return null;
  const candidate = selected.candidate;
  const base: ClinicalOneSnapshotObservationInput = {
    fieldKey: field.fieldKey,
    sourceEventId: candidate?.source.visitId ?? null,
    sourceEventInstance: candidate?.eventInstance ?? null,
    sourceFormId: candidate?.source.formId ?? null,
    sourceFormSectionId: candidate?.formSectionId ?? null,
    sourceItemId: candidate?.source.itemId ?? null,
    repeatFormNumber: candidate?.repeatFormNumber ?? null,
    repeatSequenceNumber: candidate?.repeatSequenceNumber ?? null,
    valueType: field.valueType,
    isPresent: true,
    privacyTransform: field.privacyTransform,
    verifiedStatus: candidate?.v3?.verifiedStatus ?? null,
    operationType: candidate ? candidateOperation(candidate) : null,
    sourceUpdatedAt: optionalSourceDate(candidate),
  };
  if (field.valueType === ValueType.DATE) {
    base.valueDate = value instanceof Date ? value : mappedDate(value);
  } else if (field.valueType === ValueType.NUMBER) {
    base.valueNumber = mappedNumber(value);
  } else if (field.valueType === ValueType.BOOLEAN) {
    base.valueBoolean = mappedBoolean(value);
  } else if (
    field.valueType === ValueType.TEXT ||
    field.valueType === ValueType.STATUS
  ) {
    base.valueText = mappedText(value);
  } else {
    return invalidContract();
  }
  return base;
}

function eventObservation(
  field: ClinicalOneFieldMapping,
  input: ClinicalOneMappingInput,
): ClinicalOneSnapshotObservationInput {
  if (field.strategy.kind !== 'EVENT_PRESENT') return invalidContract();
  const visitId = field.strategy.visitId;
  const matchingRows = [
    ...input.items.filter((row) => row.eventId === visitId),
    ...input.associationDataElements.filter(
      (row) => row.eventId === visitId,
    ),
  ];
  const active = matchingRows.filter((row) => activeOperation(row.operationType));
  const sourceDates = active
    .map((row) => row.transactionStart ?? row.versionStart ?? null)
    .filter((value): value is string => Boolean(value))
    .map((value) => {
      const date = new Date(value);
      if (Number.isNaN(date.getTime())) return invalidContract();
      return date;
    })
    .sort((left, right) => left.getTime() - right.getTime());
  return {
    fieldKey: field.fieldKey,
    sourceEventId: visitId,
    valueType: ValueType.BOOLEAN,
    isPresent: true,
    privacyTransform: field.privacyTransform,
    valueBoolean: active.length > 0,
    sourceUpdatedAt: sourceDates.at(-1) ?? null,
  };
}

export function mapClinicalOneObservations(
  mapping: ClinicalOneMappingDocument,
  input: ClinicalOneMappingInput,
): ClinicalOneSnapshotObservationInput[] {
  if (
    !mapping.studyVersions.includes(input.studyVersion) ||
    !Array.isArray(input.items) ||
    !Array.isArray(input.associationDataElements) ||
    !Array.isArray(input.formAssociations)
  ) {
    throw new ClinicalOneConfigError(
      'Clinical One subject study version is not mapped',
    );
  }
  if (
    input.items.some((row) => row.studyVersion !== input.studyVersion) ||
    input.associationDataElements.some(
      (row) => row.studyVersion !== input.studyVersion,
    )
  ) {
    invalidContract();
  }
  assertKnownItemLocations(mapping, input);

  const candidates = new Map<string, Candidate[]>();
  for (const source of mapping.sources) {
    candidates.set(source.sourceKey, candidatesForSource(source, input));
  }
  applyRepeatAssociationRule(mapping, input, candidates);

  const observations: ClinicalOneSnapshotObservationInput[] = [];
  for (const field of mapping.fields.filter((entry) => entry.enabled)) {
    if (field.strategy.kind === 'EVENT_PRESENT') {
      observations.push(eventObservation(field, input));
      continue;
    }
    const selected = selectFieldValue(field, candidates);
    if (!selected) continue;
    const mapped = observation(field, selected);
    if (mapped) observations.push(mapped);
  }
  return observations.sort((left, right) =>
    left.fieldKey.localeCompare(right.fieldKey),
  );
}

function optionalIdentityDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return invalidContract();
  return date;
}

export function mapClinicalOneSubjectSnapshot(
  mapping: ClinicalOneMappingDocument,
  input: ClinicalOneSubjectMappingInput,
): ClinicalOneSubjectSnapshotInput {
  return {
    c1SubjectId: input.subject.id,
    subjectNumber: input.subject.subjectNumber,
    screeningNumber: input.subject.screeningNumber ?? null,
    c1SiteId: input.subject.siteId ?? null,
    studyVersion: input.subject.studyVersion,
    subjectState: input.subject.state,
    subjectStateDate: optionalIdentityDate(input.subject.stateDate),
    sourceUpdatedAt: optionalIdentityDate(input.subject.sourceTimeStamp),
    observations: mapClinicalOneObservations(mapping, {
      studyVersion: input.subject.studyVersion,
      items: input.items,
      associationDataElements: input.associationDataElements,
      formAssociations: input.formAssociations,
    }),
  };
}
