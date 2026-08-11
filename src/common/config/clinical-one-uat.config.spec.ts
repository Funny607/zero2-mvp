import {
  controlledClinicalOneApprovedSubjectUatState,
  controlledClinicalOneLiveDemoSubjectState,
  controlledClinicalOneUatState,
} from './clinical-one-uat.config';

const validEnvironment = (): NodeJS.ProcessEnv => ({
  NODE_ENV: 'test',
  C1_UAT_ACTIVE: 'true',
  C1_API_SYNC_ENABLED: 'true',
  C1_SYNC_SOURCE: 'API',
  C1_SYNC_STUDY_ID: '6CB2D67E502542918EEE047B62361193',
  C1_SYNC_MODE: 'test',
  CLINICAL_ONE_MODE: 'test',
  C1_SYNC_MAPPING_VERSION: 'zero2-test-stage1-1.0.0.37-v6',
  C1_SYNC_SCHEDULE_ENABLED: 'false',
  C1_SYNC_MAX_WINDOW_MINUTES: '60',
  C1_SYNC_UAT_ACCEPTANCE_ID: '',
  C1_SYNC_UAT_ACCEPTANCE_FINGERPRINT: '',
  JOB_MAX_ATTEMPTS: '1',
  MAX_C1_RETRIES: '1',
});

describe('controlled Clinical One UAT configuration', () => {
  it('is inactive unless the dedicated marker is requested', () => {
    expect(controlledClinicalOneUatState({})).toEqual({
      requested: false,
      valid: false,
      reason: null,
    });
  });

  it('accepts only the narrow local TEST-tenant Batch 7I profile', () => {
    expect(controlledClinicalOneUatState(validEnvironment())).toEqual({
      requested: true,
      valid: true,
      reason: null,
    });
  });

  it.each([
    ['NODE_ENV', 'production'],
    ['C1_SYNC_MODE', 'active'],
    ['C1_SYNC_SCHEDULE_ENABLED', 'true'],
    ['C1_SYNC_MAPPING_VERSION', 'zero2-test-stage1-1.0.0.37-v1'],
    ['JOB_MAX_ATTEMPTS', '2'],
    ['C1_SYNC_MAX_WINDOW_MINUTES', '61'],
    ['C1_SYNC_UAT_ACCEPTANCE_ID', 'already-selected'],
  ])('rejects an unsafe %s=%s override', (name, value) => {
    expect(
      controlledClinicalOneUatState({
        ...validEnvironment(),
        [name]: value,
      }),
    ).toMatchObject({
      requested: true,
      valid: false,
      reason: 'CONTROLLED_UAT_CONFIGURATION_INVALID',
    });
  });

  it('accepts only one exact approved TEST subject in the separate Batch 7K profile', () => {
    const environment = {
      ...validEnvironment(),
      C1_UAT_ACTIVE: 'false',
      C1_APPROVED_SUBJECT_UAT_ACTIVE: 'true',
      C1_UAT_APPROVED_SUBJECT_NUMBER: 'Z08-0001',
    };
    expect(controlledClinicalOneApprovedSubjectUatState(environment)).toEqual({
      requested: true,
      valid: true,
      reason: null,
    });
    expect(
      controlledClinicalOneApprovedSubjectUatState({
        ...environment,
        C1_UAT_APPROVED_SUBJECT_NUMBER: '',
      }),
    ).toMatchObject({
      requested: true,
      valid: false,
      reason: 'APPROVED_SUBJECT_UAT_CONFIGURATION_INVALID',
    });
    expect(
      controlledClinicalOneApprovedSubjectUatState({
        ...environment,
        C1_UAT_ACTIVE: 'true',
      }),
    ).toMatchObject({ requested: true, valid: false });
  });

  it('accepts a customer-authorised one-subject live TEST demonstration scope', () => {
    const environment: NodeJS.ProcessEnv = {
      ...validEnvironment(),
      C1_UAT_ACTIVE: 'false',
      C1_SYNC_UAT_ACCEPTANCE_ID: 'zero2-live-demo-20260810',
      C1_SYNC_UAT_ACCEPTANCE_FINGERPRINT: 'a'.repeat(64),
      C1_LIVE_DEMO_SUBJECT_SCOPE_ACTIVE: 'true',
      C1_LIVE_DEMO_SUBJECT_NUMBER: 'TEST-SUBJECT-140',
      C1_LIVE_DEMO_SUBJECT_SCOPE_ACKNOWLEDGE:
        'LIMIT_ZERO2_LIVE_DEMO_TO_APPROVED_SUBJECT',
    };
    expect(controlledClinicalOneLiveDemoSubjectState(environment)).toEqual({
      requested: true,
      valid: true,
      reason: null,
      subjectNumber: 'TEST-SUBJECT-140',
    });
  });

  it.each([
    ['NODE_ENV', 'production'],
    ['C1_SYNC_MODE', 'active'],
    ['C1_LIVE_DEMO_SUBJECT_NUMBER', ''],
    ['C1_SYNC_UAT_ACCEPTANCE_ID', ''],
    ['C1_LIVE_DEMO_SUBJECT_SCOPE_ACKNOWLEDGE', ''],
  ])('rejects an unsafe live-demo %s=%s override', (name, value) => {
    expect(
      controlledClinicalOneLiveDemoSubjectState({
        ...validEnvironment(),
        C1_UAT_ACTIVE: 'false',
        C1_SYNC_UAT_ACCEPTANCE_ID: 'zero2-live-demo-20260810',
        C1_SYNC_UAT_ACCEPTANCE_FINGERPRINT: 'a'.repeat(64),
        C1_LIVE_DEMO_SUBJECT_SCOPE_ACTIVE: 'true',
        C1_LIVE_DEMO_SUBJECT_NUMBER: 'TEST-SUBJECT-140',
        C1_LIVE_DEMO_SUBJECT_SCOPE_ACKNOWLEDGE:
          'LIMIT_ZERO2_LIVE_DEMO_TO_APPROVED_SUBJECT',
        [name]: value,
      }),
    ).toMatchObject({
      requested: true,
      valid: false,
      reason: 'LIVE_DEMO_SUBJECT_SCOPE_CONFIGURATION_INVALID',
      subjectNumber: null,
    });
  });
});
