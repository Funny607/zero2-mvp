import { createHash } from 'crypto';
import { readFile } from 'fs/promises';
import { dirname, resolve } from 'path';
import {
  ClinicalOnePrivacyTransform,
  ValueType,
} from '@prisma/client';
import { ClinicalOneConfigError } from './clinical-one.errors';
import {
  CLINICAL_ONE_FETCH_STRATEGIES,
  CLINICAL_ONE_MAPPING_STATUSES,
  CLINICAL_ONE_MAPPING_TAKE_RULES,
  CLINICAL_ONE_MISSING_SOURCE_SEQUENCE_POLICIES,
  CLINICAL_ONE_REPEAT_ASSOCIATION_SEQUENCE_SOURCES,
  CLINICAL_ONE_REPEAT_TAKE_RULES,
  CLINICAL_ONE_VALUE_SOURCES,
  CLINICAL_ONE_VERIFICATION_RULES,
  ClinicalOneCohortConfirmationMappingStrategy,
  ClinicalOneDirectMappingStrategy,
  ClinicalOneFieldMapping,
  ClinicalOneFieldMappingStrategy,
  ClinicalOneMappingDocument,
  ClinicalOneMappingSource,
  ClinicalOneRepeatAssociationRule,
  ClinicalOneRepeatMatchMappingStrategy,
} from './clinical-one-mapping.types';
import { CLINICAL_ONE_MODES } from './clinical-one.types';
import {
  clinicalOneSensitiveObservationValueType,
  isClinicalOneSensitiveObservationKey,
} from './clinical-one-sensitive-source-fields';

const ORACLE_ID_PATTERN = /^[A-F0-9]{32}$/;
const KEY_PATTERN = /^[a-z0-9][a-z0-9_.-]{0,127}$/;
const MAPPING_VERSION_PATTERN = /^[A-Za-z0-9._:-]{1,200}$/;
const STUDY_VERSION_PATTERN = /^[A-Za-z0-9._-]{1,100}$/;
const BLOCKER_PATTERN = /^[A-Z0-9_]{1,100}$/;
const OPERATION_TYPE_PATTERN = /^[A-Z0-9_]{1,100}$/;
const MAX_MAPPING_BYTES = 1_000_000;
const MAX_SOURCES = 500;
const MAX_FIELDS = 500;
const PRIVACY_REQUIRED_TOKENS = [
  'oncologist',
  'email',
  'postcode',
  'patient_state',
];
const FORBIDDEN_FIELD_TOKENS = ['date_of_birth', 'dob', 'gender'];

type JsonRecord = Record<string, unknown>;

function invalid(code: string): never {
  throw new ClinicalOneConfigError(
    `Clinical One mapping document is invalid (${code})`,
  );
}

function record(value: unknown, code: string): JsonRecord {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return invalid(code);
  }
  return value as JsonRecord;
}

function exactKeys(
  source: JsonRecord,
  required: readonly string[],
  optional: readonly string[] = [],
  code: string,
): void {
  const allowed = new Set([...required, ...optional]);
  if (
    required.some((key) => !(key in source)) ||
    Object.keys(source).some((key) => !allowed.has(key))
  ) {
    invalid(code);
  }
}

function requiredString(
  source: JsonRecord,
  key: string,
  code: string,
  maximum = 500,
): string {
  const value = source[key];
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    Buffer.byteLength(value, 'utf8') > maximum
  ) {
    return invalid(code);
  }
  return value;
}

function optionalString(
  source: JsonRecord,
  key: string,
  code: string,
  maximum = 500,
): string | undefined {
  if (source[key] === undefined) return undefined;
  return requiredString(source, key, code, maximum);
}

function requiredBoolean(
  source: JsonRecord,
  key: string,
  code: string,
): boolean {
  if (typeof source[key] !== 'boolean') return invalid(code);
  return source[key] as boolean;
}

function requiredStringArray(
  source: JsonRecord,
  key: string,
  code: string,
  maximumItems = 100,
): string[] {
  const value = source[key];
  if (
    !Array.isArray(value) ||
    value.length === 0 ||
    value.length > maximumItems ||
    value.some(
      (entry) =>
        typeof entry !== 'string' ||
        entry.length === 0 ||
        Buffer.byteLength(entry, 'utf8') > 500,
    )
  ) {
    return invalid(code);
  }
  const result = value as string[];
  if (new Set(result).size !== result.length) return invalid(code);
  return result;
}

