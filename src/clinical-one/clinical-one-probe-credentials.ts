import { lstat, readFile, realpath } from 'node:fs/promises';
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';

const DEFAULT_MAX_CREDENTIAL_FILE_BYTES = 16 * 1024;
const MAX_CREDENTIAL_LENGTH = 4_096;
const EXPECTED_KEYS = ['clientId', 'clientSecret'] as const;

export type ClinicalOneProbeCredentialErrorCode =
  | 'CREDENTIAL_ENV_INCOMPLETE'
  | 'CREDENTIAL_SOURCE_CONFLICT'
  | 'CREDENTIAL_FILE_NOT_FOUND'
  | 'CREDENTIAL_FILE_NOT_REGULAR'
  | 'CREDENTIAL_FILE_SYMLINK_REJECTED'
  | 'CREDENTIAL_FILE_INSIDE_REPOSITORY'
  | 'CREDENTIAL_FILE_TOO_LARGE'
  | 'CREDENTIAL_FILE_INVALID_JSON'
  | 'CREDENTIAL_FILE_SCHEMA_INVALID';

export class ClinicalOneProbeCredentialError extends Error {
  constructor(readonly code: ClinicalOneProbeCredentialErrorCode) {
    super(code);
    this.name = 'ClinicalOneProbeCredentialError';
  }
}

export interface ClinicalOneProbeCredentials {
  clientId: string;
  clientSecret: string;
}

export interface ClinicalOneProbeCredentialFileOptions {
  repositoryRoot: string;
  credentialPath?: string;
  maxBytes?: number;
  allowInsideRepository?: boolean;
}

export type ClinicalOneProbeCredentialSource = 'ENVIRONMENT' | 'EXTERNAL_JSON';

function isInsideDirectory(directory: string, candidate: string): boolean {
  const pathFromDirectory = relative(directory, candidate);
  return (
    pathFromDirectory === '' ||
    (!isAbsolute(pathFromDirectory) &&
      pathFromDirectory !== '..' &&
      !pathFromDirectory.startsWith(`..${sep}`))
  );
}

function parseCredential(value: unknown): ClinicalOneProbeCredentials {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new ClinicalOneProbeCredentialError('CREDENTIAL_FILE_SCHEMA_INVALID');
  }

  const source = value as Record<string, unknown>;
  const keys = Object.keys(source).sort();
  if (
    keys.length !== EXPECTED_KEYS.length ||
    !EXPECTED_KEYS.every((key, index) => keys[index] === key)
  ) {
    throw new ClinicalOneProbeCredentialError('CREDENTIAL_FILE_SCHEMA_INVALID');
  }

  const clientId = source.clientId;
  const clientSecret = source.clientSecret;
  if (
    typeof clientId !== 'string' ||
    typeof clientSecret !== 'string' ||
    clientId.length === 0 ||
    clientSecret.length === 0 ||
    clientId.length > MAX_CREDENTIAL_LENGTH ||
    clientSecret.length > MAX_CREDENTIAL_LENGTH ||
    clientId !== clientId.trim() ||
    clientSecret !== clientSecret.trim()
  ) {
    throw new ClinicalOneProbeCredentialError('CREDENTIAL_FILE_SCHEMA_INVALID');
  }

  return Object.freeze({ clientId, clientSecret });
}

export async function loadClinicalOneProbeCredentialFile(
  options: ClinicalOneProbeCredentialFileOptions,
): Promise<ClinicalOneProbeCredentials> {
  const repositoryRoot = await realpath(resolve(options.repositoryRoot));
  const requestedPath = resolve(
    repositoryRoot,
    options.credentialPath?.trim() || '../clinical_one.json',
  );

  let metadata;
  try {
    metadata = await lstat(requestedPath);
  } catch {
    throw new ClinicalOneProbeCredentialError('CREDENTIAL_FILE_NOT_FOUND');
  }

  if (metadata.isSymbolicLink()) {
    throw new ClinicalOneProbeCredentialError('CREDENTIAL_FILE_SYMLINK_REJECTED');
  }
  if (!metadata.isFile()) {
    throw new ClinicalOneProbeCredentialError('CREDENTIAL_FILE_NOT_REGULAR');
  }
  if (metadata.size > (options.maxBytes ?? DEFAULT_MAX_CREDENTIAL_FILE_BYTES)) {
    throw new ClinicalOneProbeCredentialError('CREDENTIAL_FILE_TOO_LARGE');
  }

  const credentialPath = await realpath(requestedPath);
  if (
    !options.allowInsideRepository &&
    isInsideDirectory(repositoryRoot, credentialPath)
  ) {
    throw new ClinicalOneProbeCredentialError('CREDENTIAL_FILE_INSIDE_REPOSITORY');
  }

  let value: unknown;
  try {
    value = JSON.parse(await readFile(credentialPath, 'utf8'));
  } catch {
    throw new ClinicalOneProbeCredentialError('CREDENTIAL_FILE_INVALID_JSON');
  }
  return parseCredential(value);
}

