import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import {
  resolveExternalBackupRoot,
  validateOperationalClinicalOneProfile,
  validateArchiveEntries,
  validateBackupManifestDocument,
  validateSanitizedRestoreReport,
} from './local-operations-lib.mjs';
import { PROJECT_ROOT, validateLocalOperations } from './verify-local-operations.mjs';

async function json(relativePath) {
  return JSON.parse(await readFile(path.join(PROJECT_ROOT, relativePath), 'utf8'));
}

async function documents() {
  return {
    operations: await json('contracts/local-operations.v1.json'),
    scope: await json('contracts/product-scope.v1.json'),
    release: await json('contracts/product-release.v1.json'),
    package: await json('package.json'),
  };
}

function passingManifest() {
  return {
    manifestVersion: 1,
    backupId: '0123456789abcdef01234567',
    createdAt: '2026-08-09T11:00:00.000Z',
    product: 'ZERO2 Monitoring Dashboard',
    applicationVersion: '2.8.0-rc.1',
    classification: 'SENSITIVE_LOCAL_BACKUP',
    source: { commit: null, topology: 'SINGLE_HOST_LOOPBACK' },
    consistency: {
      writersQuiesced: true,
      databaseFormat: 'POSTGRES_CUSTOM',
      uploadsFormat: 'POSIX_TAR',
    },
    artifacts: {
      database: { file: 'database.dump', sha256: 'a'.repeat(64), sizeBytes: 100 },
      uploads: { file: 'uploads.tar', sha256: 'b'.repeat(64), sizeBytes: 200, entryCount: 2 },
    },
    safety: {
      credentialFileIncluded: false,
      environmentFileIncluded: false,
      activeDatabaseModified: false,
      existingVolumeDeleted: false,
    },
  };
}

function passingReport() {
  return {
    reportVersion: 1,
    generatedAt: '2026-08-09T11:05:00.000Z',
    purpose: 'ZERO2_LOCAL_BACKUP_RESTORE_VERIFICATION',
    sensitiveDataIncluded: false,
    subjectIdentifiersIncluded: false,
    credentialsIncluded: false,
    backupReference: '0123456789abcdef01234567',
    backup: {
      manifestVersion: 1,
      applicationVersion: '2.8.0-rc.1',
      databaseArtifactVerified: true,
      uploadArtifactVerified: true,
      uploadEntryCount: 2,
    },
    isolation: {
      activeDatabaseModified: false,
      activeUploadVolumeModified: false,
      temporaryDatabaseRemoved: true,
      temporaryUploadVolumeRemoved: true,
    },
    checks: [
      'MANIFEST_CONTRACT',
      'ARTIFACT_SHA256_AND_SIZE',
      'UPLOAD_ARCHIVE_PATH_SAFETY',
      'ISOLATED_DATABASE_RESTORE',
      'RESTORED_DATABASE_INVARIANTS',
      'ISOLATED_UPLOAD_RESTORE',
      'RESTORED_UPLOAD_INVENTORY',
      'TEMPORARY_RESOURCES_REMOVED',
    ].map((check) => ({ check, outcome: 'PASS' })),
    overall: 'PASS',
  };
}

test('accepts the complete optional Batch 8D local operations contract and wiring', async () => {
  const result = await validateLocalOperations();
  assert.equal(result.ok, true, result.errors.join('\n'));
  assert.equal(result.capabilityCount, 8);
  assert.equal(result.powershellEntryCount, 6);
});

test('rejects production-platform claims and destructive restore expansion', async () => {
  const current = await documents();
  const changed = structuredClone(current);
  changed.operations.classification = 'PRODUCTION_OPERATIONS';
  changed.operations.safety.inPlaceDatabaseRestore = 'ALLOWED';
  changed.operations.safety.existingDockerVolumeDeletion = 'ALLOWED';
  changed.release.deliveryState.productionPlatform = 'APPROVED';
  const result = await validateLocalOperations({ documents: changed });
  assert.equal(result.ok, false);
  assert.match(result.errors.join('\n'), /optional single-host/);
  assert.match(result.errors.join('\n'), /In-place database restore/);
  assert.match(result.errors.join('\n'), /volume deletion/);
  assert.match(result.errors.join('\n'), /production-platform approval/);
});

test('requires backup roots outside the repository', () => {
  assert.throws(
    () => resolveExternalBackupRoot(PROJECT_ROOT, 'database-backups'),
    /BACKUP_ROOT_MUST_BE_OUTSIDE_REPOSITORY/,
  );
  const external = resolveExternalBackupRoot(PROJECT_ROOT, '../zero2-backups');
  assert.equal(path.dirname(external), path.dirname(PROJECT_ROOT));
});

