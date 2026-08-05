import { ClinicalOneContractError } from './clinical-one.errors';
import {
  ClinicalOneFormAssociation,
  ClinicalOneFormAssociationsResponse,
  ClinicalOneItem,
  ClinicalOneSubjectEventsResponse,
  ClinicalOneSubjectIdentity,
  ClinicalOneVisitDataElement,
} from './clinical-one.types';

type JsonRecord = Record<string, unknown>;

function invalid(endpoint: string): never {
  throw new ClinicalOneContractError(endpoint);
}

function record(value: unknown, endpoint: string): JsonRecord {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return invalid(endpoint);
  }
  return value as JsonRecord;
}

function requiredString(source: JsonRecord, key: string, endpoint: string): string {
  const value = source[key];
  if (typeof value !== 'string') {
    return invalid(endpoint);
  }
  return value;
}

function optionalString(
  source: JsonRecord,
  key: string,
  endpoint: string,
): string | null | undefined {
  const value = source[key];
  if (value === undefined || value === null || typeof value === 'string') {
    return value as string | null | undefined;
  }
  return invalid(endpoint);
}

function optionalNumber(
  source: JsonRecord,
  key: string,
  endpoint: string,
): number | null | undefined {
  const value = source[key];
  if (value === undefined || value === null) {
    return value as null | undefined;
  }
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return invalid(endpoint);
  }
  return value;
}

function requiredArray(source: JsonRecord, key: string, endpoint: string): unknown[] {
  const value = source[key];
  if (!Array.isArray(value)) {
    return invalid(endpoint);
  }
  return value;
}

export function parseSubjectEvents(value: unknown): ClinicalOneSubjectEventsResponse {
  const endpoint = 'subject events';
  const source = record(value, endpoint);
  const events = requiredArray(source, 'events', endpoint).map((entry) => {
    const event = record(entry, endpoint);
    const subjects = requiredArray(event, 'subjects', endpoint).map((subject) => {
      if (typeof subject !== 'string') {
        return invalid(endpoint);
      }
      return subject;
    });
    return {
      eventId: requiredString(event, 'eventId', endpoint),
      subjects,
    };
  });
  return {
    tenant: optionalString(source, 'tenant', endpoint),
    studyId: optionalString(source, 'studyId', endpoint),
    mode: optionalString(source, 'mode', endpoint),
    events,
  };
}

export function parseSubjectIdentity(value: unknown): ClinicalOneSubjectIdentity {
  const endpoint = 'subject details';
  const source = record(value, endpoint);
  return {
    id: requiredString(source, 'id', endpoint),
    subjectNumber: requiredString(source, 'subjectNumber', endpoint),
    screeningNumber: optionalString(source, 'screeningNumber', endpoint),
    siteId: optionalString(source, 'siteId', endpoint),
    studyVersion: requiredString(source, 'studyVersion', endpoint),
    state: requiredString(source, 'state', endpoint),
    stateDate: optionalString(source, 'stateDate', endpoint),
    eventType: optionalString(source, 'eventType', endpoint),
    sourceTimeStamp: optionalString(source, 'sourceTimeStamp', endpoint),
    operationType: optionalString(source, 'operationType', endpoint),
    objectVersionNumber: optionalNumber(source, 'objectVersionNumber', endpoint),
  };
}

export function parseItems(value: unknown): ClinicalOneItem[] {
  const endpoint = 'subject items';
  if (!Array.isArray(value)) {
    return invalid(endpoint);
  }
  return value.map((entry) => {
    const source = record(entry, endpoint);
    return {
      id: optionalString(source, 'id', endpoint),
      studyVersion: requiredString(source, 'studyVersion', endpoint),
      subjectId: requiredString(source, 'subjectId', endpoint),
      eventId: optionalString(source, 'eventId', endpoint),
      eventInstanceNum: optionalNumber(source, 'eventInstanceNum', endpoint),
      formId: optionalString(source, 'formId', endpoint),
      formSectionId: optionalString(source, 'formSectionId', endpoint),
      repeatSequenceNumber: optionalNumber(source, 'repeatSequenceNumber', endpoint),
      itemId: requiredString(source, 'itemId', endpoint),
      value: optionalString(source, 'value', endpoint),
      dateTimeValueUTC: optionalString(source, 'dateTimeValueUTC', endpoint),
      numValue: optionalNumber(source, 'numValue', endpoint),
      floatValue: optionalNumber(source, 'floatValue', endpoint),
      operationType: optionalString(source, 'operationType', endpoint),
      objectVersionNumber: optionalNumber(source, 'objectVersionNumber', endpoint),
      transactionStart: optionalString(source, 'transactionStart', endpoint),
      transactionEnd: optionalString(source, 'transactionEnd', endpoint),
      versionStart: optionalString(source, 'versionStart', endpoint),
    };
  });
}

