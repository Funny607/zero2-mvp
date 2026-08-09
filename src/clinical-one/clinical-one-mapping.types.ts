import {
  ClinicalOnePrivacyTransform,
  ValueType,
} from '@prisma/client';
import { ClinicalOneMode } from './clinical-one.types';

export const CLINICAL_ONE_MAPPING_STATUSES = ['DRAFT', 'PUBLISHED'] as const;
export type ClinicalOneMappingStatus =
  (typeof CLINICAL_ONE_MAPPING_STATUSES)[number];

export const CLINICAL_ONE_FETCH_STRATEGIES = [
  'SUBJECT_ITEMS',
  'SUBJECT_ITEMS_AND_VISIT_ASSOCIATIONS',
] as const;
export type ClinicalOneFetchStrategy =
  (typeof CLINICAL_ONE_FETCH_STRATEGIES)[number];

export const CLINICAL_ONE_VALUE_SOURCES = [
  'V2_VALUE',
  'V2_DATE_TIME_UTC',
  'V2_NUMBER',
  'V2_TRANSACTION_START',
  'V3_VERIFIED_STATUS',
  'PRESENCE',
] as const;
export type ClinicalOneMappingValueSource =
  (typeof CLINICAL_ONE_VALUE_SOURCES)[number];

export const CLINICAL_ONE_VERIFICATION_RULES = [
  'NONE',
  'CAPTURE_STATUS',
] as const;
export type ClinicalOneVerificationRule =
  (typeof CLINICAL_ONE_VERIFICATION_RULES)[number];

export const CLINICAL_ONE_MAPPING_TAKE_RULES = [
  'EARLIEST',
  'LATEST',
] as const;
export type ClinicalOneMappingTakeRule =
  (typeof CLINICAL_ONE_MAPPING_TAKE_RULES)[number];

export const CLINICAL_ONE_REPEAT_TAKE_RULES = [
  'EARLIEST_REPEAT',
  'LATEST_REPEAT',
] as const;
export type ClinicalOneRepeatTakeRule =
  (typeof CLINICAL_ONE_REPEAT_TAKE_RULES)[number];

export const CLINICAL_ONE_REPEAT_ASSOCIATION_SEQUENCE_SOURCES = [
  'SOURCE_REPEAT_SEQUENCE_NUMBER',
] as const;
export type ClinicalOneRepeatAssociationSequenceSource =
  (typeof CLINICAL_ONE_REPEAT_ASSOCIATION_SEQUENCE_SOURCES)[number];

export const CLINICAL_ONE_MISSING_SOURCE_SEQUENCE_POLICIES = [
  'REJECT_SUBJECT_SNAPSHOT',
] as const;
export type ClinicalOneMissingSourceSequencePolicy =
  (typeof CLINICAL_ONE_MISSING_SOURCE_SEQUENCE_POLICIES)[number];

export interface ClinicalOneRepeatAssociationRule {
  associationSourceKey: string;
  sequenceSource: ClinicalOneRepeatAssociationSequenceSource;
  missingSourceSequence: ClinicalOneMissingSourceSequencePolicy;
  allowAssociatedSequenceFallback: false;
}

export interface ClinicalOneMappingSource {
  sourceKey: string;
  visitId: string;
  visitTitle: string;
  formId: string;
  formTitle: string;
  itemId: string;
  itemRefName: string;
  questionLabel: string;
  questionType: string;
  fetchStrategy: ClinicalOneFetchStrategy;
}

export interface ClinicalOneDirectMappingStrategy {
  kind: 'DIRECT';
  sourceKey: string;
  valueSource: ClinicalOneMappingValueSource;
  take: ClinicalOneMappingTakeRule;
  operationTypes?: string[];
}

export interface ClinicalOneRepeatMatchMappingStrategy {
  kind: 'REPEAT_MATCH';
  sourceKey: string;
  valueSource: ClinicalOneMappingValueSource;
  selectorSourceKey: string;
  acceptedValues: string[];
  take: ClinicalOneRepeatTakeRule;
}

export interface ClinicalOneCohortConfirmationMappingStrategy {
  kind: 'COHORT_CONFIRMATION';
  selectorSourceKey: string;
  selectorAcceptedValues: string[];
  registrationCohortSourceKey: string;
  decisionSourceKey: string;
  updatedCohortSourceKey: string;
  valueSource: 'V2_VALUE' | 'V3_VERIFIED_STATUS';
  take: ClinicalOneRepeatTakeRule;
  unchangedValue?: string;
}

export interface ClinicalOneEventPresentMappingStrategy {
  kind: 'EVENT_PRESENT';
  visitId: string;
}

export type ClinicalOneFieldMappingStrategy =
  | ClinicalOneDirectMappingStrategy
  | ClinicalOneRepeatMatchMappingStrategy
  | ClinicalOneCohortConfirmationMappingStrategy
  | ClinicalOneEventPresentMappingStrategy;

export interface ClinicalOneFieldMapping {
  fieldKey: string;
  label: string;
  valueType: ValueType;
  enabled: boolean;
  privacyTransform: ClinicalOnePrivacyTransform;
  verificationRule: ClinicalOneVerificationRule;
  strategy: ClinicalOneFieldMappingStrategy;
}

export interface ClinicalOneMappingDocument {
  schemaVersion: 1;
  mappingVersion: string;
  status: ClinicalOneMappingStatus;
  studyId: string;
  mode: ClinicalOneMode;
  stage: string;
  studyVersions: string[];
  activationBlockers: string[];
  repeatAssociationRule?: ClinicalOneRepeatAssociationRule;
  sources: ClinicalOneMappingSource[];
  fields: ClinicalOneFieldMapping[];
}

export interface ClinicalOneVisitFormQuestionMetadata {
  visitId: string;
  visitTitle: string;
  formId: string;
  formTitle: string;
  itemId: string;
  questionLabel: string;
}

export interface ClinicalOneStudyDesignItemMetadata {
  formId: string;
  formTitle: string;
  itemId: string;
  itemRefName: string;
  questionLabel: string;
  questionType: string;
  studyVersion: string;
}

export interface ClinicalOneMappingMetadata {
  visitFormQuestions: ClinicalOneVisitFormQuestionMetadata[];
  studyDesignItems: ClinicalOneStudyDesignItemMetadata[];
}

export interface ClinicalOneMappingValidationReport {
  mappingVersion: string;
  sourceCount: number;
  fieldCount: number;
  studyVersions: string[];
  itemIds: string[];
  associationVisitIds: string[];
  fingerprint: string;
}