test('accepts the customer API capability while keeping schedule and test gates off', () => {
  const controls = validateOperationalClinicalOneProfile({
    ZERO2_DEPLOYMENT_PROFILE: 'CUSTOMER',
    NODE_ENV: 'production',
    ENABLE_API_DOCS: 'false',
    DEMO_USER_PASSWORD: '',
    CLINICAL_ONE_CLIENT_ID: '',
    CLINICAL_ONE_CLIENT_SECRET: '',
    C1_CREDENTIAL_FILE: '',
    C1_ADMIN_CREDENTIALS_ENABLED: 'true',
    C1_API_SYNC_ENABLED: 'true',
    C1_SYNC_SOURCE: 'API',
    C1_SYNC_MAPPING_VERSION: 'zero2-test-stage1-1.0.0.37-v6',
    C1_SYNC_SCHEDULE_ENABLED: 'false',
    C1_UAT_ACTIVE: 'false',
    C1_APPROVED_SUBJECT_UAT_ACTIVE: 'false',
    C1_UAT_APPROVED_SUBJECT_NUMBER: '',
    C1_LIVE_DEMO_SUBJECT_SCOPE_ACTIVE: 'false',
    C1_LIVE_DEMO_SUBJECT_NUMBER: '',
    C1_LIVE_DEMO_SUBJECT_SCOPE_ACKNOWLEDGE: '',
    C1_SYNC_UAT_ACCEPTANCE_ID: '',
    C1_SYNC_UAT_ACCEPTANCE_FINGERPRINT: '',
  });
  assert.deepEqual(controls, {
    deploymentProfile: 'CUSTOMER',
    apiCapability: 'ENABLED',
    schedule: 'DISABLED',
    credentialStorage: 'ADMIN_RUNTIME_VOLUME',
  });
});

test('rejects unsafe customer test gates, embedded credentials, and a running schedule', () => {
  const base = {
    ZERO2_DEPLOYMENT_PROFILE: 'CUSTOMER',
    NODE_ENV: 'production',
    ENABLE_API_DOCS: 'false',
    DEMO_USER_PASSWORD: '',
    CLINICAL_ONE_CLIENT_ID: '',
    CLINICAL_ONE_CLIENT_SECRET: '',
    C1_CREDENTIAL_FILE: '',
    C1_ADMIN_CREDENTIALS_ENABLED: 'true',
    C1_API_SYNC_ENABLED: 'true',
    C1_SYNC_SOURCE: 'API',
    C1_SYNC_MAPPING_VERSION: 'zero2-test-stage1-1.0.0.37-v6',
    C1_SYNC_SCHEDULE_ENABLED: 'false',
    C1_UAT_ACTIVE: 'false',
    C1_APPROVED_SUBJECT_UAT_ACTIVE: 'false',
    C1_UAT_APPROVED_SUBJECT_NUMBER: '',
    C1_LIVE_DEMO_SUBJECT_SCOPE_ACTIVE: 'false',
    C1_LIVE_DEMO_SUBJECT_NUMBER: '',
    C1_LIVE_DEMO_SUBJECT_SCOPE_ACKNOWLEDGE: '',
    C1_SYNC_UAT_ACCEPTANCE_ID: '',
    C1_SYNC_UAT_ACCEPTANCE_FINGERPRINT: '',
  };
  assert.throws(
    () => validateOperationalClinicalOneProfile({
      ...base,
      C1_SYNC_SCHEDULE_ENABLED: 'true',
    }),
    /CLINICAL_ONE_SCHEDULE_MUST_BE_DISABLED_AT_PREFLIGHT/,
  );
  assert.throws(
    () => validateOperationalClinicalOneProfile({
      ...base,
      C1_UAT_ACTIVE: 'true',
    }),
    /CUSTOMER_PROFILE_REQUIRES_C1_UAT_ACTIVE_FALSE/,
  );
  assert.throws(
    () => validateOperationalClinicalOneProfile({
      ...base,
      CLINICAL_ONE_CLIENT_SECRET: 'must-not-be-here',
    }),
    /CUSTOMER_PROFILE_REQUIRES_CLINICAL_ONE_CLIENT_SECRET_EMPTY/,
  );
});