function optionalStringArray(
  source: JsonRecord,
  key: string,
  code: string,
): string[] | undefined {
  if (source[key] === undefined) return undefined;
  return requiredStringArray(source, key, code);
}

function member<T extends string>(
  value: unknown,
  values: readonly T[],
  code: string,
): T {
  if (typeof value !== 'string' || !values.includes(value as T)) {
    return invalid(code);
  }
  return value as T;
}

function oracleId(source: JsonRecord, key: string, code: string): string {
  const value = requiredString(source, key, code, 32);
  if (!ORACLE_ID_PATTERN.test(value)) return invalid(code);
  return value;
}

function parseSource(value: unknown): ClinicalOneMappingSource {
  const source = record(value, 'SOURCE_OBJECT');
  exactKeys(
    source,
    [
      'sourceKey',
      'visitId',
      'visitTitle',
      'formId',
      'formTitle',
      'itemId',
      'itemRefName',
      'questionLabel',
      'questionType',
      'fetchStrategy',
    ],
    [],
    'SOURCE_KEYS',
  );
  const sourceKey = requiredString(source, 'sourceKey', 'SOURCE_KEY', 128);
  if (!KEY_PATTERN.test(sourceKey)) invalid('SOURCE_KEY');
  return {
    sourceKey,
    visitId: oracleId(source, 'visitId', 'SOURCE_VISIT_ID'),
    visitTitle: requiredString(source, 'visitTitle', 'SOURCE_VISIT_TITLE'),
    formId: oracleId(source, 'formId', 'SOURCE_FORM_ID'),
    formTitle: requiredString(source, 'formTitle', 'SOURCE_FORM_TITLE'),
    itemId: oracleId(source, 'itemId', 'SOURCE_ITEM_ID'),
    itemRefName: requiredString(
      source,
      'itemRefName',
      'SOURCE_ITEM_REF_NAME',
      100,
    ),
    questionLabel: requiredString(
      source,
      'questionLabel',
      'SOURCE_QUESTION_LABEL',
    ),
    questionType: requiredString(
      source,
      'questionType',
      'SOURCE_QUESTION_TYPE',
      100,
    ).toLowerCase(),
    fetchStrategy: member(
      source.fetchStrategy,
      CLINICAL_ONE_FETCH_STRATEGIES,
      'SOURCE_FETCH_STRATEGY',
    ),
  };
}

function parseDirectStrategy(
  source: JsonRecord,
): ClinicalOneDirectMappingStrategy {
  exactKeys(
    source,
    ['kind', 'sourceKey', 'valueSource', 'take'],
    ['operationTypes'],
    'DIRECT_STRATEGY_KEYS',
  );
  const sourceKey = requiredString(source, 'sourceKey', 'DIRECT_SOURCE_KEY', 128);
  if (!KEY_PATTERN.test(sourceKey)) invalid('DIRECT_SOURCE_KEY');
  const operationTypes = optionalStringArray(
    source,
    'operationTypes',
    'DIRECT_OPERATION_TYPES',
  );
  if (
    operationTypes?.some(
      (operationType) => !OPERATION_TYPE_PATTERN.test(operationType),
    )
  ) {
    invalid('DIRECT_OPERATION_TYPES');
  }
  return {
    kind: 'DIRECT',
    sourceKey,
    valueSource: member(
      source.valueSource,
      CLINICAL_ONE_VALUE_SOURCES,
      'DIRECT_VALUE_SOURCE',
    ),
    take: member(
      source.take,
      CLINICAL_ONE_MAPPING_TAKE_RULES,
      'DIRECT_TAKE',
    ),
    ...(operationTypes ? { operationTypes } : {}),
  };
}