export function loadClinicalOneCredentialFileSync(
  options: ClinicalOneProbeCredentialFileOptions,
): ClinicalOneProbeCredentials {
  let repositoryRoot: string;
  try {
    repositoryRoot = realpathSync(resolve(options.repositoryRoot));
  } catch {
    throw new ClinicalOneProbeCredentialError('CREDENTIAL_FILE_NOT_FOUND');
  }
  const requestedPath = resolve(
    repositoryRoot,
    options.credentialPath?.trim() || '../clinical_one.json',
  );

  let metadata;
  try {
    metadata = lstatSync(requestedPath);
  } catch {
    throw new ClinicalOneProbeCredentialError('CREDENTIAL_FILE_NOT_FOUND');
  }
  if (metadata.isSymbolicLink()) {
    throw new ClinicalOneProbeCredentialError('CREDENTIAL_FILE_SYMLINK_REJECTED');
  }
  if (!metadata.isFile()) {
    throw new ClinicalOneProbeCredentialError('CREDENTIAL_FILE_NOT_REGULAR');
  }
  if (metadata.size > (options.maxBytes ?? DEFAULT_MAX_CREDENTIAL_FILE_BYTES)) {
    throw new ClinicalOneProbeCredentialError('CREDENTIAL_FILE_TOO_LARGE');
  }

  let credentialPath: string;
  try {
    credentialPath = realpathSync(requestedPath);
  } catch {
    throw new ClinicalOneProbeCredentialError('CREDENTIAL_FILE_NOT_FOUND');
  }
  if (
    !options.allowInsideRepository &&
    isInsideDirectory(repositoryRoot, credentialPath)
  ) {
    throw new ClinicalOneProbeCredentialError('CREDENTIAL_FILE_INSIDE_REPOSITORY');
  }

  let value: unknown;
  try {
    value = JSON.parse(readFileSync(credentialPath, 'utf8'));
  } catch {
    throw new ClinicalOneProbeCredentialError('CREDENTIAL_FILE_INVALID_JSON');
  }
  return parseCredential(value);
}

export async function installClinicalOneProbeCredentials(
  environment: NodeJS.ProcessEnv,
  options: ClinicalOneProbeCredentialFileOptions,
): Promise<ClinicalOneProbeCredentialSource> {
  const clientId = environment.CLINICAL_ONE_CLIENT_ID?.trim() ?? '';
  const clientSecret = environment.CLINICAL_ONE_CLIENT_SECRET?.trim() ?? '';
  const hasClientId = clientId.length > 0;
  const hasClientSecret = clientSecret.length > 0;

  if (hasClientId !== hasClientSecret) {
    throw new ClinicalOneProbeCredentialError('CREDENTIAL_ENV_INCOMPLETE');
  }
  if (hasClientId && hasClientSecret) {
    if (environment.C1_CREDENTIAL_FILE?.trim()) {
      throw new ClinicalOneProbeCredentialError('CREDENTIAL_SOURCE_CONFLICT');
    }
    return 'ENVIRONMENT';
  }

  const credentials = await loadClinicalOneProbeCredentialFile({
    ...options,
    credentialPath:
      environment.C1_CREDENTIAL_FILE?.trim() || options.credentialPath,
  });
  environment.CLINICAL_ONE_CLIENT_ID = credentials.clientId;
  environment.CLINICAL_ONE_CLIENT_SECRET = credentials.clientSecret;
  return 'EXTERNAL_JSON';
}