test('retains the disabled API gate for development and UAT operations', () => {
  assert.deepEqual(
    validateOperationalClinicalOneProfile({
      ZERO2_DEPLOYMENT_PROFILE: 'UAT',
      C1_API_SYNC_ENABLED: 'false',
      C1_SYNC_SCHEDULE_ENABLED: 'false',
    }),
    {
      deploymentProfile: 'UAT',
      apiCapability: 'DISABLED',
      schedule: 'DISABLED',
      credentialStorage: 'EXTERNAL_FILE_OR_NOT_CONFIGURED',
    },
  );
  assert.throws(
    () => validateOperationalClinicalOneProfile({
      ZERO2_DEPLOYMENT_PROFILE: 'UAT',
      C1_API_SYNC_ENABLED: 'true',
      C1_SYNC_SCHEDULE_ENABLED: 'false',
    }),
    /CLINICAL_ONE_API_GATE_MUST_BE_DISABLED_FOR_NON_CUSTOMER_PROFILE/,
  );
});

test('validates exact sensitive backup manifests without credentials', () => {
  const accepted = validateBackupManifestDocument(passingManifest());
  assert.equal(accepted.ok, true, accepted.errors.join('\n'));
  const changed = passingManifest();
  changed.safety.credentialFileIncluded = true;
  changed.consistency.writersQuiesced = false;
  changed.artifacts.database.sha256 = 'invalid';
  changed.clientSecret = 'not-allowed';
  const rejected = validateBackupManifestDocument(changed);
  assert.equal(rejected.ok, false);
  assert.match(rejected.errors.join('\n'), /writer quiescence/);
  assert.match(rejected.errors.join('\n'), /SHA-256/);
  assert.match(rejected.errors.join('\n'), /safety declarations/);
  assert.match(rejected.errors.join('\n'), /forbidden key: clientSecret/);
});

test('allows normal upload archive entries and rejects traversal or absolute paths', () => {
  assert.deepEqual(
    validateArchiveEntries(['./folder/', './folder/file.csv', './root.txt']),
    ['folder', 'folder/file.csv', 'root.txt'],
  );
  assert.throws(() => validateArchiveEntries(['../escape.txt']), /TRAVERSAL/);
  assert.throws(() => validateArchiveEntries(['/absolute.txt']), /ABSOLUTE/);
  assert.throws(() => validateArchiveEntries(['C:\\escape.txt']), /PLATFORM_PATH/);
});

test('accepts only sanitized successful isolated restore reports', () => {
  const accepted = validateSanitizedRestoreReport(passingReport());
  assert.equal(accepted.ok, true, accepted.errors.join('\n'));
  const changed = passingReport();
  changed.credentialsIncluded = true;
  changed.clientSecret = 'not-allowed';
  changed.isolation.activeDatabaseModified = true;
  changed.overall = 'FAILED';
  const rejected = validateSanitizedRestoreReport(changed);
  assert.equal(rejected.ok, false);
  assert.match(rejected.errors.join('\n'), /exclude sensitive/);
  assert.match(rejected.errors.join('\n'), /forbidden key: clientSecret/);
  assert.match(rejected.errors.join('\n'), /isolation and cleanup/);
});

test('rejects destructive CLI wiring and a missing CI restore acceptance', async () => {
  const source = await readFile(path.join(PROJECT_ROOT, 'scripts/local-operations.mjs'), 'utf8');
  const workflow = await readFile(path.join(PROJECT_ROOT, '.github/workflows/ci.yml'), 'utf8');
  const powershell = {};
  for (const file of [
    'deploy_product.ps1',
    'update_product.ps1',
    'backup_product.ps1',
    'restore_product.ps1',
    'verify_product_deployment.ps1',
    'test_backup_restore.ps1',
  ]) {
    powershell[file] = await readFile(path.join(PROJECT_ROOT, 'scripts', file), 'utf8');
  }
  const result = await validateLocalOperations({
    sources: {
      cli: `${source}\ncompose(['down', '--volumes']);`,
      library: '',
      compose: await readFile(path.join(PROJECT_ROOT, 'docker-compose.yml'), 'utf8'),
      dockerignore: await readFile(path.join(PROJECT_ROOT, '.dockerignore'), 'utf8'),
      environment: await readFile(path.join(PROJECT_ROOT, '.env.example'), 'utf8'),
      workflow: workflow.replace('npm run ops:backup-restore:test', 'removed-acceptance'),
      powershell,
    },
  });
  assert.equal(result.ok, false);
  assert.match(result.errors.join('\n'), /must not delete Compose volumes/);
  assert.match(result.errors.join('\n'), /Docker CI must run/);
});