function parseRepeatStrategy(
  source: JsonRecord,
): ClinicalOneRepeatMatchMappingStrategy {
  exactKeys(
    source,
    [
      'kind',
      'sourceKey',
      'valueSource',
      'selectorSourceKey',
      'acceptedValues',
      'take',
    ],
    [],
    'REPEAT_STRATEGY_KEYS',
  );
  const sourceKey = requiredString(source, 'sourceKey', 'REPEAT_SOURCE_KEY', 128);
  const selectorSourceKey = requiredString(
    source,
    'selectorSourceKey',
    'REPEAT_SELECTOR_SOURCE_KEY',
    128,
  );
  if (!KEY_PATTERN.test(sourceKey) || !KEY_PATTERN.test(selectorSourceKey)) {
    invalid('REPEAT_SOURCE_KEY');
  }
  return {
    kind: 'REPEAT_MATCH',
    sourceKey,
    valueSource: member(
      source.valueSource,
      CLINICAL_ONE_VALUE_SOURCES,
      'REPEAT_VALUE_SOURCE',
    ),
    selectorSourceKey,
    acceptedValues: requiredStringArray(
      source,
      'acceptedValues',
      'REPEAT_ACCEPTED_VALUES',
    ),
    take: member(
      source.take,
      CLINICAL_ONE_REPEAT_TAKE_RULES,
      'REPEAT_TAKE',
    ),
  };
}

function parseCohortStrategy(
  source: JsonRecord,
): ClinicalOneCohortConfirmationMappingStrategy {
  exactKeys(
    source,
    [
      'kind',
      'selectorSourceKey',
      'selectorAcceptedValues',
      'registrationCohortSourceKey',
      'decisionSourceKey',
      'updatedCohortSourceKey',
      'valueSource',
      'take',
    ],
    ['unchangedValue'],
    'COHORT_STRATEGY_KEYS',
  );
  const result: ClinicalOneCohortConfirmationMappingStrategy = {
    kind: 'COHORT_CONFIRMATION',
    selectorSourceKey: requiredString(
      source,
      'selectorSourceKey',
      'COHORT_SELECTOR_SOURCE_KEY',
      128,
    ),
    selectorAcceptedValues: requiredStringArray(
      source,
      'selectorAcceptedValues',
      'COHORT_SELECTOR_VALUES',
    ),
    registrationCohortSourceKey: requiredString(
      source,
      'registrationCohortSourceKey',
      'COHORT_REGISTRATION_SOURCE_KEY',
      128,
    ),
    decisionSourceKey: requiredString(
      source,
      'decisionSourceKey',
      'COHORT_DECISION_SOURCE_KEY',
      128,
    ),
    updatedCohortSourceKey: requiredString(
      source,
      'updatedCohortSourceKey',
      'COHORT_UPDATED_SOURCE_KEY',
      128,
    ),
    valueSource: member(
      source.valueSource,
      ['V2_VALUE', 'V3_VERIFIED_STATUS'] as const,
      'COHORT_VALUE_SOURCE',
    ),
    take: member(
      source.take,
      CLINICAL_ONE_REPEAT_TAKE_RULES,
      'COHORT_TAKE',
    ),
    ...(source.unchangedValue === undefined
      ? {}
      : {
          unchangedValue: optionalString(
            source,
            'unchangedValue',
            'COHORT_UNCHANGED_VALUE',
            100,
          ),
        }),
  };
  for (const key of [
    result.selectorSourceKey,
    result.registrationCohortSourceKey,
    result.decisionSourceKey,
    result.updatedCohortSourceKey,
  ]) {
    if (!KEY_PATTERN.test(key)) invalid('COHORT_SOURCE_KEY');
  }
  return result;
}

function parseStrategy(value: unknown): ClinicalOneFieldMappingStrategy {
  const source = record(value, 'FIELD_STRATEGY_OBJECT');
  const kind = requiredString(source, 'kind', 'FIELD_STRATEGY_KIND', 100);
  if (kind === 'DIRECT') return parseDirectStrategy(source);
  if (kind === 'REPEAT_MATCH') return parseRepeatStrategy(source);
  if (kind === 'COHORT_CONFIRMATION') return parseCohortStrategy(source);
  if (kind === 'EVENT_PRESENT') {
    exactKeys(source, ['kind', 'visitId'], [], 'EVENT_STRATEGY_KEYS');
    return {
      kind,
      visitId: oracleId(source, 'visitId', 'EVENT_STRATEGY_VISIT_ID'),
    };
  }
  return invalid('FIELD_STRATEGY_KIND');
}