function parseVisitDataElement(value: unknown): ClinicalOneVisitDataElement {
  const endpoint = 'form associations';
  const source = record(value, endpoint);
  return {
    id: optionalString(source, 'id', endpoint),
    studyVersion: requiredString(source, 'studyVersion', endpoint),
    subjectId: optionalString(source, 'subjectId', endpoint),
    eventId: optionalString(source, 'eventId', endpoint),
    eventInstanceNum: optionalNumber(source, 'eventInstanceNum', endpoint),
    formId: optionalString(source, 'formId', endpoint),
    formSectionId: optionalString(source, 'formSectionId', endpoint),
    repeatFormNumber: optionalNumber(source, 'repeatFormNumber', endpoint),
    repeatSequenceNumber: optionalNumber(source, 'repeatSequenceNumber', endpoint),
    itemId: requiredString(source, 'itemId', endpoint),
    itemR: optionalString(source, 'itemR', endpoint),
    itemF: optionalString(source, 'itemF', endpoint),
    itemD: optionalString(source, 'itemD', endpoint),
    value: optionalString(source, 'value', endpoint),
    verifiedStatus: optionalString(source, 'verifiedStatus', endpoint),
    signedStatus: optionalString(source, 'signedStatus', endpoint),
    freezedStatus: optionalString(source, 'freezedStatus', endpoint),
    operationType: optionalString(source, 'operationType', endpoint),
    objectVersionNumber: optionalNumber(source, 'objectVersionNumber', endpoint),
    transactionStart: optionalString(source, 'transactionStart', endpoint),
    transactionEnd: optionalString(source, 'transactionEnd', endpoint),
    versionStart: optionalString(source, 'versionStart', endpoint),
  };
}

function parseFormAssociation(value: unknown): ClinicalOneFormAssociation {
  const endpoint = 'form associations';
  const source = record(value, endpoint);
  return {
    subjectId: optionalString(source, 'subjectId', endpoint),
    srcEventId: optionalString(source, 'srcEventId', endpoint),
    srcEventInstanceNum: optionalNumber(source, 'srcEventInstanceNum', endpoint),
    srcFormId: optionalString(source, 'srcFormId', endpoint),
    srcFormSectionId: optionalString(source, 'srcFormSectionId', endpoint),
    srcItemId: optionalString(source, 'srcItemId', endpoint),
    srcRepeatFormNumber: optionalNumber(source, 'srcRepeatFormNumber', endpoint),
    srcRepeatSequenceNumber: optionalNumber(source, 'srcRepeatSequenceNumber', endpoint),
    srcStudyVersion: optionalString(source, 'srcStudyVersion', endpoint),
    associatedEventId: optionalString(source, 'associatedEventId', endpoint),
    associatedEventInstanceNum: optionalNumber(
      source,
      'associatedEventInstanceNum',
      endpoint,
    ),
    associatedFormId: optionalString(source, 'associatedFormId', endpoint),
    associatedFormSectionId: optionalString(source, 'associatedFormSectionId', endpoint),
    associatedRepeatFormNumber: optionalNumber(
      source,
      'associatedRepeatFormNumber',
      endpoint,
    ),
    associatedRepeatSequenceNumber: optionalNumber(
      source,
      'associatedRepeatSequenceNumber',
      endpoint,
    ),
  };
}

export function parseFormAssociations(value: unknown): ClinicalOneFormAssociationsResponse {
  const endpoint = 'form associations';
  const source = record(value, endpoint);
  return {
    dataElements: requiredArray(source, 'dataElements', endpoint).map(parseVisitDataElement),
    formsAssociations: requiredArray(source, 'formsAssociations', endpoint).map(
      parseFormAssociation,
    ),
  };
}
