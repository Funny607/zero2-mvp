export const CLINICAL_ONE_MODES = ['active', 'test', 'training'] as const;
export type ClinicalOneMode = (typeof CLINICAL_ONE_MODES)[number];

export const DOCUMENTED_EVENT_FILTERS = [
  'New',
  'Screened',
  'Randomized',
  'Withdrawn',
  'Undo_Withdrawn',
  'Transferred',
  'Screen_Failed',
  'Code_Break',
  'Complete',
  'Undo_Complete',
  'Undo_ScrFailed',
  'Visit_Complete',
  'DataElement_Change',
] as const;

// Enrolled is present in Oracle's response enum and in the ZERO2 API email,
// but is missing from the current request enum. It remains configurable until
// the ZERO2 test tenant contract probe confirms the accepted filter.
export const ZERO2_NEW_SUBJECT_EVENTS = ['Enrolled', 'New', 'Screened'] as const;
export type ClinicalOneNewSubjectEvent = (typeof ZERO2_NEW_SUBJECT_EVENTS)[number];
export type ClinicalOneEventFilter =
  | (typeof DOCUMENTED_EVENT_FILTERS)[number]
  | ClinicalOneNewSubjectEvent;

export interface ClinicalOneConfig {
  apiBaseUrl: URL;
  tokenUrl: URL;
  studyId: string;
  mode: ClinicalOneMode;
  scope: string;
  clientId: string;
  clientSecret: string;
  allowedApiHosts: ReadonlySet<string>;
  allowedTokenHosts: ReadonlySet<string>;
  requestTimeoutMs: number;
  maxRetries: number;
  retryBaseDelayMs: number;
  tokenRefreshSkewSeconds: number;
  itemIdsPerRequest: number;
  newSubjectEvent: ClinicalOneNewSubjectEvent;
}

export interface SubjectEventsQuery {
  events: ClinicalOneEventFilter[];
  startDate?: Date;
  endDate?: Date;
}

export interface ClinicalOneSubjectEvent {
  eventId: string;
  subjects: string[];
}

export interface ClinicalOneSubjectEventsResponse {
  tenant?: string | null;
  studyId?: string | null;
  mode?: string | null;
  events: ClinicalOneSubjectEvent[];
}

export interface ClinicalOneSubjectIdentity {
  id: string;
  subjectNumber: string;
  screeningNumber?: string | null;
  siteId?: string | null;
  studyVersion: string;
  state: string;
  stateDate?: string | null;
  eventType?: string | null;
  sourceTimeStamp?: string | null;
  operationType?: string | null;
  objectVersionNumber?: number | null;
}

export interface ClinicalOneItem {
  id?: string | null;
  studyVersion: string;
  subjectId: string;
  eventId?: string | null;
  eventInstanceNum?: number | null;
  formId?: string | null;
  formSectionId?: string | null;
  repeatSequenceNumber?: number | null;
  itemId: string;
  value?: string | null;
  dateTimeValueUTC?: string | null;
  numValue?: number | null;
  floatValue?: number | null;
  operationType?: string | null;
  objectVersionNumber?: number | null;
  transactionStart?: string | null;
  transactionEnd?: string | null;
  versionStart?: string | null;
}

export interface ClinicalOneVisitDataElement {
  id?: string | null;
  studyVersion: string;
  subjectId?: string | null;
  eventId?: string | null;
  eventInstanceNum?: number | null;
  formId?: string | null;
  formSectionId?: string | null;
  repeatFormNumber?: number | null;
  repeatSequenceNumber?: number | null;
  itemId: string;
  itemR?: string | null;
  itemF?: string | null;
  itemD?: string | null;
  value?: string | null;
  verifiedStatus?: string | null;
  signedStatus?: string | null;
  freezedStatus?: string | null;
  operationType?: string | null;
  objectVersionNumber?: number | null;
  transactionStart?: string | null;
  transactionEnd?: string | null;
  versionStart?: string | null;
}

export interface ClinicalOneFormAssociation {
  subjectId?: string | null;
  srcEventId?: string | null;
  srcEventInstanceNum?: number | null;
  srcFormId?: string | null;
  srcFormSectionId?: string | null;
  srcItemId?: string | null;
  srcRepeatFormNumber?: number | null;
  srcRepeatSequenceNumber?: number | null;
  srcStudyVersion?: string | null;
  associatedEventId?: string | null;
  associatedEventInstanceNum?: number | null;
  associatedFormId?: string | null;
  associatedFormSectionId?: string | null;
  associatedRepeatFormNumber?: number | null;
  associatedRepeatSequenceNumber?: number | null;
}

export interface ClinicalOneFormAssociationsResponse {
  dataElements: ClinicalOneVisitDataElement[];
  formsAssociations: ClinicalOneFormAssociation[];
}