function parseField(value: unknown): ClinicalOneFieldMapping {
  const source = record(value, 'FIELD_OBJECT');
  exactKeys(
    source,
    [
      'fieldKey',
      'label',
      'valueType',
      'enabled',
      'privacyTransform',
      'verificationRule',
      'strategy',
    ],
    [],
    'FIELD_KEYS',
  );
  const fieldKey = requiredString(source, 'fieldKey', 'FIELD_KEY', 128);
  if (!KEY_PATTERN.test(fieldKey)) invalid('FIELD_KEY');
  const valueType = member(
    source.valueType,
    Object.values(ValueType),
    'FIELD_VALUE_TYPE',
  );
  if (valueType === ValueType.JSON) invalid('FIELD_VALUE_TYPE');
  return {
    fieldKey,
    label: requiredString(source, 'label', 'FIELD_LABEL'),
    valueType,
    enabled: requiredBoolean(source, 'enabled', 'FIELD_ENABLED'),
    privacyTransform: member(
      source.privacyTransform,
      Object.values(ClinicalOnePrivacyTransform),
      'FIELD_PRIVACY_TRANSFORM',
    ),
    verificationRule: member(
      source.verificationRule,
      CLINICAL_ONE_VERIFICATION_RULES,
      'FIELD_VERIFICATION_RULE',
    ),
    strategy: parseStrategy(source.strategy),
  };
}

function sourceReferences(strategy: ClinicalOneFieldMappingStrategy): string[] {
  if (strategy.kind === 'DIRECT') return [strategy.sourceKey];
  if (strategy.kind === 'REPEAT_MATCH') {
    return [strategy.sourceKey, strategy.selectorSourceKey];
  }
  if (strategy.kind === 'COHORT_CONFIRMATION') {
    return [
      strategy.selectorSourceKey,
      strategy.registrationCohortSourceKey,
      strategy.decisionSourceKey,
      strategy.updatedCohortSourceKey,
    ];
  }
  return [];
}

function strategyValueSource(
  strategy: ClinicalOneFieldMappingStrategy,
): string | null {
  if (strategy.kind === 'EVENT_PRESENT') return null;
  return strategy.valueSource;
}

