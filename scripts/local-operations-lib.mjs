import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

export const BACKUP_CLASSIFICATION = 'SENSITIVE_LOCAL_BACKUP';
export const RESTORE_REPORT_PURPOSE = 'ZERO2_LOCAL_BACKUP_RESTORE_VERIFICATION';
export const CUSTOMER_MAPPING_VERSION = 'zero2-test-stage1-1.0.0.37-v6';

function exactEnvironmentValue(environment, name) {
  return String(environment?.[name] ?? '').trim();
}

export function validateOperationalClinicalOneProfile(environment) {
  const deploymentProfile = (
    exactEnvironmentValue(environment, 'ZERO2_DEPLOYMENT_PROFILE') || 'UAT'
  ).toUpperCase();
  if (!['DEVELOPMENT', 'UAT', 'CUSTOMER'].includes(deploymentProfile)) {
    throw new Error('ZERO2_DEPLOYMENT_PROFILE_INVALID');
  }
  if (exactEnvironmentValue(environment, 'C1_SYNC_SCHEDULE_ENABLED') !== 'false') {
    throw new Error('CLINICAL_ONE_SCHEDULE_MUST_BE_DISABLED_AT_PREFLIGHT');
  }

  if (deploymentProfile !== 'CUSTOMER') {
    if (exactEnvironmentValue(environment, 'C1_API_SYNC_ENABLED') !== 'false') {
      throw new Error('CLINICAL_ONE_API_GATE_MUST_BE_DISABLED_FOR_NON_CUSTOMER_PROFILE');
    }
    return {
      deploymentProfile,
      apiCapability: 'DISABLED',
      schedule: 'DISABLED',
      credentialStorage: 'EXTERNAL_FILE_OR_NOT_CONFIGURED',
    };
  }

  const required = new Map([
    ['NODE_ENV', 'production'],
    ['ENABLE_API_DOCS', 'false'],
    ['C1_ADMIN_CREDENTIALS_ENABLED', 'true'],
    ['C1_API_SYNC_ENABLED', 'true'],
    ['C1_SYNC_SOURCE', 'API'],
    ['C1_SYNC_MAPPING_VERSION', CUSTOMER_MAPPING_VERSION],
    ['C1_UAT_ACTIVE', 'false'],
    ['C1_APPROVED_SUBJECT_UAT_ACTIVE', 'false'],
    ['C1_LIVE_DEMO_SUBJECT_SCOPE_ACTIVE', 'false'],
  ]);
  for (const [name, expected] of required) {
    if (exactEnvironmentValue(environment, name).toLowerCase() !== expected.toLowerCase()) {
      throw new Error(`CUSTOMER_PROFILE_REQUIRES_${name}_${expected.toUpperCase()}`);
    }
  }
  for (const name of [
    'DEMO_USER_PASSWORD',
    'CLINICAL_ONE_CLIENT_ID',
    'CLINICAL_ONE_CLIENT_SECRET',
    'C1_CREDENTIAL_FILE',
    'C1_UAT_APPROVED_SUBJECT_NUMBER',
    'C1_LIVE_DEMO_SUBJECT_NUMBER',
    'C1_LIVE_DEMO_SUBJECT_SCOPE_ACKNOWLEDGE',
    'C1_SYNC_UAT_ACCEPTANCE_ID',
    'C1_SYNC_UAT_ACCEPTANCE_FINGERPRINT',
  ]) {
    if (exactEnvironmentValue(environment, name)) {
      throw new Error(`CUSTOMER_PROFILE_REQUIRES_${name}_EMPTY`);
    }
  }
  return {
    deploymentProfile,
    apiCapability: 'ENABLED',
    schedule: 'DISABLED',
    credentialStorage: 'ADMIN_RUNTIME_VOLUME',
  };
}

