import { ClinicalOneConfigError } from './clinical-one.errors';
import { createHash } from 'node:crypto';
import {
  ClinicalOneProbeCredentialError,
  loadClinicalOneCredentialFileSync,
} from './clinical-one-probe-credentials';
import {
  CLINICAL_ONE_MODES,
  ClinicalOneConfig,
  ClinicalOneMode,
  ClinicalOneNewSubjectEvent,
  ZERO2_NEW_SUBJECT_EVENTS,
} from './clinical-one.types';

const STUDY_ID_PATTERN = /^[A-F0-9]{32}$/;

export type ClinicalOneCredentialSource =
  | 'ENVIRONMENT'
  | 'EXPLICIT_FILE'
  | 'ADMIN_RUNTIME_FILE';

export type EffectiveClinicalOneCredentials = {
  clientId: string;
  clientSecret: string;
  source: ClinicalOneCredentialSource;
  credentialFile: string | null;
  versionFingerprint: string;
};

function required(environment: NodeJS.ProcessEnv, name: string): string {
  const value = environment[name]?.trim();
  if (!value) {
    throw new ClinicalOneConfigError(`${name} must be configured before Clinical One is used`);
  }
  return value;
}

function parseUrl(raw: string, name: string, allowPath: boolean): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new ClinicalOneConfigError(`${name} must be a valid HTTPS URL`);
  }
  if (url.protocol !== 'https:') {
    throw new ClinicalOneConfigError(`${name} must use HTTPS`);
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new ClinicalOneConfigError(`${name} cannot contain credentials, query, or fragment`);
  }
  if (!allowPath && url.pathname !== '/') {
    throw new ClinicalOneConfigError(`${name} must be an origin without a path`);
  }
  return url;
}

function parseHostList(raw: string | undefined, fallback: string, name: string): Set<string> {
  const hosts = (raw?.trim() || fallback)
    .split(',')
    .map((host) => host.trim().toLowerCase())
    .filter(Boolean);
  if (hosts.length === 0 || hosts.some((host) => !/^[a-z0-9.-]+$/.test(host))) {
    throw new ClinicalOneConfigError(`${name} must contain comma-separated hostnames`);
  }
  return new Set(hosts);
}

function parseInteger(
  environment: NodeJS.ProcessEnv,
  name: string,
  fallback: number,
  minimum: number,
  maximum: number,
): number {
  const raw = environment[name]?.trim();
  const value = raw ? Number(raw) : fallback;
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) {
    throw new ClinicalOneConfigError(`${name} must be an integer from ${minimum} to ${maximum}`);
  }
  return value;
}

export function loadEffectiveClinicalOneCredentials(
  environment: NodeJS.ProcessEnv = process.env,
  options: { repositoryRoot?: string } = {},
): EffectiveClinicalOneCredentials {
  const environmentClientId = environment.CLINICAL_ONE_CLIENT_ID?.trim() ?? '';
  const environmentClientSecret =
    environment.CLINICAL_ONE_CLIENT_SECRET?.trim() ?? '';
  const explicitCredentialFile = environment.C1_CREDENTIAL_FILE?.trim() ?? '';
  const administratorCredentialStore =
    environment.C1_ADMIN_CREDENTIAL_STORE?.trim() ?? '';
  const administratorCredentialManagementEnabled =
    environment.C1_ADMIN_CREDENTIALS_ENABLED?.trim().toLowerCase() === 'true';

  if ((environmentClientId.length > 0) !== (environmentClientSecret.length > 0)) {
    throw new ClinicalOneConfigError('Clinical One environment credentials are incomplete');
  }
  if (explicitCredentialFile && environmentClientId && environmentClientSecret) {
    throw new ClinicalOneConfigError('Clinical One credential sources conflict');
  }

  let clientId = environmentClientId;
  let clientSecret = environmentClientSecret;
  let source: ClinicalOneCredentialSource = 'ENVIRONMENT';
  let credentialFile: string | null = null;
  if (!clientId && !clientSecret) {
    credentialFile = explicitCredentialFile ||
      (administratorCredentialManagementEnabled ? administratorCredentialStore : '') ||
      null;
    if (!credentialFile) {
      throw new ClinicalOneConfigError(
        'Clinical One credentials must be configured before Clinical One is used',
      );
    }
    source = explicitCredentialFile ? 'EXPLICIT_FILE' : 'ADMIN_RUNTIME_FILE';
    try {
      const credentials = loadClinicalOneCredentialFileSync({
        repositoryRoot: options.repositoryRoot ?? process.cwd(),
        credentialPath: credentialFile,
      });
      clientId = credentials.clientId;
      clientSecret = credentials.clientSecret;
    } catch (error) {
      const code =
        error instanceof ClinicalOneProbeCredentialError
          ? error.code
          : 'CREDENTIAL_FILE_INVALID_JSON';
      throw new ClinicalOneConfigError(
        `Clinical One credential file is invalid (${code})`,
      );
    }
  }

  return {
    clientId,
    clientSecret,
    source,
    credentialFile,
    versionFingerprint: createHash('sha256')
      .update(clientId, 'utf8')
      .update('\0', 'utf8')
      .update(clientSecret, 'utf8')
      .digest('hex'),
  };
}