function validateField(
  field: ClinicalOneFieldMapping,
  sources: Map<string, ClinicalOneMappingSource>,
): void {
  const normalizedKey = field.fieldKey.toLowerCase();
  const sensitiveValueType = clinicalOneSensitiveObservationValueType(
    field.fieldKey,
  );
  if (
    normalizedKey.startsWith('sensitive_') &&
    !isClinicalOneSensitiveObservationKey(field.fieldKey)
  ) {
    invalid('FIELD_SENSITIVE_ALLOWLIST');
  }
  if (
    FORBIDDEN_FIELD_TOKENS.some((token) => normalizedKey.includes(token)) &&
    !isClinicalOneSensitiveObservationKey(field.fieldKey)
  ) {
    invalid('FIELD_PRIVACY_FORBIDDEN');
  }
  if (
    PRIVACY_REQUIRED_TOKENS.some((token) => normalizedKey.includes(token)) &&
    field.privacyTransform !== ClinicalOnePrivacyTransform.PRESENT_BOOLEAN &&
    !isClinicalOneSensitiveObservationKey(field.fieldKey)
  ) {
    invalid('FIELD_PRIVACY_REQUIRED');
  }
  if (
    sensitiveValueType &&
    (field.valueType !== sensitiveValueType ||
      field.privacyTransform !== ClinicalOnePrivacyTransform.NONE)
  ) {
    invalid('FIELD_SENSITIVE_ALLOWLIST');
  }
  for (const sourceKey of sourceReferences(field.strategy)) {
    if (!sources.has(sourceKey)) invalid('FIELD_SOURCE_REFERENCE');
  }

  const valueSource = strategyValueSource(field.strategy);
  if (
    valueSource === 'PRESENCE' &&
    (field.valueType !== ValueType.BOOLEAN ||
      field.privacyTransform !== ClinicalOnePrivacyTransform.PRESENT_BOOLEAN)
  ) {
    invalid('FIELD_PRESENCE_TYPE');
  }
  if (
    field.privacyTransform === ClinicalOnePrivacyTransform.PRESENT_BOOLEAN &&
    valueSource !== 'PRESENCE'
  ) {
    invalid('FIELD_PRESENCE_SOURCE');
  }
  if (
    ['V2_DATE_TIME_UTC', 'V2_TRANSACTION_START'].includes(valueSource ?? '') &&
    field.valueType !== ValueType.DATE
  ) {
    invalid('FIELD_DATE_TYPE');
  }
  if (valueSource === 'V2_NUMBER' && field.valueType !== ValueType.NUMBER) {
    invalid('FIELD_NUMBER_TYPE');
  }
  if (
    valueSource === 'V3_VERIFIED_STATUS' &&
    (field.valueType !== ValueType.STATUS ||
      field.verificationRule !== 'CAPTURE_STATUS')
  ) {
    invalid('FIELD_VERIFICATION_TYPE');
  }
  if (
    valueSource !== 'V3_VERIFIED_STATUS' &&
    field.verificationRule === 'CAPTURE_STATUS'
  ) {
    invalid('FIELD_VERIFICATION_SOURCE');
  }
  if (
    field.strategy.kind === 'EVENT_PRESENT' &&
    (field.valueType !== ValueType.BOOLEAN ||
      field.privacyTransform !== ClinicalOnePrivacyTransform.NONE)
  ) {
    invalid('FIELD_EVENT_TYPE');
  }

  if (field.strategy.kind === 'REPEAT_MATCH') {
    const value = sources.get(field.strategy.sourceKey)!;
    const selector = sources.get(field.strategy.selectorSourceKey)!;
    if (value.visitId !== selector.visitId || value.formId !== selector.formId) {
      invalid('FIELD_REPEAT_SCOPE');
    }
  }
  if (field.strategy.kind === 'COHORT_CONFIRMATION') {
    const cohortSources = sourceReferences(field.strategy).map(
      (sourceKey) => sources.get(sourceKey)!,
    );
    if (
      cohortSources.some(
        (source) =>
          source.visitId !== cohortSources[0].visitId ||
          source.formId !== cohortSources[0].formId,
      )
    ) {
      invalid('FIELD_COHORT_SCOPE');
    }
    if (
      field.strategy.valueSource === 'V3_VERIFIED_STATUS' &&
      field.strategy.unchangedValue === undefined
    ) {
      invalid('FIELD_COHORT_UNCHANGED_VALUE');
    }
  }

  for (const sourceKey of sourceReferences(field.strategy)) {
    const source = sources.get(sourceKey)!;
    if (
      valueSource === 'V3_VERIFIED_STATUS' &&
      source.fetchStrategy !== 'SUBJECT_ITEMS_AND_VISIT_ASSOCIATIONS'
    ) {
      invalid('FIELD_ASSOCIATION_FETCH');
    }
  }
}

function parseRepeatAssociationRule(
  value: unknown,
): ClinicalOneRepeatAssociationRule {
  const source = record(value, 'REPEAT_ASSOCIATION_RULE_OBJECT');
  exactKeys(
    source,
    [
      'associationSourceKey',
      'sequenceSource',
      'missingSourceSequence',
      'allowAssociatedSequenceFallback',
    ],
    [],
    'REPEAT_ASSOCIATION_RULE_KEYS',
  );
  const associationSourceKey = requiredString(
    source,
    'associationSourceKey',
    'REPEAT_ASSOCIATION_SOURCE_KEY',
    128,
  );
  if (!KEY_PATTERN.test(associationSourceKey)) {
    invalid('REPEAT_ASSOCIATION_SOURCE_KEY');
  }
  const allowAssociatedSequenceFallback = requiredBoolean(
    source,
    'allowAssociatedSequenceFallback',
    'REPEAT_ASSOCIATION_FALLBACK',
  );
  if (allowAssociatedSequenceFallback) {
    invalid('REPEAT_ASSOCIATION_FALLBACK');
  }
  return {
    associationSourceKey,
    sequenceSource: member(
      source.sequenceSource,
      CLINICAL_ONE_REPEAT_ASSOCIATION_SEQUENCE_SOURCES,
      'REPEAT_ASSOCIATION_SEQUENCE_SOURCE',
    ),
    missingSourceSequence: member(
      source.missingSourceSequence,
      CLINICAL_ONE_MISSING_SOURCE_SEQUENCE_POLICIES,
      'REPEAT_ASSOCIATION_MISSING_SOURCE_SEQUENCE',
    ),
    allowAssociatedSequenceFallback: false,
  };
}

