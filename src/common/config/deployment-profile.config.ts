export const ZERO2_DEPLOYMENT_PROFILES = [
  'DEVELOPMENT',
  'UAT',
  'CUSTOMER',
] as const;

export type Zero2DeploymentProfile =
  (typeof ZERO2_DEPLOYMENT_PROFILES)[number];

export const ZERO2_CUSTOMER_MAPPING_VERSION =
  'zero2-test-stage1-1.0.0.37-v6';

export function getZero2DeploymentProfile(
  environment: NodeJS.ProcessEnv = process.env,
): Zero2DeploymentProfile {
  const raw = environment.ZERO2_DEPLOYMENT_PROFILE?.trim().toUpperCase();
  if (!raw) return 'UAT';
  if (
    !ZERO2_DEPLOYMENT_PROFILES.includes(raw as Zero2DeploymentProfile)
  ) {
    throw new Error(
      'ZERO2_DEPLOYMENT_PROFILE must be DEVELOPMENT, UAT, or CUSTOMER',
    );
  }
  return raw as Zero2DeploymentProfile;
}

export function isCustomerDeploymentProfile(
  environment: NodeJS.ProcessEnv = process.env,
): boolean {
  return getZero2DeploymentProfile(environment) === 'CUSTOMER';
}

export function customerProfileSafetyViolations(
  environment: NodeJS.ProcessEnv = process.env,
): string[] {
  if (!isCustomerDeploymentProfile(environment)) return [];

  const violations: string[] = [];
  const exact = (name: string) => environment[name]?.trim() ?? '';
  const expected = (name: string, value: string) => {
    if (exact(name).toLowerCase() !== value.toLowerCase()) {
      violations.push(`${name}_MUST_BE_${value.toUpperCase()}`);
    }
  };
  const disabled = (name: string) => expected(name, 'false');
  const empty = (name: string) => {
    if (exact(name)) violations.push(`${name}_MUST_BE_EMPTY`);
  };

  expected('NODE_ENV', 'production');
  expected('ENABLE_API_DOCS', 'false');
  expected('C1_ADMIN_CREDENTIALS_ENABLED', 'true');
  expected('C1_API_SYNC_ENABLED', 'true');
  expected('C1_SYNC_SOURCE', 'API');
  expected('C1_SYNC_MAPPING_VERSION', ZERO2_CUSTOMER_MAPPING_VERSION);
  disabled('C1_SYNC_SCHEDULE_ENABLED');
  disabled('C1_UAT_ACTIVE');
  disabled('C1_APPROVED_SUBJECT_UAT_ACTIVE');
  disabled('C1_LIVE_DEMO_SUBJECT_SCOPE_ACTIVE');
  empty('C1_UAT_APPROVED_SUBJECT_NUMBER');
  empty('C1_LIVE_DEMO_SUBJECT_NUMBER');
  empty('C1_LIVE_DEMO_SUBJECT_SCOPE_ACKNOWLEDGE');
  empty('C1_SYNC_UAT_ACCEPTANCE_ID');
  empty('C1_SYNC_UAT_ACCEPTANCE_FINGERPRINT');
  empty('DEMO_USER_PASSWORD');
  empty('CLINICAL_ONE_CLIENT_ID');
  empty('CLINICAL_ONE_CLIENT_SECRET');
  empty('C1_CREDENTIAL_FILE');
  return violations;
}