export function loadClinicalOneConfig(
  environment: NodeJS.ProcessEnv = process.env,
  options: { repositoryRoot?: string } = {},
): ClinicalOneConfig {
  const apiBaseUrl = parseUrl(
    required(environment, 'CLINICAL_ONE_DOMAIN'),
    'CLINICAL_ONE_DOMAIN',
    false,
  );
  const tokenUrl = parseUrl(
    required(environment, 'CLINICAL_ONE_TOKEN_URL'),
    'CLINICAL_ONE_TOKEN_URL',
    true,
  );
  const studyId = required(environment, 'CLINICAL_ONE_STUDY_ID');
  if (!STUDY_ID_PATTERN.test(studyId)) {
    throw new ClinicalOneConfigError(
      'CLINICAL_ONE_STUDY_ID must be a 32-character uppercase hexadecimal ID',
    );
  }

  const mode = required(environment, 'CLINICAL_ONE_MODE') as ClinicalOneMode;
  if (!CLINICAL_ONE_MODES.includes(mode)) {
    throw new ClinicalOneConfigError('CLINICAL_ONE_MODE must be active, test, or training');
  }

  const scopeTokens = required(environment, 'CLINICAL_ONE_SCOPE').split(/\s+/).filter(Boolean);
  if (
    scopeTokens.length === 0 ||
    scopeTokens.some((scope) => !/^[A-Za-z0-9_.:-]+$/.test(scope))
  ) {
    throw new ClinicalOneConfigError(
      'CLINICAL_ONE_SCOPE must contain valid space-delimited OAuth scopes',
    );
  }

  const allowedApiHosts = parseHostList(
    environment.CLINICAL_ONE_ALLOWED_API_HOSTS,
    apiBaseUrl.hostname,
    'CLINICAL_ONE_ALLOWED_API_HOSTS',
  );
  const allowedTokenHosts = parseHostList(
    environment.CLINICAL_ONE_ALLOWED_TOKEN_HOSTS,
    tokenUrl.hostname,
    'CLINICAL_ONE_ALLOWED_TOKEN_HOSTS',
  );
  if (!allowedApiHosts.has(apiBaseUrl.hostname.toLowerCase())) {
    throw new ClinicalOneConfigError('CLINICAL_ONE_DOMAIN host is not in the API host allowlist');
  }
  if (!allowedTokenHosts.has(tokenUrl.hostname.toLowerCase())) {
    throw new ClinicalOneConfigError('CLINICAL_ONE_TOKEN_URL host is not in the token host allowlist');
  }

  const newSubjectEvent = (environment.C1_NEW_SUBJECT_EVENT?.trim() ||
    'Enrolled') as ClinicalOneNewSubjectEvent;
  if (!ZERO2_NEW_SUBJECT_EVENTS.includes(newSubjectEvent)) {
    throw new ClinicalOneConfigError('C1_NEW_SUBJECT_EVENT must be Enrolled, New, or Screened');
  }

  const credentials = loadEffectiveClinicalOneCredentials(environment, options);

  return {
    apiBaseUrl: new URL(apiBaseUrl.origin),
    tokenUrl,
    studyId,
    mode,
    scope: scopeTokens.join(' '),
    clientId: credentials.clientId,
    clientSecret: credentials.clientSecret,
    allowedApiHosts,
    allowedTokenHosts,
    requestTimeoutMs: parseInteger(
      environment,
      'CLINICAL_ONE_REQUEST_TIMEOUT_MS',
      30_000,
      1_000,
      120_000,
    ),
    maxRetries: parseInteger(environment, 'MAX_C1_RETRIES', 3, 0, 10),
    retryBaseDelayMs: parseInteger(environment, 'C1_RETRY_DELAY_MS', 3_000, 0, 60_000),
    tokenRefreshSkewSeconds: parseInteger(
      environment,
      'C1_TOKEN_REFRESH_SKEW_SECONDS',
      60,
      0,
      300,
    ),
    itemIdsPerRequest: parseInteger(environment, 'C1_ITEM_IDS_PER_REQUEST', 50, 1, 200),
    newSubjectEvent,
  };
}