export function parseClinicalOneMappingDocument(
  value: unknown,
): ClinicalOneMappingDocument {
  const source = record(value, 'DOCUMENT_OBJECT');
  exactKeys(
    source,
    [
      'schemaVersion',
      'mappingVersion',
      'status',
      'studyId',
      'mode',
      'stage',
      'studyVersions',
      'activationBlockers',
      'sources',
      'fields',
    ],
    ['repeatAssociationRule'],
    'DOCUMENT_KEYS',
  );
  if (source.schemaVersion !== 1) invalid('SCHEMA_VERSION');
  const mappingVersion = requiredString(
    source,
    'mappingVersion',
    'MAPPING_VERSION',
    200,
  );
  if (!MAPPING_VERSION_PATTERN.test(mappingVersion)) invalid('MAPPING_VERSION');
  const status = member(
    source.status,
    CLINICAL_ONE_MAPPING_STATUSES,
    'MAPPING_STATUS',
  );
  const studyVersions = requiredStringArray(
    source,
    'studyVersions',
    'STUDY_VERSIONS',
  );
  if (
    studyVersions.some(
      (studyVersion) => !STUDY_VERSION_PATTERN.test(studyVersion),
    )
  ) {
    invalid('STUDY_VERSIONS');
  }
  const rawBlockers = source.activationBlockers;
  if (!Array.isArray(rawBlockers) || rawBlockers.length > 100) {
    invalid('ACTIVATION_BLOCKERS');
  }
  const activationBlockers = rawBlockers.map((entry) => {
    if (typeof entry !== 'string' || !BLOCKER_PATTERN.test(entry)) {
      return invalid('ACTIVATION_BLOCKERS');
    }
    return entry;
  });
  if (
    new Set(activationBlockers).size !== activationBlockers.length ||
    (status === 'DRAFT' && activationBlockers.length === 0) ||
    (status === 'PUBLISHED' && activationBlockers.length > 0)
  ) {
    invalid('ACTIVATION_BLOCKERS');
  }
  if (
    !Array.isArray(source.sources) ||
    source.sources.length === 0 ||
    source.sources.length > MAX_SOURCES ||
    !Array.isArray(source.fields) ||
    source.fields.length === 0 ||
    source.fields.length > MAX_FIELDS
  ) {
    invalid('DOCUMENT_COLLECTIONS');
  }
  const sources = source.sources.map(parseSource);
  const fields = source.fields.map(parseField);
  const sourceKeys = sources.map((entry) => entry.sourceKey);
  const sourceTuples = sources.map(
    (entry) => `${entry.visitId}|${entry.formId}|${entry.itemId}`,
  );
  const fieldKeys = fields.map((entry) => entry.fieldKey);
  if (
    new Set(sourceKeys).size !== sourceKeys.length ||
    new Set(sourceTuples).size !== sourceTuples.length ||
    new Set(fieldKeys).size !== fieldKeys.length
  ) {
    invalid('DOCUMENT_DUPLICATES');
  }
  const sourceMap = new Map(sources.map((entry) => [entry.sourceKey, entry]));
  for (const field of fields) validateField(field, sourceMap);
  const repeatAssociationRule =
    source.repeatAssociationRule === undefined
      ? undefined
      : parseRepeatAssociationRule(source.repeatAssociationRule);
  const requiresRepeatAssociationRule = fields.some(
    (field) =>
      strategyValueSource(field.strategy) === 'V3_VERIFIED_STATUS' &&
      sourceReferences(field.strategy).some(
        (sourceKey) =>
          sourceMap.get(sourceKey)?.fetchStrategy ===
          'SUBJECT_ITEMS_AND_VISIT_ASSOCIATIONS',
      ),
  );
  if (status === 'PUBLISHED' && requiresRepeatAssociationRule) {
    if (!repeatAssociationRule) {
      invalid('REPEAT_ASSOCIATION_RULE_REQUIRED');
    }
  }
  if (repeatAssociationRule) {
    const associationSource = sourceMap.get(
      repeatAssociationRule.associationSourceKey,
    );
    if (
      !associationSource ||
      associationSource.fetchStrategy !==
        'SUBJECT_ITEMS_AND_VISIT_ASSOCIATIONS' ||
      !fields.some(
        (field) =>
          strategyValueSource(field.strategy) === 'V3_VERIFIED_STATUS' &&
          sourceReferences(field.strategy).includes(
            repeatAssociationRule.associationSourceKey,
          ),
      )
    ) {
      invalid('REPEAT_ASSOCIATION_RULE_SOURCE');
    }
  }

  const visitIds = new Set(sources.map((entry) => entry.visitId));
  for (const field of fields) {
    if (field.strategy.kind !== 'EVENT_PRESENT') continue;
    const visitId = field.strategy.visitId;
    if (
      !visitIds.has(visitId) ||
      !sources.some(
        (entry) =>
          entry.visitId === visitId &&
          entry.fetchStrategy ===
            'SUBJECT_ITEMS_AND_VISIT_ASSOCIATIONS',
      )
    ) {
      invalid('FIELD_EVENT_SOURCE');
    }
  }

  return {
    schemaVersion: 1,
    mappingVersion,
    status,
    studyId: oracleId(source, 'studyId', 'STUDY_ID'),
    mode: member(source.mode, CLINICAL_ONE_MODES, 'MODE'),
    stage: requiredString(source, 'stage', 'STAGE', 100),
    studyVersions,
    activationBlockers,
    ...(repeatAssociationRule ? { repeatAssociationRule } : {}),
    sources,
    fields,
  };
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    return Object.keys(value as JsonRecord)
      .sort()
      .reduce<JsonRecord>((result, key) => {
        result[key] = canonical((value as JsonRecord)[key]);
        return result;
      }, {});
  }
  return value;
}

