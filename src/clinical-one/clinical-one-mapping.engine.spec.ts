import { readFileSync } from 'fs';
import { join } from 'path';
import { ClinicalOneContractError } from './clinical-one.errors';
import {
  mapClinicalOneObservations,
  mapClinicalOneSubjectSnapshot,
} from './clinical-one-mapping.engine';
import {
  loadClinicalOneMappingFile,
  parseClinicalOneMappingDocument,
} from './clinical-one-mapping';
import {
  ClinicalOneMappingDocument,
  ClinicalOneMappingSource,
} from './clinical-one-mapping.types';
import {
  ClinicalOneFormAssociation,
  ClinicalOneItem,
  ClinicalOneVisitDataElement,
} from './clinical-one.types';

const STUDY_VERSION = '1.0.0.37';
const SUBJECT_ID = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';

const mapping = parseClinicalOneMappingDocument(
  JSON.parse(
    readFileSync(
      join(
        process.cwd(),
        'config',
        'clinical-one',
        'zero2-test-stage1-1.0.0.37-v1.json',
      ),
      'utf8',
    ),
  ),
);
const publishedMapping = parseClinicalOneMappingDocument(
  JSON.parse(
    readFileSync(
      join(
        process.cwd(),
        'config',
        'clinical-one',
        'zero2-test-stage1-1.0.0.37-v4.json',
      ),
      'utf8',
    ),
  ),
);
let currentPublishedMapping: ClinicalOneMappingDocument;

beforeAll(async () => {
  currentPublishedMapping = await loadClinicalOneMappingFile(
    join(
      process.cwd(),
      'config',
      'clinical-one',
      'zero2-test-stage1-1.0.0.37-v6.json',
    ),
  );
});

function source(sourceKey: string): ClinicalOneMappingSource {
  return mapping.sources.find((entry) => entry.sourceKey === sourceKey)!;
}

function v2(
  sourceKey: string,
  value?: string | null,
  overrides: Partial<ClinicalOneItem> = {},
): ClinicalOneItem {
  const definition = source(sourceKey);
  return {
    studyVersion: STUDY_VERSION,
    subjectId: SUBJECT_ID,
    eventId: definition.visitId,
    formId: definition.formId,
    itemId: definition.itemId,
    value,
    operationType: 'UPDATED',
    transactionStart: '2026-07-01T00:00:00.000Z',
    ...overrides,
  };
}

function v3(
  sourceKey: string,
  verifiedStatus?: string | null,
  overrides: Partial<ClinicalOneVisitDataElement> = {},
): ClinicalOneVisitDataElement {
  const definition = source(sourceKey);
  return {
    studyVersion: STUDY_VERSION,
    subjectId: SUBJECT_ID,
    eventId: definition.visitId,
    formId: definition.formId,
    itemId: definition.itemId,
    verifiedStatus,
    operationType: 'UPDATED',
    transactionStart: '2026-07-01T00:00:00.000Z',
    ...overrides,
  };
}

function mappedValues(
  items: ClinicalOneItem[],
  associationDataElements: ClinicalOneVisitDataElement[] = [],
) {
  const observations = mapClinicalOneObservations(mapping, {
    studyVersion: STUDY_VERSION,
    items,
    associationDataElements,
    formAssociations: [],
  });
  return {
    observations,
    values: Object.fromEntries(
      observations.map((observation) => [
        observation.fieldKey,
        observation.valueText ??
          observation.valueDate ??
          observation.valueNumber ??
          observation.valueBoolean,
      ]),
    ),
  };
}

function mappedCurrentValues(items: ClinicalOneItem[]) {
  const observations = mapClinicalOneObservations(currentPublishedMapping, {
    studyVersion: STUDY_VERSION,
    items,
    associationDataElements: [],
    formAssociations: [],
  });
  return {
    observations,
    values: Object.fromEntries(
      observations.map((observation) => [
        observation.fieldKey,
        observation.valueText ??
          observation.valueDate ??
          observation.valueNumber ??
          observation.valueBoolean,
      ]),
    ),
  };
}

