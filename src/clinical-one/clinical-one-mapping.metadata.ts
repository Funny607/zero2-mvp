import { parse } from 'csv-parse/sync';
import { ValueType } from '@prisma/client';
import { ClinicalOneConfigError } from './clinical-one.errors';
import {
  clinicalOneMappingAssociationVisitIds,
  clinicalOneMappingFingerprint,
  clinicalOneMappingItemIds,
} from './clinical-one-mapping';
import {
  ClinicalOneFieldMappingStrategy,
  ClinicalOneMappingDocument,
  ClinicalOneMappingMetadata,
  ClinicalOneMappingValidationReport,
  ClinicalOneStudyDesignItemMetadata,
  ClinicalOneVisitFormQuestionMetadata,
} from './clinical-one-mapping.types';

const ORACLE_ID_PATTERN = /^[A-F0-9]{32}$/;
const SHA256_PATTERN = /^[a-f0-9]{64}$/;
const MAX_METADATA_BYTES = 5_000_000;
const MAX_METADATA_ROWS = 20_000;
const EXPECTED_VISIT_HEADERS = [
  'visit_id',
  'visit_name',
  'form_id',
  'form_name',
  'question_id',
  'question_name',
  'funny_chars',
] as const;

type JsonRecord = Record<string, unknown>;

function invalid(code: string): never {
  throw new ClinicalOneConfigError(
    `Clinical One mapping metadata is invalid (${code})`,
  );
}

function record(value: unknown, code: string): JsonRecord {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return invalid(code);
  }
  return value as JsonRecord;
}