export function clinicalOneMappingFingerprint(
  mapping: ClinicalOneMappingDocument,
): string {
  return createHash('sha256')
    .update(JSON.stringify(canonical(mapping)), 'utf8')
    .digest('hex');
}

export function clinicalOneMappingItemIds(
  mapping: ClinicalOneMappingDocument,
): string[] {
  return [...new Set(mapping.sources.map((source) => source.itemId))].sort();
}

export function clinicalOneMappingAssociationVisitIds(
  mapping: ClinicalOneMappingDocument,
): string[] {
  return [
    ...new Set(
      mapping.sources
        .filter(
          (source) =>
            source.fetchStrategy ===
            'SUBJECT_ITEMS_AND_VISIT_ASSOCIATIONS',
        )
        .map((source) => source.visitId),
    ),
  ].sort();
}

export async function loadClinicalOneMappingFile(
  path: string,
): Promise<ClinicalOneMappingDocument> {
  return loadClinicalOneMappingFileInternal(resolve(path), new Set());
}

async function loadClinicalOneMappingFileInternal(
  path: string,
  loading: Set<string>,
): Promise<ClinicalOneMappingDocument> {
  if (loading.has(path)) invalid('DOCUMENT_EXTENSION_CYCLE');
  loading.add(path);
  const raw = await readFile(path);
  if (raw.byteLength > MAX_MAPPING_BYTES) invalid('DOCUMENT_SIZE');
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw.toString('utf8'));
  } catch {
    return invalid('DOCUMENT_JSON');
  }
  try {
    const candidate = record(parsed, 'DOCUMENT_OBJECT');
    if (!Object.prototype.hasOwnProperty.call(candidate, 'extends')) {
      return parseClinicalOneMappingDocument(candidate);
    }
    exactKeys(
      candidate,
      [
        'schemaVersion',
        'mappingVersion',
        'extends',
        'status',
        'activationBlockers',
        'sourceAdditions',
        'fieldAdditions',
      ],
      ['fieldOverrides'],
      'DOCUMENT_EXTENSION_KEYS',
    );
    if (candidate.schemaVersion !== 1) invalid('SCHEMA_VERSION');
    const mappingVersion = requiredString(
      candidate,
      'mappingVersion',
      'MAPPING_VERSION',
      200,
    );
    const baseVersion = requiredString(
      candidate,
      'extends',
      'DOCUMENT_EXTENSION_BASE',
      200,
    );
    if (
      !MAPPING_VERSION_PATTERN.test(mappingVersion) ||
      !MAPPING_VERSION_PATTERN.test(baseVersion) ||
      baseVersion === mappingVersion
    ) {
      invalid('DOCUMENT_EXTENSION_BASE');
    }
    const status = member(
      candidate.status,
      CLINICAL_ONE_MAPPING_STATUSES,
      'MAPPING_STATUS',
    );
    if (!Array.isArray(candidate.activationBlockers)) {
      invalid('ACTIVATION_BLOCKERS');
    }
    const activationBlockers = candidate.activationBlockers.map((entry) => {
      if (typeof entry !== 'string' || !BLOCKER_PATTERN.test(entry)) {
        return invalid('ACTIVATION_BLOCKERS');
      }
      return entry;
    });
    if (
      new Set(activationBlockers).size !== activationBlockers.length ||
      (status === 'DRAFT' && activationBlockers.length === 0) ||
      (status === 'PUBLISHED' && activationBlockers.length > 0)
    ) {
      invalid('ACTIVATION_BLOCKERS');
    }
    const rawFieldOverrides = candidate.fieldOverrides;
    if (
      !Array.isArray(candidate.sourceAdditions) ||
      !Array.isArray(candidate.fieldAdditions) ||
      (rawFieldOverrides !== undefined &&
        !Array.isArray(rawFieldOverrides))
    ) {
      invalid('DOCUMENT_EXTENSION_COLLECTIONS');
    }
    const sourceAdditions = candidate.sourceAdditions.map(parseSource);
    const fieldAdditions = candidate.fieldAdditions.map(parseField);
    const fieldOverrides = (
      Array.isArray(rawFieldOverrides) ? rawFieldOverrides : []
    ).map(parseField);
    const base = await loadClinicalOneMappingFileInternal(
      resolve(dirname(path), `${baseVersion}.json`),
      loading,
    );
    if (base.mappingVersion !== baseVersion) {
      invalid('DOCUMENT_EXTENSION_BASE');
    }
    const overrideKeys = fieldOverrides.map((field) => field.fieldKey);
    const baseFieldKeys = new Set(base.fields.map((field) => field.fieldKey));
    if (
      new Set(overrideKeys).size !== overrideKeys.length ||
      overrideKeys.some((fieldKey) => !baseFieldKeys.has(fieldKey))
    ) {
      invalid('DOCUMENT_EXTENSION_FIELD_OVERRIDES');
    }
    const overrideByKey = new Map(
      fieldOverrides.map((field) => [field.fieldKey, field]),
    );
    return parseClinicalOneMappingDocument({
      ...base,
      mappingVersion,
      status,
      activationBlockers,
      sources: [...base.sources, ...sourceAdditions],
      fields: [
        ...base.fields.map(
          (field) => overrideByKey.get(field.fieldKey) ?? field,
        ),
        ...fieldAdditions,
      ],
    });
  } finally {
    loading.delete(path);
  }
}

export class ClinicalOneMappingRegistry {
  private readonly mappings = new Map<
    string,
    { mapping: ClinicalOneMappingDocument; fingerprint: string }
  >();

  constructor(values: unknown[]) {
    for (const value of values) {
      const mapping = parseClinicalOneMappingDocument(value);
      if (this.mappings.has(mapping.mappingVersion)) {
        invalid('REGISTRY_DUPLICATE_VERSION');
      }
      this.mappings.set(mapping.mappingVersion, {
        mapping,
        fingerprint: clinicalOneMappingFingerprint(mapping),
      });
    }
  }

  get(mappingVersion: string): {
    mapping: ClinicalOneMappingDocument;
    fingerprint: string;
  } {
    const entry = this.mappings.get(mappingVersion);
    if (!entry) {
      throw new ClinicalOneConfigError(
        'Clinical One mapping version is not registered',
      );
    }
    return entry;
  }
}