function formAssociation(
  sourceRepeatSequenceNumber?: number,
  associatedRepeatSequenceNumber?: number,
): ClinicalOneFormAssociation {
  const definition = source('link_appropriate_event');
  return {
    subjectId: SUBJECT_ID,
    srcEventId: definition.visitId,
    srcFormId: definition.formId,
    srcItemId: definition.itemId,
    srcStudyVersion: STUDY_VERSION,
    srcRepeatSequenceNumber: sourceRepeatSequenceNumber,
    associatedRepeatSequenceNumber,
  };
}

function mappedPublishedValues(
  items: ClinicalOneItem[],
  associationDataElements: ClinicalOneVisitDataElement[],
  formAssociations: ClinicalOneFormAssociation[],
) {
  const observations = mapClinicalOneObservations(publishedMapping, {
    studyVersion: STUDY_VERSION,
    items,
    associationDataElements,
    formAssociations,
  });
  return Object.fromEntries(
    observations.map((observation) => [
      observation.fieldKey,
      observation.valueText ??
        observation.valueDate ??
        observation.valueNumber ??
        observation.valueBoolean,
    ]),
  );
}

describe('Clinical One versioned mapping engine', () => {
  it('converts sensitive source values to presence booleans immediately', () => {
    const result = mappedValues([
      v2('oncologist', 'Synthetic Clinician'),
      v2('oncologist_email', 'synthetic@example.test'),
      v2('patient_state', 'Synthetic State'),
      v2('patient_postcode', '2000'),
    ]);

    expect(result.values).toMatchObject({
      current_oncologist_recorded: true,
      oncologist_email_recorded: true,
      patient_state_recorded: true,
      patient_postcode_recorded: true,
    });
    expect(JSON.stringify(result.observations)).not.toContain('Synthetic Clinician');
    expect(JSON.stringify(result.observations)).not.toContain(
      'synthetic@example.test',
    );
    expect(JSON.stringify(result.observations)).not.toContain('Synthetic State');
    expect(JSON.stringify(result.observations)).not.toContain('2000');
  });

  it('links main and germline consent values within their own repeats', () => {
    const { values } = mappedValues([
      v2('consent_type', 'ZERO2 Consent Form', { repeatSequenceNumber: 2 }),
      v2('consent_monitoring', 'Yes', { repeatSequenceNumber: 2 }),
      v2('consent_delegated', 'No', { repeatSequenceNumber: 2 }),
      v2('consent_type', 'Return of Genetic Cancer Risk Results Consent Form', {
        repeatSequenceNumber: 3,
      }),
      v2('consent_monitoring', 'Pending', { repeatSequenceNumber: 3 }),
      v2('consent_delegated', 'Yes', { repeatSequenceNumber: 3 }),
    ]);

    expect(values).toMatchObject({
      main_consent_type: 'ZERO2 Consent Form',
      main_consent_monitoring_status: 'Yes',
      main_consent_delegated: false,
      germline_consent_type:
        'Return of Genetic Cancer Risk Results Consent Form',
      germline_consent_monitoring_status: 'Pending',
      germline_consent_delegated: true,
    });
  });

  it('preserves Pending from the earliest TEST-SUBJECT-138 main-consent repeat', () => {
    const choice = (value: string, label: string) =>
      JSON.stringify([{ value, label }]);
    const { observations, values } = mappedCurrentValues([
      v2('consent_type', choice('1', 'ZERO2 Consent Form'), {
        repeatSequenceNumber: 1,
      }),
      v2('consent_delegated', choice('3', 'Pending'), {
        repeatSequenceNumber: 1,
      }),
      v2(
        'consent_type',
        choice('2', 'Return of Genetic Cancer Risk Results Consent Form'),
        { repeatSequenceNumber: 2 },
      ),
      v2('consent_delegated', choice('1', 'Yes'), {
        repeatSequenceNumber: 2,
      }),
      v2('consent_type', choice('1', 'ZERO2 Consent Form'), {
        repeatSequenceNumber: 3,
      }),
      v2('consent_delegated', choice('1', 'Yes'), {
        repeatSequenceNumber: 3,
      }),
    ]);

    expect(values).toMatchObject({
      main_consent_delegated: 'Pending',
      germline_consent_delegated: 'Yes',
    });
    expect(
      observations.find(
        (observation) =>
          observation.fieldKey === 'main_consent_delegated',
      ),
    ).toMatchObject({
      valueType: 'TEXT',
      valueText: 'Pending',
    });
  });

  it('decodes the real Clinical One choice JSON contract for direct and repeated fields', () => {
    const choice = (value: string, label: string) =>
      JSON.stringify([{ value, label }]);
    const { values } = mappedValues([
      v2('registration_monitoring', choice('2', 'Pending')),
      v2('consent_type', choice('1', 'ZERO2 Consent Form'), {
        repeatSequenceNumber: 2,
      }),
      v2('consent_monitoring', choice('2', 'Pending'), {
        repeatSequenceNumber: 2,
      }),
      v2('consent_delegated', choice('1', 'Yes'), {
        repeatSequenceNumber: 2,
      }),
      v2('tumour_associated', choice('1', 'Yes'), {
        repeatSequenceNumber: 3,
      }),
      v2('registration_cohort', choice('3', 'Cohort 3'), {
        repeatSequenceNumber: 3,
      }),
      v2('cohort_still_appropriate', choice('2', 'No'), {
        repeatSequenceNumber: 3,
      }),
      v2('updated_cohort', choice('4', 'Cohort 4'), {
        repeatSequenceNumber: 3,
      }),
    ]);

    expect(values).toMatchObject({
      registration_monitoring_status: 'Pending',
      main_consent_type: 'ZERO2 Consent Form',
      main_consent_monitoring_status: 'Pending',
      main_consent_delegated: true,
      cohort_at_registration: 'Cohort 3',
      confirmed_cohort: 'Cohort 4',
    });
    expect(JSON.stringify(values)).not.toContain('[{');
  });

  it('decodes a boolean from the encoded choice value when its label is non-semantic', () => {
    const { values } = mappedValues([
      v2(
        'consent_type',
        '[{"value":"1","label":"ZERO2 Consent Form"}]',
        { repeatSequenceNumber: 2 },
      ),
      v2(
        'consent_delegated',
        '[{"value":"Yes","label":"Selected"}]',
        { repeatSequenceNumber: 2 },
      ),
    ]);

    expect(values.main_consent_delegated).toBe(true);
  });

  it('fails closed when a boolean choice label and encoded value conflict', () => {
    let conflict: unknown;
    try {
      mappedValues([
        v2(
          'consent_type',
          '[{"value":"1","label":"ZERO2 Consent Form"}]',
          { repeatSequenceNumber: 2 },
        ),
        v2(
          'consent_delegated',
          '[{"value":"Yes","label":"No"}]',
          { repeatSequenceNumber: 2 },
        ),
      ]);
    } catch (error) {
      conflict = error;
    }

    expect(conflict).toBeInstanceOf(ClinicalOneContractError);
    expect(conflict).toMatchObject({
      contractCode: 'MAPPED_BOOLEAN_AMBIGUOUS_MAIN_CONSENT_DELEGATED',
    });
  });

  it('matches choice selectors by either their label or encoded value', () => {
    const { values } = mappedValues([
      v2('tumour_associated', '[{"value":"Yes","label":"Selected"}]', {
        repeatSequenceNumber: 1,
      }),
      v2(
        'registration_cohort',
        '[{"value":"3","label":"Cohort 3: Primary CNS tumours"}]',
        { repeatSequenceNumber: 1 },
      ),
    ]);

    expect(values.cohort_at_registration).toBe(
      'Cohort 3: Primary CNS tumours',
    );
  });

  it('fails closed for malformed structured choice values', () => {
    let incomplete: unknown;
    try {
      mappedValues([v2('registration_monitoring', '[{"value":"2"}]')]);
    } catch (error) {
      incomplete = error;
    }
    expect(incomplete).toBeInstanceOf(ClinicalOneContractError);
    expect(incomplete).toMatchObject({
      contractCode:
        'CHOICE_ENTRY_INVALID_REGISTRATION_MONITORING',
    });

    let invalidJson: unknown;
    try {
      mappedValues([v2('registration_monitoring', '[invalid-json')]);
    } catch (error) {
      invalidJson = error;
    }
    expect(invalidJson).toBeInstanceOf(ClinicalOneContractError);
    expect(invalidJson).toMatchObject({
      contractCode:
        'CHOICE_JSON_INVALID_REGISTRATION_MONITORING',
    });
  });

  it('treats empty Clinical One choice envelopes as unanswered values', () => {
    const emptyArray = mappedValues([
      v2('registration_monitoring', '[]'),
      v2('consent_type', '[]', { repeatSequenceNumber: 1 }),
      v2('consent_type', '[{"value":"1","label":"ZERO2 Consent Form"}]', {
        repeatSequenceNumber: 2,
      }),
      v2('consent_monitoring', '[{"value":"2","label":"Pending"}]', {
        repeatSequenceNumber: 2,
      }),
    ]);

    expect(emptyArray.values).not.toHaveProperty(
      'registration_monitoring_status',
    );
    expect(emptyArray.values).toMatchObject({
      main_consent_type: 'ZERO2 Consent Form',
      main_consent_monitoring_status: 'Pending',
    });

    const clearedPlaceholder = mappedValues([
      v2('registration_monitoring', '[{"value":null,"label":null}]'),
    ]);
    expect(clearedPlaceholder.values).not.toHaveProperty(
      'registration_monitoring_status',
    );
  });

  it('does not match a repeat selector whose latest operation removed the value', () => {
    const { values } = mappedValues([
      v2('consent_type', 'ZERO2 Consent Form', {
        repeatSequenceNumber: 1,
        operationType: 'CREATED',
        transactionStart: '2026-07-01T00:00:00.000Z',
      }),
      v2('consent_type', 'ZERO2 Consent Form', {
        repeatSequenceNumber: 1,
        operationType: 'REMOVED',
        transactionStart: '2026-07-02T00:00:00.000Z',
      }),
      v2('consent_monitoring', 'Pending', { repeatSequenceNumber: 1 }),
    ]);

    expect(values).not.toHaveProperty('main_consent_type');
    expect(values).not.toHaveProperty('main_consent_monitoring_status');
  });

  it('selects the tumour-linked patient event and captures V3 verification', () => {
    const { values } = mappedValues(
      [
        v2('tumour_associated', 'No', { repeatSequenceNumber: 1 }),
        v2('registration_cohort', 'Wrong cohort', {
          repeatSequenceNumber: 1,
        }),
        v2('tumour_associated', 'Yes', { repeatSequenceNumber: 2 }),
        v2('registration_cohort', 'Cohort A', { repeatSequenceNumber: 2 }),
        v2('post_registration_completed', 'Yes', {
          repeatSequenceNumber: 2,
        }),
        v2('cohort_still_appropriate', 'No', { repeatSequenceNumber: 2 }),
        v2('updated_cohort', 'Cohort B', { repeatSequenceNumber: 2 }),
      ],
      [
        v3('registration_cohort', 'VERIFIED', { repeatSequenceNumber: 2 }),
        v3('updated_cohort', 'ENTERED', { repeatSequenceNumber: 2 }),
      ],
    );

    expect(values).toMatchObject({
      cohort_at_registration: 'Cohort A',
      cohort_at_registration_verification_status: 'VERIFIED',
      post_registration_cohort_status: 'Yes',
      confirmed_cohort: 'Cohort B',
      confirmed_cohort_verification_status: 'ENTERED',
    });
  });

  it('uses NOT_APPLICABLE when the registration cohort remains appropriate', () => {
    const { values } = mappedValues(
      [
        v2('tumour_associated', 'Yes', { repeatSequenceNumber: 1 }),
        v2('registration_cohort', 'Cohort A', { repeatSequenceNumber: 1 }),
        v2('cohort_still_appropriate', 'Yes', { repeatSequenceNumber: 1 }),
      ],
      [v3('registration_cohort', 'VERIFIED', { repeatSequenceNumber: 1 })],
    );

    expect(values.confirmed_cohort).toBe('Cohort A');
    expect(values.confirmed_cohort_verification_status).toBe('NOT_APPLICABLE');
  });

  it('links tumour and germline dates and verification within sample repeats', () => {
    const { values } = mappedValues(
      [
        v2('specimen_purpose', 'Tumour', { repeatSequenceNumber: 1 }),
        v2('collection_date', null, {
          repeatSequenceNumber: 1,
          dateTimeValueUTC: '2026-07-10T00:00:00.000Z',
        }),
        v2('link_appropriate_event', 'Synthetic link', {
          repeatSequenceNumber: 1,
        }),
        v2('specimen_purpose', 'Germline', { repeatSequenceNumber: 2 }),
        v2('collection_date', null, {
          repeatSequenceNumber: 2,
          dateTimeValueUTC: '2026-07-11T00:00:00.000Z',
        }),
        v2('link_appropriate_event', 'Synthetic link', {
          repeatSequenceNumber: 2,
        }),
      ],
      [
        v3('link_appropriate_event', 'VERIFIED', { repeatSequenceNumber: 1 }),
        v3('link_appropriate_event', 'ENTERED', { repeatSequenceNumber: 2 }),
      ],
    );

    expect(values).toMatchObject({
      tumour_collection_date: new Date('2026-07-10T00:00:00.000Z'),
      tumour_link_verification_status: 'VERIFIED',
      germline_collection_date: new Date('2026-07-11T00:00:00.000Z'),
      germline_link_verification_status: 'ENTERED',
    });
  });

  it('uses source repeat sequence when the associated sequence differs', () => {
    const values = mappedPublishedValues(
      [
        v2('specimen_purpose', 'Tumour', { repeatSequenceNumber: 1 }),
        v2('link_appropriate_event', 'Synthetic link', {
          repeatSequenceNumber: 1,
        }),
      ],
      [v3('link_appropriate_event', 'VERIFIED', { repeatSequenceNumber: 1 })],
      [formAssociation(1, 99)],
    );

    expect(values.tumour_link_verification_status).toBe('VERIFIED');
  });

  it('does not redirect a repeat using associated sequence as fallback', () => {
    const values = mappedPublishedValues(
      [
        v2('specimen_purpose', 'Tumour', { repeatSequenceNumber: 1 }),
        v2('link_appropriate_event', 'Tumour link', {
          repeatSequenceNumber: 1,
        }),
        v2('specimen_purpose', 'Germline', { repeatSequenceNumber: 2 }),
        v2('link_appropriate_event', 'Germline link', {
          repeatSequenceNumber: 2,
        }),
      ],
      [
        v3('link_appropriate_event', 'VERIFIED', { repeatSequenceNumber: 1 }),
        v3('link_appropriate_event', 'ENTERED', { repeatSequenceNumber: 2 }),
      ],
      [formAssociation(2, 1)],
    );

    expect(values.tumour_link_verification_status).toBeUndefined();
    expect(values.germline_link_verification_status).toBe('ENTERED');
  });

  it('fails closed when a mapped association omits source repeat sequence', () => {
    expect(() =>
      mappedPublishedValues(
        [
          v2('specimen_purpose', 'Tumour', { repeatSequenceNumber: 1 }),
          v2('link_appropriate_event', 'Synthetic link', {
            repeatSequenceNumber: 1,
          }),
        ],
        [v3('link_appropriate_event', 'VERIFIED', { repeatSequenceNumber: 1 })],
        [formAssociation(undefined, 1)],
      ),
    ).toThrow(ClinicalOneContractError);
  });

  it('derives registration date only from the earliest CREATED last-name event', () => {
    const { values } = mappedValues([
      v2('registration_last_name', 'Synthetic Last Name', {
        operationType: 'UPDATED',
        transactionStart: '2026-07-05T00:00:00.000Z',
      }),
      v2('registration_last_name', 'Synthetic Last Name', {
        operationType: 'CREATED',
        transactionStart: '2026-07-01T00:00:00.000Z',
      }),
    ]);

    expect(values.registration_date).toEqual(
      new Date('2026-07-01T00:00:00.000Z'),
    );
    expect(JSON.stringify(values)).not.toContain('Synthetic Last Name');
  });

  it('uses versionStart for registration date when transactionStart is absent', () => {
    const { values } = mappedValues([
      v2('registration_last_name', 'Synthetic Last Name', {
        operationType: 'CREATED',
        transactionStart: undefined,
        versionStart: '2026-07-03T04:05:06.000Z',
      }),
    ]);

    expect(values.registration_date).toEqual(
      new Date('2026-07-03T04:05:06.000Z'),
    );
  });

  it('ignores an undocumented timezone-free versionStart fallback', () => {
    const { values } = mappedValues([
      v2('registration_last_name', 'Synthetic Last Name', {
        operationType: 'CREATED',
        transactionStart: undefined,
        versionStart: '2026-07-03T04:05:06.000',
      }),
    ]);

    expect(values).not.toHaveProperty('registration_date');
  });

  it('does not retain an older value when the latest source operation removes it', () => {
    const { values } = mappedValues([
      v2('registration_monitoring', 'Yes', {
        operationType: 'CREATED',
        transactionStart: '2026-07-01T00:00:00.000Z',
      }),
      v2('registration_monitoring', null, {
        operationType: 'REMOVED',
        transactionStart: '2026-07-02T00:00:00.000Z',
      }),
    ]);

    expect(values).not.toHaveProperty('registration_monitoring_status');
  });

  it('derives visit visibility from the association visit without persisting unknown items', () => {
    const centralVisit = source('central_review_cohort').visitId;
    const { observations, values } = mappedValues([], [
      {
        studyVersion: STUDY_VERSION,
        subjectId: SUBJECT_ID,
        eventId: centralVisit,
        formId: 'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB',
        itemId: 'CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC',
        itemR: 'Unmapped synthetic value',
        operationType: 'UPDATED',
      },
    ]);

    expect(values.diagnosis_visit_visible).toBe(true);
    expect(JSON.stringify(observations)).not.toContain('Unmapped synthetic value');
  });

  it('fails on a known item returned under an unexpected form', () => {
    expect(() =>
      mappedValues([
        v2('registration_monitoring', 'Yes', {
          formId: 'FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF',
        }),
      ]),
    ).toThrow(ClinicalOneContractError);
  });

  it('rejects an unmapped subject study version', () => {
    expect(() =>
      mapClinicalOneObservations(mapping, {
        studyVersion: '9.9.9',
        items: [],
        associationDataElements: [],
        formAssociations: [],
      }),
    ).toThrow(/study version is not mapped/);
  });

  it('builds a whitelisted subject snapshot without copying unrelated identity data', () => {
    const snapshot = mapClinicalOneSubjectSnapshot(mapping, {
      subject: {
        id: SUBJECT_ID,
        subjectNumber: 'SYNTHETIC-0001',
        screeningNumber: 'SYNTHETIC-SCREEN-0001',
        siteId: 'D'.repeat(32),
        studyVersion: STUDY_VERSION,
        state: 'Enrolled',
        stateDate: '2026-07-01T00:00:00.000Z',
        sourceTimeStamp: '2026-07-02T00:00:00.000Z',
        dateOfBirth: '2000-01-01',
      } as any,
      items: [v2('registration_monitoring', 'Yes')],
      associationDataElements: [],
      formAssociations: [],
    });

    expect(snapshot).toMatchObject({
      c1SubjectId: SUBJECT_ID,
      subjectNumber: 'SYNTHETIC-0001',
      studyVersion: STUDY_VERSION,
      subjectState: 'Enrolled',
      subjectStateDate: new Date('2026-07-01T00:00:00.000Z'),
      sourceUpdatedAt: new Date('2026-07-02T00:00:00.000Z'),
    });
    expect(JSON.stringify(snapshot)).not.toContain('2000-01-01');
  });
});