function isRecord(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function parseDotEnv(source) {
  const result = {};
  for (const rawLine of String(source).split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const separator = line.indexOf('=');
    if (separator < 1) continue;
    const key = line.slice(0, separator).trim();
    let value = line.slice(separator + 1).trim();
    if (
      value.length >= 2
      && ((value.startsWith('"') && value.endsWith('"'))
        || (value.startsWith("'") && value.endsWith("'")))
    ) {
      value = value.slice(1, -1);
    }
    result[key] = value;
  }
  return result;
}

export function isPathInside(directory, candidate) {
  const relativePath = path.relative(path.resolve(directory), path.resolve(candidate));
  return relativePath === ''
    || (!path.isAbsolute(relativePath)
      && relativePath !== '..'
      && !relativePath.startsWith(`..${path.sep}`));
}

export function resolveExternalBackupRoot(projectRoot, requestedPath = '../zero2-backups') {
  const root = path.resolve(projectRoot);
  const candidate = path.resolve(projectRoot, requestedPath);
  if (candidate === path.parse(candidate).root) {
    throw new Error('BACKUP_ROOT_CANNOT_BE_FILESYSTEM_ROOT');
  }
  if (isPathInside(root, candidate)) {
    throw new Error('BACKUP_ROOT_MUST_BE_OUTSIDE_REPOSITORY');
  }
  return candidate;
}

export function validateArchiveEntries(entries) {
  if (!Array.isArray(entries)) throw new Error('UPLOAD_ARCHIVE_LIST_INVALID');
  const normalized = [];
  const seen = new Set();
  for (const rawEntry of entries) {
    if (typeof rawEntry !== 'string' || /[\0\r\n]/.test(rawEntry)) {
      throw new Error('UPLOAD_ARCHIVE_ENTRY_INVALID');
    }
    if (
      rawEntry.startsWith('/')
      || rawEntry.startsWith('\\')
      || /^[A-Za-z]:[\\/]/.test(rawEntry)
      || rawEntry.includes('\\')
    ) {
      throw new Error('UPLOAD_ARCHIVE_ENTRY_ABSOLUTE_OR_PLATFORM_PATH');
    }
    const segments = rawEntry.split('/').filter((segment) => segment && segment !== '.');
    if (segments.some((segment) => segment === '..')) {
      throw new Error('UPLOAD_ARCHIVE_ENTRY_TRAVERSAL');
    }
    const value = segments.join('/').replace(/\/$/, '');
    if (!value) continue;
    if (seen.has(value)) throw new Error('UPLOAD_ARCHIVE_ENTRY_DUPLICATE');
    seen.add(value);
    normalized.push(value);
  }
  return normalized.sort();
}

function artifactErrors(artifact, expectedFile, label) {
  const errors = [];
  if (!isRecord(artifact)) return [`${label} artifact is missing.`];
  if (artifact.file !== expectedFile) errors.push(`${label} artifact name is not approved.`);
  if (!/^[a-f0-9]{64}$/.test(artifact.sha256 ?? '')) {
    errors.push(`${label} artifact SHA-256 is invalid.`);
  }
  if (!Number.isSafeInteger(artifact.sizeBytes) || artifact.sizeBytes < 0) {
    errors.push(`${label} artifact size is invalid.`);
  }
  return errors;
}

export function validateBackupManifestDocument(document) {
  const errors = [];
  if (!isRecord(document)) return { ok: false, errors: ['Backup manifest must be an object.'] };
  if (document.manifestVersion !== 1) errors.push('Backup manifestVersion must be 1.');
  if (document.classification !== BACKUP_CLASSIFICATION) {
    errors.push('Backup classification must remain sensitive-local-backup.');
  }
  if (!/^[a-f0-9]{24}$/.test(document.backupId ?? '')) {
    errors.push('Backup ID must be a random 24-character reference.');
  }
  if (!Number.isFinite(Date.parse(document.createdAt))) {
    errors.push('Backup createdAt must be an ISO timestamp.');
  }
  if (document.product !== 'ZERO2 Monitoring Dashboard') errors.push('Backup product is invalid.');
  if (typeof document.applicationVersion !== 'string' || !document.applicationVersion) {
    errors.push('Backup application version is missing.');
  }
  if (document.consistency?.writersQuiesced !== true) {
    errors.push('Backup must prove writer quiescence.');
  }
  if (document.consistency?.databaseFormat !== 'POSTGRES_CUSTOM') {
    errors.push('Backup database format is invalid.');
  }
  if (document.consistency?.uploadsFormat !== 'POSIX_TAR') {
    errors.push('Backup uploads format is invalid.');
  }
  errors.push(...artifactErrors(document.artifacts?.database, 'database.dump', 'Database'));
  errors.push(...artifactErrors(document.artifacts?.uploads, 'uploads.tar', 'Uploads'));
  if (!Number.isSafeInteger(document.artifacts?.uploads?.entryCount)
      || document.artifacts.uploads.entryCount < 0) {
    errors.push('Uploads archive entry count is invalid.');
  }
  if (document.safety?.credentialFileIncluded !== false
      || document.safety?.environmentFileIncluded !== false
      || document.safety?.activeDatabaseModified !== false
      || document.safety?.existingVolumeDeleted !== false) {
    errors.push('Backup safety declarations are incomplete.');
  }
  const deniedKeys = new Set([
    'accessToken',
    'authorization',
    'clientId',
    'clientSecret',
    'databaseUrl',
    'email',
    'password',
    'subjectId',
    'subjectNumber',
  ]);
  walk(document, (key) => {
    if (deniedKeys.has(key)) errors.push(`Backup manifest contains forbidden key: ${key}.`);
  });
  if (/Bearer\s+[A-Za-z0-9._~-]+/i.test(JSON.stringify(document))) {
    errors.push('Backup manifest contains a token.');
  }
  return { ok: errors.length === 0, errors };
}

const DENIED_REPORT_KEYS = new Set([
  'accessToken',
  'authorization',
  'clientId',
  'clientSecret',
  'credential',
  'databaseUrl',
  'email',
  'password',
  'subjectId',
  'subjectNumber',
]);

function walk(value, visit) {
  if (Array.isArray(value)) {
    value.forEach((item) => walk(item, visit));
    return;
  }
  if (!isRecord(value)) return;
  for (const [key, child] of Object.entries(value)) {
    visit(key, child);
    walk(child, visit);
  }
}

export function validateSanitizedRestoreReport(report) {
  const errors = [];
  if (!isRecord(report)) return { ok: false, errors: ['Restore report must be an object.'] };
  if (report.reportVersion !== 1 || report.purpose !== RESTORE_REPORT_PURPOSE) {
    errors.push('Restore report identity is invalid.');
  }
  if (!Number.isFinite(Date.parse(report.generatedAt))) {
    errors.push('Restore report generatedAt must be an ISO timestamp.');
  }
  if (report.sensitiveDataIncluded !== false
      || report.subjectIdentifiersIncluded !== false
      || report.credentialsIncluded !== false) {
    errors.push('Restore report must explicitly exclude sensitive values and identifiers.');
  }
  if (!/^[a-f0-9]{24}$/.test(report.backupReference ?? '')) {
    errors.push('Restore report backup reference is invalid.');
  }
  if (report.isolation?.activeDatabaseModified !== false
      || report.isolation?.activeUploadVolumeModified !== false
      || report.isolation?.temporaryDatabaseRemoved !== true
      || report.isolation?.temporaryUploadVolumeRemoved !== true) {
    errors.push('Restore isolation and cleanup evidence is incomplete.');
  }
  if (!Array.isArray(report.checks)
      || report.checks.length < 6
      || report.checks.some((check) => check?.outcome !== 'PASS')) {
    errors.push('Every restore verification check must pass.');
  }
  if (report.overall !== 'PASS' || report.failure !== undefined) {
    errors.push('Restore verification must finish with PASS and no failure block.');
  }
  walk(report, (key) => {
    if (DENIED_REPORT_KEYS.has(key)) errors.push(`Restore report contains forbidden key: ${key}.`);
  });
  const serialized = JSON.stringify(report);
  if (/Bearer\s+[A-Za-z0-9._~-]+/i.test(serialized)) errors.push('Restore report contains a token.');
  if (/[A-Fa-f0-9]{8}-[A-Fa-f0-9]{4}-[1-5][A-Fa-f0-9]{3}-[89ABab][A-Fa-f0-9]{3}-[A-Fa-f0-9]{12}/.test(serialized)) {
    errors.push('Restore report contains a UUID.');
  }
  return { ok: errors.length === 0, errors };
}

export async function sha256File(filePath) {
  return createHash('sha256').update(await readFile(filePath)).digest('hex');
}

export function opaqueReference(value) {
  return createHash('sha256').update(value).digest('hex').slice(0, 24);
}

export function compactUtcTimestamp(date = new Date()) {
  return date.toISOString().replace(/[-:.]/g, '').replace(/Z$/, 'Z');
}