function text(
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

function id(source: JsonRecord, key: string, code: string): string {
  const value = text(source, key, code, 32);
  if (!ORACLE_ID_PATTERN.test(value)) return invalid(code);
  return value;
}

function exactKeys(
  source: JsonRecord,
  keys: readonly string[],
  code: string,
): void {
  if (
    keys.some((key) => !(key in source)) ||
    Object.keys(source).some((key) => !keys.includes(key))
  ) {
    invalid(code);
  }
}

function uniqueMetadata(metadata: ClinicalOneMappingMetadata): void {
  const visitKeys = metadata.visitFormQuestions.map(
    (row) => `${row.visitId}|${row.formId}|${row.itemId}`,
  );
  const designKeys = metadata.studyDesignItems.map(
    (row) => `${row.studyVersion}|${row.formId}|${row.itemId}`,
  );
  if (
    new Set(visitKeys).size !== visitKeys.length ||
    new Set(designKeys).size !== designKeys.length
  ) {
    invalid('DUPLICATE_ROWS');
  }
}

export function parseClinicalOneVisitFormQuestionCsv(
  csvText: string,
): ClinicalOneVisitFormQuestionMetadata[] {
  if (
    typeof csvText !== 'string' ||
    Buffer.byteLength(csvText, 'utf8') > MAX_METADATA_BYTES
  ) {
    invalid('VISIT_CSV_SIZE');
  }
  let rows: JsonRecord[];
  try {
    rows = parse(csvText, {
      bom: true,
      columns: true,
      skip_empty_lines: true,
      relax_column_count: false,
      trim: false,
    }) as JsonRecord[];
  } catch {
    return invalid('VISIT_CSV_PARSE');
  }
  if (rows.length === 0 || rows.length > MAX_METADATA_ROWS) {
    invalid('VISIT_CSV_ROWS');
  }
  const headers = Object.keys(rows[0]);
  if (
    headers.length !== EXPECTED_VISIT_HEADERS.length ||
    EXPECTED_VISIT_HEADERS.some((header, index) => headers[index] !== header)
  ) {
    invalid('VISIT_CSV_HEADERS');
  }
  return rows.map((row) => ({
    visitId: id(row, 'visit_id', 'VISIT_ID'),
    visitTitle: text(row, 'visit_name', 'VISIT_TITLE'),
    formId: id(row, 'form_id', 'VISIT_FORM_ID'),
    formTitle: text(row, 'form_name', 'VISIT_FORM_TITLE'),
    itemId: id(row, 'question_id', 'VISIT_ITEM_ID'),
    questionLabel: text(row, 'question_name', 'VISIT_QUESTION_LABEL'),
  }));
}

export function parseClinicalOneStudyDesign(
  value: unknown,
): ClinicalOneStudyDesignItemMetadata[] {
  const envelope = record(value, 'STUDY_DESIGN_ENVELOPE');
  if (envelope.status !== 'success' || !Array.isArray(envelope.result)) {
    invalid('STUDY_DESIGN_RESULT');
  }
  if (envelope.result.length === 0 || envelope.result.length > 2_000) {
    invalid('STUDY_DESIGN_FORMS');
  }
  const result: ClinicalOneStudyDesignItemMetadata[] = [];
  for (const rawForm of envelope.result) {
    const form = record(rawForm, 'STUDY_DESIGN_FORM');
    const formId = id(form, 'formId', 'STUDY_DESIGN_FORM_ID');
    const formTitle = text(form, 'formTitle', 'STUDY_DESIGN_FORM_TITLE');
    if (!Array.isArray(form.items) || form.items.length > 5_000) {
      invalid('STUDY_DESIGN_ITEMS');
    }
    for (const rawItem of form.items) {
      const item = record(rawItem, 'STUDY_DESIGN_ITEM');
      result.push({
        formId,
        formTitle,
        itemId: id(item, 'id', 'STUDY_DESIGN_ITEM_ID'),
        itemRefName: text(
          item,
          'refname',
          'STUDY_DESIGN_ITEM_REF_NAME',
          100,
        ),
        questionLabel: text(
          item,
          'questionLabel',
          'STUDY_DESIGN_QUESTION_LABEL',
        ),
        questionType: text(
          item,
          'questionType',
          'STUDY_DESIGN_QUESTION_TYPE',
          100,
        ).toLowerCase(),
        studyVersion: text(
          item,
          'studyVersion',
          'STUDY_DESIGN_STUDY_VERSION',
          100,
        ),
      });
      if (result.length > MAX_METADATA_ROWS) {
        invalid('STUDY_DESIGN_ITEM_COUNT');
      }
    }
  }
  return result;
}

function parseVisitCatalogueRow(
  value: unknown,
): ClinicalOneVisitFormQuestionMetadata {
  const source = record(value, 'CATALOGUE_VISIT_ROW');
  exactKeys(
    source,
    [
      'visitId',
      'visitTitle',
      'formId',
      'formTitle',
      'itemId',
      'questionLabel',
    ],
    'CATALOGUE_VISIT_KEYS',
  );
  return {
    visitId: id(source, 'visitId', 'CATALOGUE_VISIT_ID'),
    visitTitle: text(source, 'visitTitle', 'CATALOGUE_VISIT_TITLE'),
    formId: id(source, 'formId', 'CATALOGUE_FORM_ID'),
    formTitle: text(source, 'formTitle', 'CATALOGUE_FORM_TITLE'),
    itemId: id(source, 'itemId', 'CATALOGUE_ITEM_ID'),
    questionLabel: text(
      source,
      'questionLabel',
      'CATALOGUE_QUESTION_LABEL',
    ),
  };
}

function parseDesignCatalogueRow(
  value: unknown,
): ClinicalOneStudyDesignItemMetadata {
  const source = record(value, 'CATALOGUE_DESIGN_ROW');
  exactKeys(
    source,
    [
      'formId',
      'formTitle',
      'itemId',
      'itemRefName',
      'questionLabel',
      'questionType',
      'studyVersion',
    ],
    'CATALOGUE_DESIGN_KEYS',
  );
  return {
    formId: id(source, 'formId', 'CATALOGUE_DESIGN_FORM_ID'),
    formTitle: text(source, 'formTitle', 'CATALOGUE_DESIGN_FORM_TITLE'),
    itemId: id(source, 'itemId', 'CATALOGUE_DESIGN_ITEM_ID'),
    itemRefName: text(
      source,
      'itemRefName',
      'CATALOGUE_DESIGN_ITEM_REF_NAME',
      100,
    ),
    questionLabel: text(
      source,
      'questionLabel',
      'CATALOGUE_DESIGN_QUESTION_LABEL',
    ),
    questionType: text(
      source,
      'questionType',
      'CATALOGUE_DESIGN_QUESTION_TYPE',
      100,
    ).toLowerCase(),
    studyVersion: text(
      source,
      'studyVersion',
      'CATALOGUE_DESIGN_STUDY_VERSION',
      100,
    ),
  };
}

export function parseClinicalOneMappingMetadataCatalogue(
  value: unknown,
): ClinicalOneMappingMetadata {
  const source = record(value, 'CATALOGUE_OBJECT');
  exactKeys(
    source,
    [
      'schemaVersion',
      'visitFormQuestionSha256',
      'studyDesignSha256',
      'visitFormQuestions',
      'studyDesignItems',
    ],
    'CATALOGUE_KEYS',
  );
  if (
    source.schemaVersion !== 1 ||
    typeof source.visitFormQuestionSha256 !== 'string' ||
    !SHA256_PATTERN.test(source.visitFormQuestionSha256) ||
    typeof source.studyDesignSha256 !== 'string' ||
    !SHA256_PATTERN.test(source.studyDesignSha256) ||
    !Array.isArray(source.visitFormQuestions) ||
    !Array.isArray(source.studyDesignItems) ||
    source.visitFormQuestions.length === 0 ||
    source.studyDesignItems.length === 0 ||
    source.visitFormQuestions.length > MAX_METADATA_ROWS ||
    source.studyDesignItems.length > MAX_METADATA_ROWS
  ) {
    invalid('CATALOGUE_CONTENT');
  }
  const metadata = {
    visitFormQuestions: source.visitFormQuestions.map(parseVisitCatalogueRow),
    studyDesignItems: source.studyDesignItems.map(parseDesignCatalogueRow),
  };
  uniqueMetadata(metadata);
  return metadata;
}

function primarySourceKey(
  strategy: ClinicalOneFieldMappingStrategy,
): string | null {
  if (strategy.kind === 'DIRECT' || strategy.kind === 'REPEAT_MATCH') {
    return strategy.sourceKey;
  }
  if (strategy.kind === 'COHORT_CONFIRMATION') {
    return strategy.registrationCohortSourceKey;
  }
  return null;
}

function fieldQuestionTypeIsCompatible(
  valueType: ValueType,
  valueSource: string | null,
  questionType: string,
): boolean {
  if (
    valueSource === null ||
    valueSource === 'PRESENCE' ||
    valueSource === 'V2_TRANSACTION_START' ||
    valueSource === 'V3_VERIFIED_STATUS'
  ) {
    return true;
  }
  if (valueSource === 'V2_DATE_TIME_UTC') return questionType === 'datetime';
  if (valueSource === 'V2_NUMBER') {
    return ['number', 'integer', 'float'].includes(questionType);
  }
  if (valueSource === 'V2_VALUE') {
    if (valueType === ValueType.DATE || valueType === ValueType.NUMBER) return false;
    if (valueType === ValueType.BOOLEAN) return questionType === 'choice';
    return ['choice', 'text'].includes(questionType);
  }
  return false;
}

export function validateClinicalOneMappingAgainstMetadata(
  mapping: ClinicalOneMappingDocument,
  metadata: ClinicalOneMappingMetadata,
): ClinicalOneMappingValidationReport {
  uniqueMetadata(metadata);
  const sourceMap = new Map(mapping.sources.map((source) => [source.sourceKey, source]));
  for (const source of mapping.sources) {
    const visitRows = metadata.visitFormQuestions.filter(
      (row) =>
        row.visitId === source.visitId &&
        row.formId === source.formId &&
        row.itemId === source.itemId,
    );
    if (
      visitRows.length !== 1 ||
      visitRows[0].visitTitle !== source.visitTitle ||
      visitRows[0].formTitle !== source.formTitle ||
      visitRows[0].questionLabel !== source.questionLabel
    ) {
      invalid(`VISIT_MAPPING_${source.sourceKey.toUpperCase()}`);
    }
    for (const studyVersion of mapping.studyVersions) {
      const designRows = metadata.studyDesignItems.filter(
        (row) =>
          row.studyVersion === studyVersion &&
          row.formId === source.formId &&
          row.itemId === source.itemId,
      );
      if (
        designRows.length !== 1 ||
        designRows[0].formTitle !== source.formTitle ||
        designRows[0].itemRefName !== source.itemRefName ||
        designRows[0].questionLabel !== source.questionLabel ||
        designRows[0].questionType !== source.questionType
      ) {
        invalid(`STUDY_DESIGN_${source.sourceKey.toUpperCase()}`);
      }
    }
  }

  for (const field of mapping.fields) {
    const sourceKey = primarySourceKey(field.strategy);
    if (!sourceKey) continue;
    const source = sourceMap.get(sourceKey)!;
    const valueSource =
      field.strategy.kind === 'EVENT_PRESENT'
        ? null
        : field.strategy.valueSource;
    if (
      !fieldQuestionTypeIsCompatible(
        field.valueType,
        valueSource,
        source.questionType,
      )
    ) {
      invalid(`FIELD_TYPE_${field.fieldKey.toUpperCase()}`);
    }
  }

  return {
    mappingVersion: mapping.mappingVersion,
    sourceCount: mapping.sources.length,
    fieldCount: mapping.fields.filter((field) => field.enabled).length,
    studyVersions: [...mapping.studyVersions],
    itemIds: clinicalOneMappingItemIds(mapping),
    associationVisitIds: clinicalOneMappingAssociationVisitIds(mapping),
    fingerprint: clinicalOneMappingFingerprint(mapping),
  };
}
