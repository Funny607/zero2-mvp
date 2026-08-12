import {
  customerProfileSafetyViolations,
  getZero2DeploymentProfile,
} from './deployment-profile.config';

describe('ZERO2 deployment profile', () => {
  it('keeps legacy and test execution on the UAT policy unless explicitly selected', () => {
    expect(getZero2DeploymentProfile({})).toBe('UAT');
    expect(getZero2DeploymentProfile({ ZERO2_DEPLOYMENT_PROFILE: 'development' }))
      .toBe('DEVELOPMENT');
  });

  it('accepts a secret-free customer profile with capabilities on and schedule stopped', () => {
    expect(customerProfileSafetyViolations({
      ZERO2_DEPLOYMENT_PROFILE: 'CUSTOMER',
      NODE_ENV: 'production',
      ENABLE_API_DOCS: 'false',
      C1_ADMIN_CREDENTIALS_ENABLED: 'true',
      C1_API_SYNC_ENABLED: 'true',
      C1_SYNC_SOURCE: 'API',
      C1_SYNC_MAPPING_VERSION: 'zero2-test-stage1-1.0.0.37-v6',
      C1_SYNC_SCHEDULE_ENABLED: 'false',
      C1_UAT_ACTIVE: 'false',
      C1_APPROVED_SUBJECT_UAT_ACTIVE: 'false',
      C1_LIVE_DEMO_SUBJECT_SCOPE_ACTIVE: 'false',
      C1_UAT_APPROVED_SUBJECT_NUMBER: '',
      C1_LIVE_DEMO_SUBJECT_NUMBER: '',
      C1_LIVE_DEMO_SUBJECT_SCOPE_ACKNOWLEDGE: '',
      C1_SYNC_UAT_ACCEPTANCE_ID: '',
      C1_SYNC_UAT_ACCEPTANCE_FINGERPRINT: '',
      DEMO_USER_PASSWORD: '',
      CLINICAL_ONE_CLIENT_ID: '',
      CLINICAL_ONE_CLIENT_SECRET: '',
      C1_CREDENTIAL_FILE: '',
    })).toEqual([]);
  });

  it('rejects test gates, embedded credentials, demo users, and a running initial schedule', () => {
    const violations = customerProfileSafetyViolations({
      ZERO2_DEPLOYMENT_PROFILE: 'CUSTOMER',
      NODE_ENV: 'development',
      ENABLE_API_DOCS: 'true',
      C1_ADMIN_CREDENTIALS_ENABLED: 'false',
      C1_API_SYNC_ENABLED: 'false',
      C1_SYNC_SOURCE: 'FIXTURE',
      C1_SYNC_MAPPING_VERSION: 'fixture-v1',
      C1_SYNC_SCHEDULE_ENABLED: 'true',
      C1_UAT_ACTIVE: 'true',
      C1_APPROVED_SUBJECT_UAT_ACTIVE: 'false',
      C1_LIVE_DEMO_SUBJECT_SCOPE_ACTIVE: 'false',
      C1_UAT_APPROVED_SUBJECT_NUMBER: 'subject',
      C1_LIVE_DEMO_SUBJECT_NUMBER: '',
      C1_LIVE_DEMO_SUBJECT_SCOPE_ACKNOWLEDGE: '',
      C1_SYNC_UAT_ACCEPTANCE_ID: 'acceptance',
      C1_SYNC_UAT_ACCEPTANCE_FINGERPRINT: '',
      DEMO_USER_PASSWORD: 'Password123!',
      CLINICAL_ONE_CLIENT_ID: 'client',
      CLINICAL_ONE_CLIENT_SECRET: 'secret',
      C1_CREDENTIAL_FILE: 'credentials.json',
    });
    expect(violations).toEqual(expect.arrayContaining([
      'NODE_ENV_MUST_BE_PRODUCTION',
      'C1_SYNC_SOURCE_MUST_BE_API',
      'C1_SYNC_SCHEDULE_ENABLED_MUST_BE_FALSE',
      'C1_UAT_ACTIVE_MUST_BE_FALSE',
      'C1_SYNC_UAT_ACCEPTANCE_ID_MUST_BE_EMPTY',
      'DEMO_USER_PASSWORD_MUST_BE_EMPTY',
      'CLINICAL_ONE_CLIENT_SECRET_MUST_BE_EMPTY',
      'C1_CREDENTIAL_FILE_MUST_BE_EMPTY',
    ]));
  });
});
