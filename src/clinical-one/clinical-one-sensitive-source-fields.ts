import { ValueType } from '@prisma/client';

export const CLINICAL_ONE_SENSITIVE_MAPPING_VERSION =
  'zero2-test-stage1-1.0.0.37-v6';

export const CLINICAL_ONE_SENSITIVE_OBSERVATION_DEFINITIONS = Object.freeze([
  { fieldKey: 'sensitive_first_name', valueType: ValueType.TEXT },
  { fieldKey: 'sensitive_last_name', valueType: ValueType.TEXT },
  { fieldKey: 'sensitive_date_of_birth', valueType: ValueType.DATE },
  { fieldKey: 'sensitive_hospital_mrn', valueType: ValueType.TEXT },
  { fieldKey: 'sensitive_phone_number', valueType: ValueType.TEXT },
  { fieldKey: 'sensitive_email_address', valueType: ValueType.TEXT },
  { fieldKey: 'sensitive_address_town_city', valueType: ValueType.TEXT },
  { fieldKey: 'sensitive_state_country', valueType: ValueType.TEXT },
  { fieldKey: 'sensitive_state_country_other', valueType: ValueType.TEXT },
  { fieldKey: 'sensitive_postcode', valueType: ValueType.TEXT },
  { fieldKey: 'sensitive_current_hospital', valueType: ValueType.TEXT },
  { fieldKey: 'sensitive_current_hospital_other', valueType: ValueType.TEXT },
  { fieldKey: 'sensitive_current_oncologist', valueType: ValueType.TEXT },
  {
    fieldKey: 'sensitive_current_oncologist_email',
    valueType: ValueType.TEXT,
  },
] as const);

export type ClinicalOneSensitiveObservationKey =
  (typeof CLINICAL_ONE_SENSITIVE_OBSERVATION_DEFINITIONS)[number]['fieldKey'];

const DEFINITION_BY_KEY = new Map<string, ValueType>(
  CLINICAL_ONE_SENSITIVE_OBSERVATION_DEFINITIONS.map((definition) => [
    definition.fieldKey,
    definition.valueType,
  ]),
);

export const CLINICAL_ONE_SENSITIVE_OBSERVATION_KEYS = Object.freeze(
  CLINICAL_ONE_SENSITIVE_OBSERVATION_DEFINITIONS.map(
    (definition) => definition.fieldKey,
  ),
);

export function clinicalOneSensitiveObservationValueType(
  fieldKey: string,
): ValueType | null {
  return DEFINITION_BY_KEY.get(fieldKey) ?? null;
}

export function isClinicalOneSensitiveObservationKey(
  fieldKey: string,
): fieldKey is ClinicalOneSensitiveObservationKey {
  return DEFINITION_BY_KEY.has(fieldKey);
}

type CsvSource = {
  visitTitle: string;
  formTitle: string;
  questionLabel: string;
};

export type ClinicalOneSensitiveProfileFieldDefinition = {
  key: string;
  label: string;
  section: 'IDENTITY' | 'CONTACT' | 'CARE_TEAM';
  valueType: ValueType;
  observationKeys: readonly ClinicalOneSensitiveObservationKey[];
  csvSources: readonly CsvSource[];
};

const registrationSource = (questionLabel: string): CsvSource => ({
  visitTitle: 'Registration',
  formTitle: 'Patient Demographics',
  questionLabel,
});

const contactSource = (questionLabel: string): CsvSource => ({
  visitTitle: 'General Patient Information Log',
  formTitle: 'Patient Contact Details',
  questionLabel,
});

const careTeamSource = (questionLabel: string): CsvSource => ({
  visitTitle: 'General Patient Information Log',
  formTitle: 'Current hospital/clinician details',
  questionLabel,
});

export const CLINICAL_ONE_SENSITIVE_PROFILE_FIELDS: readonly ClinicalOneSensitiveProfileFieldDefinition[] =
  Object.freeze([
    {
      key: 'firstName',
      label: 'First name',
      section: 'IDENTITY',
      valueType: ValueType.TEXT,
      observationKeys: ['sensitive_first_name'],
      csvSources: [registrationSource('First name')],
    },
    {
      key: 'lastName',
      label: 'Last name',
      section: 'IDENTITY',
      valueType: ValueType.TEXT,
      observationKeys: ['sensitive_last_name'],
      csvSources: [registrationSource('Last name')],
    },
    {
      key: 'dateOfBirth',
      label: 'Date of birth',
      section: 'IDENTITY',
      valueType: ValueType.DATE,
      observationKeys: ['sensitive_date_of_birth'],
      csvSources: [registrationSource('Date of birth')],
    },
    {
      key: 'hospitalMrn',
      label: 'Hospital MRN',
      section: 'IDENTITY',
      valueType: ValueType.TEXT,
      observationKeys: ['sensitive_hospital_mrn'],
      csvSources: [registrationSource('Hospital MRN')],
    },
    {
      key: 'phoneNumber',
      label: 'Phone number',
      section: 'CONTACT',
      valueType: ValueType.TEXT,
      observationKeys: ['sensitive_phone_number'],
      csvSources: [contactSource('Phone number')],
    },
    {
      key: 'emailAddress',
      label: 'Email address',
      section: 'CONTACT',
      valueType: ValueType.TEXT,
      observationKeys: ['sensitive_email_address'],
      csvSources: [contactSource('Email address')],
    },
    {
      key: 'addressTownCity',
      label: 'Town, suburb or city',
      section: 'CONTACT',
      valueType: ValueType.TEXT,
      observationKeys: ['sensitive_address_town_city'],
      csvSources: [
        contactSource("Patient's address at registration: Town, suburb, or city"),
      ],
    },
    {
      key: 'stateCountry',
      label: 'State or country',
      section: 'CONTACT',
      valueType: ValueType.TEXT,
      observationKeys: [
        'sensitive_state_country_other',
        'sensitive_state_country',
      ],
      csvSources: [
        contactSource(
          "Specify the patient's state or country at registration",
        ),
        contactSource("Patient's address at registration: State or country"),
      ],
    },
    {
      key: 'postcode',
      label: 'Postcode',
      section: 'CONTACT',
      valueType: ValueType.TEXT,
      observationKeys: ['sensitive_postcode'],
      csvSources: [
        contactSource("Patient's address at registration: Postcode"),
      ],
    },
    {
      key: 'currentHospital',
      label: 'Current treating hospital',
      section: 'CARE_TEAM',
      valueType: ValueType.TEXT,
      observationKeys: [
        'sensitive_current_hospital_other',
        'sensitive_current_hospital',
      ],
      csvSources: [
        careTeamSource('Specify the current treating hospital'),
        careTeamSource('Current treating hospital'),
      ],
    },
    {
      key: 'currentOncologist',
      label: 'Current treating oncologist',
      section: 'CARE_TEAM',
      valueType: ValueType.TEXT,
      observationKeys: ['sensitive_current_oncologist'],
      csvSources: [careTeamSource('Name of current treating oncologist')],
    },
    {
      key: 'currentOncologistEmail',
      label: 'Current treating oncologist email',
      section: 'CARE_TEAM',
      valueType: ValueType.TEXT,
      observationKeys: ['sensitive_current_oncologist_email'],
      csvSources: [
        careTeamSource('Email address of current treating oncologist'),
      ],
    },
  ]);
