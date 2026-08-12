import { loadClinicalOneConfig } from './clinical-one.config';
import { ClinicalOneConfigError } from './clinical-one.errors';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const VALID_ENVIRONMENT: NodeJS.ProcessEnv = {
  CLINICAL_ONE_DOMAIN: 'https://zero2.clinicalone.oraclecloud.com',
  CLINICAL_ONE_STUDY_ID: 'ABCDEF1234567890ABCDEF1234567890',
  CLINICAL_ONE_MODE: 'test',
  CLINICAL_ONE_TOKEN_URL:
    'https://tenant.iams.hs.ocs.oraclecloud.com/ms_oauth/oauth2/endpoints/zero2/tokens',
  CLINICAL_ONE_SCOPE: 'zero2.ec-dc-svc.all zero2.ec-dataintegration-svc.all',
  CLINICAL_ONE_CLIENT_ID: 'client-id',
  CLINICAL_ONE_CLIENT_SECRET: 'client-secret',
};

describe('Clinical One configuration', () => {
  const credentialDirectory = mkdtempSync(join(tmpdir(), 'zero2-c1-config-'));
  const credentialPath = join(credentialDirectory, 'clinical_one.json');

  afterAll(() => {
    rmSync(credentialDirectory, { recursive: true, force: true });
  });

  it('loads a validated, test-mode configuration', () => {
    const config = loadClinicalOneConfig(VALID_ENVIRONMENT);

    expect(config.apiBaseUrl.toString()).toBe(
      'https://zero2.clinicalone.oraclecloud.com/',
    );
    expect(config.mode).toBe('test');
    expect(config.newSubjectEvent).toBe('Enrolled');
    expect(config.requestTimeoutMs).toBe(30_000);
    expect(config.itemIdsPerRequest).toBe(50);
  });

  it('accepts explicit host allowlists and safe runtime limits', () => {
    const config = loadClinicalOneConfig({
      ...VALID_ENVIRONMENT,
      CLINICAL_ONE_ALLOWED_API_HOSTS:
        'zero2.clinicalone.oraclecloud.com,backup.clinicalone.oraclecloud.com',
      CLINICAL_ONE_ALLOWED_TOKEN_HOSTS: 'tenant.iams.hs.ocs.oraclecloud.com',
      CLINICAL_ONE_REQUEST_TIMEOUT_MS: '10000',
      MAX_C1_RETRIES: '2',
      C1_ITEM_IDS_PER_REQUEST: '25',
      C1_NEW_SUBJECT_EVENT: 'New',
    });

    expect(config.allowedApiHosts.has('backup.clinicalone.oraclecloud.com')).toBe(true);
    expect(config.requestTimeoutMs).toBe(10_000);
    expect(config.maxRetries).toBe(2);
    expect(config.itemIdsPerRequest).toBe(25);
    expect(config.newSubjectEvent).toBe('New');
  });

  it('loads the exact two-key external credential file for the normal runtime', () => {
    writeFileSync(
      credentialPath,
      JSON.stringify({ clientId: 'file-client', clientSecret: 'file-secret' }),
      'utf8',
    );
    const environment = {
      ...VALID_ENVIRONMENT,
      CLINICAL_ONE_CLIENT_ID: '',
      CLINICAL_ONE_CLIENT_SECRET: '',
      C1_CREDENTIAL_FILE: credentialPath,
    };

    const config = loadClinicalOneConfig(environment);

    expect(config.clientId).toBe('file-client');
    expect(config.clientSecret).toBe('file-secret');
  });

  it('uses the administrator runtime store only when the feature is explicitly enabled', () => {
    writeFileSync(
      credentialPath,
      JSON.stringify({ clientId: 'admin-client', clientSecret: 'admin-secret' }),
      'utf8',
    );
    const config = loadClinicalOneConfig({
      ...VALID_ENVIRONMENT,
      CLINICAL_ONE_CLIENT_ID: '',
      CLINICAL_ONE_CLIENT_SECRET: '',
      C1_ADMIN_CREDENTIALS_ENABLED: 'true',
      C1_ADMIN_CREDENTIAL_STORE: credentialPath,
    });

    expect(config.clientId).toBe('admin-client');
    expect(config.clientSecret).toBe('admin-secret');
  });

  it('does not select the administrator runtime store while the feature is disabled', () => {
    writeFileSync(
      credentialPath,
      JSON.stringify({ clientId: 'disabled-client', clientSecret: 'disabled-secret' }),
      'utf8',
    );

    expect(() =>
      loadClinicalOneConfig({
        ...VALID_ENVIRONMENT,
        CLINICAL_ONE_CLIENT_ID: '',
        CLINICAL_ONE_CLIENT_SECRET: '',
        C1_ADMIN_CREDENTIALS_ENABLED: 'false',
        C1_ADMIN_CREDENTIAL_STORE: credentialPath,
      }),
    ).toThrow('Clinical One credentials must be configured');
  });

  it('rejects ambiguous runtime credential sources without exposing either value', () => {
    const secret = 'environment-secret-must-not-leak';
    let failure: unknown;
    try {
      loadClinicalOneConfig({
        ...VALID_ENVIRONMENT,
        CLINICAL_ONE_CLIENT_SECRET: secret,
        C1_CREDENTIAL_FILE: credentialPath,
      });
    } catch (error) {
      failure = error;
    }

    expect(failure).toBeInstanceOf(ClinicalOneConfigError);
    expect(String(failure)).not.toContain(secret);
  });

  it.each([
    ['an HTTP API URL', { CLINICAL_ONE_DOMAIN: 'http://example.test' }],
    ['a non-uppercase study ID', { CLINICAL_ONE_STUDY_ID: 'abcdef1234567890abcdef1234567890' }],
    ['an unsupported mode', { CLINICAL_ONE_MODE: 'production' }],
    ['comma-delimited scopes', { CLINICAL_ONE_SCOPE: 'zero2.one,zero2.two' }],
    ['an unlisted API host', { CLINICAL_ONE_ALLOWED_API_HOSTS: 'different.example.test' }],
    ['an unsupported new-subject event', { C1_NEW_SUBJECT_EVENT: 'Randomized' }],
  ])('rejects %s', (_label, override) => {
    expect(() => loadClinicalOneConfig({ ...VALID_ENVIRONMENT, ...override })).toThrow(
      ClinicalOneConfigError,
    );
  });

  it('does not expose a configured secret in validation errors', () => {
    const secret = 'do-not-leak-this-secret';
    let error: unknown;
    try {
      loadClinicalOneConfig({
        ...VALID_ENVIRONMENT,
        CLINICAL_ONE_DOMAIN: 'invalid-url',
        CLINICAL_ONE_CLIENT_SECRET: secret,
      });
    } catch (caught) {
      error = caught;
    }

    expect(String(error)).not.toContain(secret);
  });
});
