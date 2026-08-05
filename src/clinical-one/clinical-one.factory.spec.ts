import { ClinicalOneConfigError } from './clinical-one.errors';
import { ClinicalOneClientFactory } from './clinical-one.factory';

const environment = {
  CLINICAL_ONE_DOMAIN: 'https://zero2.clinicalone.oraclecloud.com',
  CLINICAL_ONE_STUDY_ID: 'ABCDEF1234567890ABCDEF1234567890',
  CLINICAL_ONE_MODE: 'test',
  CLINICAL_ONE_TOKEN_URL:
    'https://tenant.iams.hs.ocs.oraclecloud.com/oauth2/tokens',
  CLINICAL_ONE_SCOPE: 'zero2.ec-dc-svc.all',
  CLINICAL_ONE_CLIENT_ID: 'client-id',
  CLINICAL_ONE_CLIENT_SECRET: 'client-secret',
};

describe('ClinicalOneClientFactory.createFor', () => {
  it('creates a client only for the configured study and mode', () => {
    const factory = new ClinicalOneClientFactory();

    expect(
      factory.createFor(
        environment.CLINICAL_ONE_STUDY_ID,
        'test',
        environment,
      ),
    ).toBeDefined();
    expect(() =>
      factory.createFor(
        'FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF',
        'test',
        environment,
      ),
    ).toThrow(ClinicalOneConfigError);
    expect(() =>
      factory.createFor(
        environment.CLINICAL_ONE_STUDY_ID,
        'training',
        environment,
      ),
    ).toThrow(ClinicalOneConfigError);
  });
});
