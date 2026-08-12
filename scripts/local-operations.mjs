#!/usr/bin/env node

import { randomBytes } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import {
  chmod,
  lstat,
  mkdir,
  open,
  readFile,
  realpath,
  rename,
  rm,
  stat,
  statfs,
  writeFile,
} from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BACKUP_CLASSIFICATION,
  RESTORE_REPORT_PURPOSE,
  compactUtcTimestamp,
  isPathInside,
  opaqueReference,
  parseDotEnv,
  resolveExternalBackupRoot,
  sha256File,
  validateOperationalClinicalOneProfile,
  validateArchiveEntries,
  validateBackupManifestDocument,
  validateSanitizedRestoreReport,
} from './local-operations-lib.mjs';

const SCRIPT_DIRECTORY = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(SCRIPT_DIRECTORY, '..');
const ENV_PATH = path.join(PROJECT_ROOT, '.env');
const RECOVERY_IMAGE = 'postgres:16-alpine';
const MINIMUM_FREE_BYTES = 512 * 1024 * 1024;
const WRITER_SERVICES = Object.freeze(['web', 'api', 'worker']);

function assert(condition, code) {
  if (!condition) throw new Error(code);
}

function safeIdentifier(value, code) {
  const normalized = String(value ?? '').trim();
  assert(/^[A-Za-z][A-Za-z0-9_]{0,62}$/.test(normalized), code);
  return normalized;
}

function runCapture(executable, argumentsValue, options = {}) {
  const result = spawnSync(executable, argumentsValue, {
    cwd: PROJECT_ROOT,
    encoding: 'utf8',
    env: options.env ?? process.env,
    maxBuffer: options.maxBuffer ?? 16 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  if (result.error) throw new Error(options.code ?? 'LOCAL_OPERATION_COMMAND_UNAVAILABLE');
  if (result.status !== 0 && !options.allowFailure) {
    throw new Error(options.code ?? 'LOCAL_OPERATION_COMMAND_FAILED');
  }
  return {
    status: result.status ?? 1,
    stdout: String(result.stdout ?? '').trim(),
    stderr: String(result.stderr ?? '').trim(),
  };
}

function docker(argumentsValue, options = {}) {
  return runCapture('docker', argumentsValue, options);
}

function compose(argumentsValue, options = {}) {
  return docker(['compose', ...argumentsValue], options);
}

async function pipeProcessToFile(executable, argumentsValue, targetPath, options = {}) {
  const target = await open(targetPath, 'wx', 0o600);
  try {
    await new Promise((resolvePromise, rejectPromise) => {
      const child = spawn(executable, argumentsValue, {
        cwd: PROJECT_ROOT,
        env: options.env ?? process.env,
        stdio: ['ignore', target.fd, 'pipe'],
      });
      let errorBytes = 0;
      child.stderr.on('data', (chunk) => {
        errorBytes += chunk.length;
        if (errorBytes > 1024 * 1024) child.kill();
      });
      child.once('error', () => rejectPromise(new Error(options.code ?? 'STREAM_COMMAND_FAILED')));
      child.once('close', (exitCode) => {
        if (exitCode === 0) resolvePromise();
        else rejectPromise(new Error(options.code ?? 'STREAM_COMMAND_FAILED'));
      });
    });
  } finally {
    await target.close();
  }
}

async function pipeFileToProcess(sourcePath, executable, argumentsValue, options = {}) {
  const source = await open(sourcePath, 'r');
  try {
    return await new Promise((resolvePromise, rejectPromise) => {
      const child = spawn(executable, argumentsValue, {
        cwd: PROJECT_ROOT,
        env: options.env ?? process.env,
        stdio: [source.fd, options.capture ? 'pipe' : 'ignore', 'pipe'],
      });
      const output = [];
      let outputBytes = 0;
      let errorBytes = 0;
      if (child.stdout) {
        child.stdout.on('data', (chunk) => {
          outputBytes += chunk.length;
          if (outputBytes > (options.maxBuffer ?? 16 * 1024 * 1024)) child.kill();
          else output.push(chunk);
        });
      }
      child.stderr.on('data', (chunk) => {
        errorBytes += chunk.length;
        if (errorBytes > 1024 * 1024) child.kill();
      });
      child.once('error', () => rejectPromise(new Error(options.code ?? 'STREAM_COMMAND_FAILED')));
      child.once('close', (exitCode) => {
        if (exitCode !== 0) {
          rejectPromise(new Error(options.code ?? 'STREAM_COMMAND_FAILED'));
          return;
        }
        resolvePromise(Buffer.concat(output).toString('utf8'));
      });
    });
  } finally {
    await source.close();
  }
}

function commandOption(argumentsValue, name, fallback = null) {
  const index = argumentsValue.indexOf(name);
  if (index < 0) return fallback;
  const value = argumentsValue[index + 1];
  assert(value && !value.startsWith('--'), `${name.slice(2).toUpperCase()}_OPTION_REQUIRES_VALUE`);
  return value;
}

function assertKnownOptions(argumentsValue, allowed) {
  for (let index = 0; index < argumentsValue.length; index += 1) {
    const value = argumentsValue[index];
    assert(value.startsWith('--') && allowed.includes(value), `UNKNOWN_OPTION_${value}`);
    assert(argumentsValue[index + 1] && !argumentsValue[index + 1].startsWith('--'), `${value}_REQUIRES_VALUE`);
    index += 1;
  }
}

async function readEnvironment() {
  runCapture(process.execPath, ['scripts/dev-stack.mjs', 'validate'], {
    code: 'LOCAL_ENVIRONMENT_VALIDATION_FAILED',
  });
  const environment = parseDotEnv(await readFile(ENV_PATH, 'utf8'));
  validateOperationalClinicalOneProfile(environment);
  assert(
    ['127.0.0.1', 'localhost', '::1'].includes(environment.BIND_ADDRESS || '127.0.0.1'),
    'LOCAL_OPERATIONS_REQUIRE_LOOPBACK_BINDING',
  );
  assert(/^\d+[kKmMgG]$/.test(environment.DOCKER_LOG_MAX_SIZE || '10m'), 'DOCKER_LOG_MAX_SIZE_INVALID');
  const maxFiles = Number(environment.DOCKER_LOG_MAX_FILES || '5');
  assert(Number.isInteger(maxFiles) && maxFiles >= 1 && maxFiles <= 20, 'DOCKER_LOG_MAX_FILES_INVALID');
  safeIdentifier(environment.POSTGRES_USER, 'POSTGRES_USER_INVALID');
  safeIdentifier(environment.POSTGRES_DB, 'POSTGRES_DB_INVALID');
  return environment;
}

async function credentialState(environment) {
  const controls = validateOperationalClinicalOneProfile(environment);
  if (controls.credentialStorage === 'ADMIN_RUNTIME_VOLUME') {
    return 'ADMIN_RUNTIME_VOLUME_MANAGED';
  }
  const requestedPath = environment.C1_CREDENTIAL_FILE?.trim() || '../clinical_one.json';
  const candidate = path.resolve(PROJECT_ROOT, requestedPath);
  let metadata;
  try {
    metadata = await lstat(candidate);
  } catch (error) {
    if (error?.code === 'ENOENT') return 'NOT_CONFIGURED';
    throw new Error('CREDENTIAL_FILE_INSPECTION_FAILED');
  }
  assert(!metadata.isSymbolicLink(), 'CREDENTIAL_FILE_SYMLINK_REJECTED');
  assert(metadata.isFile(), 'CREDENTIAL_FILE_NOT_REGULAR');
  assert(metadata.size <= 16 * 1024, 'CREDENTIAL_FILE_TOO_LARGE');
  const physicalPath = await realpath(candidate);
  assert(!isPathInside(await realpath(PROJECT_ROOT), physicalPath), 'CREDENTIAL_FILE_MUST_BE_OUTSIDE_REPOSITORY');
  let document;
  try {
    document = JSON.parse(await readFile(physicalPath, 'utf8'));
  } catch {
    throw new Error('CREDENTIAL_FILE_INVALID_JSON');
  }
  const keys = document && typeof document === 'object' && !Array.isArray(document)
    ? Object.keys(document).sort()
    : [];
  assert(keys.join(',') === 'clientId,clientSecret', 'CREDENTIAL_FILE_SCHEMA_INVALID');
  for (const key of keys) {
    const value = document[key];
    assert(
      typeof value === 'string'
        && value.length > 0
        && value.length <= 4096
        && value === value.trim(),
      'CREDENTIAL_FILE_SCHEMA_INVALID',
    );
  }
  return 'VALID_EXTERNAL_JSON';
}

function ensureDocker() {
  docker(['--version'], { code: 'DOCKER_NOT_AVAILABLE' });
  docker(['compose', 'version'], { code: 'DOCKER_COMPOSE_V2_NOT_AVAILABLE' });
  docker(['info'], { code: 'DOCKER_ENGINE_NOT_RUNNING' });
  compose(['config', '--quiet'], { code: 'DOCKER_COMPOSE_CONFIGURATION_INVALID' });
}

async function freeBytes(targetPath) {
  const details = await statfs(targetPath);
  return Number(details.bavail) * Number(details.bsize);
}

async function preflight(options = {}) {
  const minimumFreeBytes = Number(options.minimumFreeBytes ?? MINIMUM_FREE_BYTES);
  assert(Number.isSafeInteger(minimumFreeBytes) && minimumFreeBytes >= 0, 'MINIMUM_FREE_BYTES_INVALID');
  const majorNodeVersion = Number(process.versions.node.split('.')[0]);
  assert(majorNodeVersion >= 22, 'NODE_22_OR_NEWER_REQUIRED');
  const environment = await readEnvironment();
  const controls = validateOperationalClinicalOneProfile(environment);
  ensureDocker();
  const availableBytes = await freeBytes(PROJECT_ROOT);
  assert(availableBytes >= minimumFreeBytes, 'INSUFFICIENT_FREE_DISK_SPACE');
  const clinicalOneCredential = await credentialState(environment);
  return {
    outcome: 'PASS',
    nodeMajorVersion: majorNodeVersion,
    dockerCompose: 'V2',
    topology: 'SINGLE_HOST_LOOPBACK',
    freeBytesAtLeastMinimum: true,
    clinicalOneCredential,
    deploymentProfile: controls.deploymentProfile,
    clinicalOneApiCapability: controls.apiCapability,
    clinicalOneSchedule: controls.schedule,
  };
}

function containerId(service) {
  return compose(['ps', '--all', '--quiet', service], {
    code: 'DOCKER_SERVICE_INSPECTION_FAILED',
  }).stdout;
}

function containerState(service) {
  const id = containerId(service);
  if (!id) return { service, status: 'missing', health: 'missing', exitCode: null };
  const raw = docker(['inspect', '--format', '{{json .State}}', id], {
    code: 'DOCKER_SERVICE_INSPECTION_FAILED',
  }).stdout;
  const state = JSON.parse(raw);
  return {
    service,
    status: state.Status,
    health: state.Health?.Status ?? 'none',
    exitCode: state.ExitCode,
  };
}

function uploadVolumeName() {
  const id = containerId('api');
  assert(id, 'API_CONTAINER_REQUIRED_FOR_UPLOAD_VOLUME');
  const volumeName = docker(
    [
      'inspect',
      '--format',
      '{{range .Mounts}}{{if eq .Destination "/app/data/uploads"}}{{.Name}}{{end}}{{end}}',
      id,
    ],
    { code: 'UPLOAD_VOLUME_INSPECTION_FAILED' },
  ).stdout;
  assert(/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(volumeName), 'UPLOAD_VOLUME_NAME_INVALID');
  return volumeName;
}

function runStackVerification() {
  runCapture(process.execPath, ['scripts/dev-stack.mjs', 'verify', '--timeout-seconds', '300'], {
    code: 'STACK_VERIFICATION_FAILED',
    maxBuffer: 32 * 1024 * 1024,
  });
}

async function ensureExternalDirectory(requestedPath) {
  const lexical = resolveExternalBackupRoot(PROJECT_ROOT, requestedPath);
  await mkdir(lexical, { recursive: true, mode: 0o700 });
  const physical = await realpath(lexical);
  assert(!isPathInside(await realpath(PROJECT_ROOT), physical), 'BACKUP_ROOT_MUST_BE_OUTSIDE_REPOSITORY');
  try {
    await chmod(physical, 0o700);
  } catch {
    // Windows does not apply POSIX modes. The directory remains outside Git.
  }
  return physical;
}

async function listTarEntries(archivePath) {
  const output = await pipeFileToProcess(
    archivePath,
    'docker',
    ['run', '--rm', '-i', RECOVERY_IMAGE, 'tar', '-tf', '-'],
    { capture: true, code: 'UPLOAD_ARCHIVE_LIST_FAILED' },
  );
  return validateArchiveEntries(output.split(/\r?\n/).filter(Boolean));
}

async function createBackup(options = {}) {
  await preflight({ minimumFreeBytes: options.minimumFreeBytes });
  runStackVerification();
  const environment = await readEnvironment();
  const databaseUser = safeIdentifier(environment.POSTGRES_USER, 'POSTGRES_USER_INVALID');
  const databaseName = safeIdentifier(environment.POSTGRES_DB, 'POSTGRES_DB_INVALID');
  const existingUploadVolume = uploadVolumeName();
  const backupRoot = await ensureExternalDirectory(options.output ?? '../zero2-backups');
  const backupId = randomBytes(12).toString('hex');
  const timestamp = compactUtcTimestamp();
  const directoryName = `zero2-backup-${timestamp}-${backupId.slice(0, 8)}`;
  const partialDirectory = path.join(backupRoot, `.partial-${directoryName}`);
  const finalDirectory = path.join(backupRoot, directoryName);
  const databasePath = path.join(partialDirectory, 'database.dump');
  const uploadsPath = path.join(partialDirectory, 'uploads.tar');
  const manifestPath = path.join(partialDirectory, 'manifest.json');
  await mkdir(partialDirectory, { recursive: false, mode: 0o700 });

  const originallyRunning = WRITER_SERVICES.filter((service) => (
    containerState(service).status === 'running'
  ));
  assert(originallyRunning.length === WRITER_SERVICES.length, 'WRITER_SERVICES_MUST_BE_RUNNING');
  let backupComplete = false;
  let finalManifestPath = null;
  let restartError = null;
  try {
    compose(['stop', '--timeout', '600', ...WRITER_SERVICES], {
      code: 'WRITER_QUIESCENCE_FAILED',
    });
    await pipeProcessToFile(
      'docker',
      [
        'compose', 'exec', '-T', 'db', 'pg_dump',
        '-U', databaseUser,
        '-d', databaseName,
        '--format=custom',
        '--no-owner',
        '--no-privileges',
      ],
      databasePath,
      { code: 'DATABASE_BACKUP_FAILED' },
    );
    await pipeProcessToFile(
      'docker',
      [
        'run', '--rm',
        '--mount', `type=volume,src=${existingUploadVolume},dst=/source,readonly`,
        RECOVERY_IMAGE,
        'tar', '-C', '/source', '-cf', '-', '.',
      ],
      uploadsPath,
      { code: 'UPLOAD_BACKUP_FAILED' },
    );
    const uploadEntries = await listTarEntries(uploadsPath);
    const [databaseDetails, uploadsDetails, databaseSha256, uploadsSha256, packageDocument] = await Promise.all([
      stat(databasePath),
      stat(uploadsPath),
      sha256File(databasePath),
      sha256File(uploadsPath),
      readFile(path.join(PROJECT_ROOT, 'package.json'), 'utf8').then(JSON.parse),
    ]);
    assert(databaseDetails.size > 0, 'DATABASE_BACKUP_EMPTY');
    assert(uploadsDetails.size > 0, 'UPLOAD_BACKUP_EMPTY');
    const gitResult = runCapture('git', ['rev-parse', 'HEAD'], { allowFailure: true });
    const manifest = {
      manifestVersion: 1,
      backupId,
      createdAt: new Date().toISOString(),
      product: 'ZERO2 Monitoring Dashboard',
      applicationVersion: packageDocument.version,
      classification: BACKUP_CLASSIFICATION,
      source: {
        commit: /^[a-f0-9]{40}$/.test(gitResult.stdout) ? gitResult.stdout : null,
        topology: 'SINGLE_HOST_LOOPBACK',
      },
      consistency: {
        writersQuiesced: true,
        databaseFormat: 'POSTGRES_CUSTOM',
        uploadsFormat: 'POSIX_TAR',
      },
      artifacts: {
        database: {
          file: 'database.dump',
          sha256: databaseSha256,
          sizeBytes: databaseDetails.size,
        },
        uploads: {
          file: 'uploads.tar',
          sha256: uploadsSha256,
          sizeBytes: uploadsDetails.size,
          entryCount: uploadEntries.length,
        },
      },
      safety: {
        credentialFileIncluded: false,
        environmentFileIncluded: false,
        activeDatabaseModified: false,
        existingVolumeDeleted: false,
      },
    };
    const validation = validateBackupManifestDocument(manifest);
    assert(validation.ok, 'GENERATED_BACKUP_MANIFEST_INVALID');
    await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, {
      encoding: 'utf8',
      flag: 'wx',
      mode: 0o600,
    });
    await rename(partialDirectory, finalDirectory);
    finalManifestPath = path.join(finalDirectory, 'manifest.json');
    backupComplete = true;
  } finally {
    try {
      compose(['start', ...originallyRunning], { code: 'WRITER_RESTART_FAILED' });
      runStackVerification();
    } catch (error) {
      restartError = error;
    }
    if (!backupComplete) {
      await rm(partialDirectory, { recursive: true, force: true });
    }
  }
  if (restartError) throw restartError;
  return finalManifestPath;
}

async function readAndValidateManifest(requestedPath) {
  const requestedManifestPath = path.resolve(PROJECT_ROOT, requestedPath);
  const metadata = await lstat(requestedManifestPath);
  assert(metadata.isFile() && !metadata.isSymbolicLink(), 'BACKUP_MANIFEST_NOT_REGULAR');
  assert(metadata.size <= 128 * 1024, 'BACKUP_MANIFEST_TOO_LARGE');
  const manifestPath = await realpath(requestedManifestPath);
  assert(!isPathInside(await realpath(PROJECT_ROOT), manifestPath), 'BACKUP_MANIFEST_MUST_BE_OUTSIDE_REPOSITORY');
  const bytes = await readFile(manifestPath);
  let document;
  try {
    document = JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, ''));
  } catch {
    throw new Error('BACKUP_MANIFEST_INVALID_JSON');
  }
  const validation = validateBackupManifestDocument(document);
  assert(validation.ok, 'BACKUP_MANIFEST_CONTRACT_FAILED');
  return { manifestPath, bytes, document };
}

async function verifyArtifact(backupDirectory, artifact) {
  const artifactPath = path.join(backupDirectory, artifact.file);
  assert(path.dirname(artifactPath) === backupDirectory, 'BACKUP_ARTIFACT_PATH_INVALID');
  const metadata = await lstat(artifactPath);
  assert(metadata.isFile() && !metadata.isSymbolicLink(), 'BACKUP_ARTIFACT_NOT_REGULAR');
  assert(metadata.size === artifact.sizeBytes, 'BACKUP_ARTIFACT_SIZE_MISMATCH');
  assert(await sha256File(artifactPath) === artifact.sha256, 'BACKUP_ARTIFACT_HASH_MISMATCH');
  return artifactPath;
}

function temporaryDatabaseUrl(environment, databaseName) {
  const databaseUrl = new URL(environment.DATABASE_URL);
  databaseUrl.pathname = `/${databaseName}`;
  return databaseUrl.toString();
}

async function writeOperationalReport(report, requestedPath, prefix) {
  const reportPath = requestedPath
    ? path.resolve(PROJECT_ROOT, requestedPath)
    : path.join(
      PROJECT_ROOT,
      'reports',
      'local-operations',
      `${prefix}-${compactUtcTimestamp()}.json`,
    );
  await mkdir(path.dirname(reportPath), { recursive: true, mode: 0o700 });
  await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, {
    encoding: 'utf8',
    flag: 'wx',
    mode: 0o600,
  });
  return reportPath;
}

async function verifyRestore(options) {
  assert(options.manifest, 'RESTORE_MANIFEST_REQUIRED');
  const environment = await readEnvironment();
  ensureDocker();
  assert(containerState('db').status === 'running', 'DATABASE_SERVICE_MUST_BE_RUNNING');
  const source = await readAndValidateManifest(options.manifest);
  const backupDirectory = path.dirname(source.manifestPath);
  const [databasePath, uploadsPath] = await Promise.all([
    verifyArtifact(backupDirectory, source.document.artifacts.database),
    verifyArtifact(backupDirectory, source.document.artifacts.uploads),
  ]);
  const uploadEntries = await listTarEntries(uploadsPath);
  assert(
    uploadEntries.length === source.document.artifacts.uploads.entryCount,
    'UPLOAD_ARCHIVE_ENTRY_COUNT_MISMATCH',
  );

  const suffix = randomBytes(6).toString('hex');
  const temporaryDatabase = `zero2_restore_verify_${suffix}`;
  const temporaryVolume = `zero2_restore_verify_uploads_${suffix}`;
  const databaseUser = safeIdentifier(environment.POSTGRES_USER, 'POSTGRES_USER_INVALID');
  let databaseCreated = false;
  let volumeCreated = false;
  let databaseRemoved = false;
  let volumeRemoved = false;
  let operationError = null;
  const checks = [
    { check: 'MANIFEST_CONTRACT', outcome: 'PASS' },
    { check: 'ARTIFACT_SHA256_AND_SIZE', outcome: 'PASS' },
    { check: 'UPLOAD_ARCHIVE_PATH_SAFETY', outcome: 'PASS' },
  ];
  try {
    compose(['exec', '-T', 'db', 'createdb', '-U', databaseUser, temporaryDatabase], {
      code: 'ISOLATED_DATABASE_CREATE_FAILED',
    });
    databaseCreated = true;
    await pipeFileToProcess(
      databasePath,
      'docker',
      [
        'compose', 'exec', '-T', 'db', 'pg_restore',
        '-U', databaseUser,
        '-d', temporaryDatabase,
        '--no-owner',
        '--no-privileges',
        '--exit-on-error',
      ],
      { code: 'ISOLATED_DATABASE_RESTORE_FAILED' },
    );
    checks.push({ check: 'ISOLATED_DATABASE_RESTORE', outcome: 'PASS' });
    const verificationEnvironment = {
      ...process.env,
      DATABASE_URL: temporaryDatabaseUrl(environment, temporaryDatabase),
    };
    compose(
      ['run', '--rm', '--no-deps', '-e', 'DATABASE_URL', 'api', 'npm', 'run', 'db:verify'],
      { env: verificationEnvironment, code: 'RESTORED_DATABASE_INVARIANTS_FAILED' },
    );
    checks.push({ check: 'RESTORED_DATABASE_INVARIANTS', outcome: 'PASS' });

    docker(['volume', 'create', temporaryVolume], { code: 'ISOLATED_UPLOAD_VOLUME_CREATE_FAILED' });
    volumeCreated = true;
    await pipeFileToProcess(
      uploadsPath,
      'docker',
      [
        'run', '--rm', '-i',
        '--mount', `type=volume,src=${temporaryVolume},dst=/restore`,
        RECOVERY_IMAGE,
        'tar', '-C', '/restore', '-xf', '-',
      ],
      { code: 'ISOLATED_UPLOAD_RESTORE_FAILED' },
    );
    checks.push({ check: 'ISOLATED_UPLOAD_RESTORE', outcome: 'PASS' });
    const restoredOutput = docker(
      [
        'run', '--rm',
        '--mount', `type=volume,src=${temporaryVolume},dst=/restore,readonly`,
        RECOVERY_IMAGE,
        'find', '/restore', '-mindepth', '1', '-print',
      ],
      { code: 'ISOLATED_UPLOAD_INVENTORY_FAILED' },
    ).stdout;
    const restoredEntries = validateArchiveEntries(
      restoredOutput
        ? restoredOutput.split(/\r?\n/).map((entry) => entry.replace(/^\/restore\/?/, ''))
        : [],
    );
    assert(
      JSON.stringify(restoredEntries) === JSON.stringify(uploadEntries),
      'ISOLATED_UPLOAD_INVENTORY_MISMATCH',
    );
    checks.push({ check: 'RESTORED_UPLOAD_INVENTORY', outcome: 'PASS' });
  } catch (error) {
    operationError = error;
  } finally {
    if (databaseCreated) {
      const result = compose(
        ['exec', '-T', 'db', 'dropdb', '-U', databaseUser, '--if-exists', temporaryDatabase],
        { allowFailure: true },
      );
      databaseRemoved = result.status === 0;
    }
    if (volumeCreated) {
      const result = docker(['volume', 'rm', temporaryVolume], { allowFailure: true });
      volumeRemoved = result.status === 0;
    }
  }
  if (operationError) throw operationError;
  assert(databaseRemoved && volumeRemoved, 'ISOLATED_RESTORE_CLEANUP_FAILED');
  checks.push({ check: 'TEMPORARY_RESOURCES_REMOVED', outcome: 'PASS' });

  const report = {
    reportVersion: 1,
    generatedAt: new Date().toISOString(),
    purpose: RESTORE_REPORT_PURPOSE,
    sensitiveDataIncluded: false,
    subjectIdentifiersIncluded: false,
    credentialsIncluded: false,
    backupReference: opaqueReference(source.bytes),
    backup: {
      manifestVersion: source.document.manifestVersion,
      applicationVersion: source.document.applicationVersion,
      databaseArtifactVerified: true,
      uploadArtifactVerified: true,
      uploadEntryCount: uploadEntries.length,
    },
    isolation: {
      activeDatabaseModified: false,
      activeUploadVolumeModified: false,
      temporaryDatabaseRemoved: databaseRemoved,
      temporaryUploadVolumeRemoved: volumeRemoved,
    },
    checks,
    overall: 'PASS',
  };
  const reportValidation = validateSanitizedRestoreReport(report);
  assert(reportValidation.ok, 'GENERATED_RESTORE_REPORT_INVALID');
  return writeOperationalReport(report, options.report, 'restore-verification');
}

async function diagnostics(options = {}) {
  const environment = await readEnvironment();
  const controls = validateOperationalClinicalOneProfile(environment);
  ensureDocker();
  const services = ['db', 'storage-init', 'migrate', 'api', 'worker', 'web'].map(containerState);
  const longRunningHealthy = services
    .filter((service) => ['db', 'api', 'worker', 'web'].includes(service.service))
    .every((service) => service.status === 'running' && service.health === 'healthy');
  const oneShotsSuccessful = services
    .filter((service) => ['storage-init', 'migrate'].includes(service.service))
    .every((service) => service.status === 'missing'
      || (service.status === 'exited' && service.exitCode === 0));
  const report = {
    reportVersion: 1,
    generatedAt: new Date().toISOString(),
    purpose: 'ZERO2_LOCAL_OPERATIONAL_DIAGNOSTICS',
    sensitiveDataIncluded: false,
    subjectIdentifiersIncluded: false,
    credentialsIncluded: false,
    topology: 'SINGLE_HOST_LOOPBACK',
    services,
    storage: {
      freeBytes: await freeBytes(PROJECT_ROOT),
    },
    controls: {
      deploymentProfile: controls.deploymentProfile,
      clinicalOneApiCapability: controls.apiCapability,
      clinicalOneSchedule: controls.schedule,
      credentialState: await credentialState(environment),
    },
    overall: longRunningHealthy && oneShotsSuccessful ? 'OPERATIONAL' : 'DEGRADED',
  };
  return writeOperationalReport(report, options.report, 'diagnostics');
}

function help() {
  console.log(`ZERO2 Batch 8D local operations\n\nUsage:\n  npm run ops:preflight\n  npm run ops:backup -- --output ../zero2-backups\n  npm run ops:restore:verify -- --manifest <external manifest.json>\n  npm run ops:backup-restore:test -- --output ../zero2-backups\n  npm run ops:diagnostics\n\nSafety:\n  Backups must stay outside the repository and are sensitive.\n  Restore verification uses a random new database and Docker volume.\n  The active database and existing Docker volumes are never replaced or deleted.`);
}

async function main() {
  const [command = 'help', ...argumentsValue] = process.argv.slice(2);
  if (command === 'help' || command === '--help' || command === '-h') {
    assert(argumentsValue.length === 0, 'HELP_ACCEPTS_NO_OPTIONS');
    help();
    return;
  }
  if (command === 'preflight') {
    assertKnownOptions(argumentsValue, ['--min-free-bytes']);
    const result = await preflight({
      minimumFreeBytes: commandOption(argumentsValue, '--min-free-bytes', String(MINIMUM_FREE_BYTES)),
    });
    console.log(JSON.stringify(result, null, 2));
    return;
  }
  if (command === 'backup') {
    assertKnownOptions(argumentsValue, ['--output', '--min-free-bytes']);
    const manifestPath = await createBackup({
      output: commandOption(argumentsValue, '--output', '../zero2-backups'),
      minimumFreeBytes: commandOption(argumentsValue, '--min-free-bytes', String(MINIMUM_FREE_BYTES)),
    });
    console.log(`ZERO2 sensitive local backup created. Manifest: ${manifestPath}`);
    return;
  }
  if (command === 'restore-verify') {
    assertKnownOptions(argumentsValue, ['--manifest', '--report']);
    const reportPath = await verifyRestore({
      manifest: commandOption(argumentsValue, '--manifest'),
      report: commandOption(argumentsValue, '--report'),
    });
    console.log(`ZERO2 isolated restore verification passed. Sanitized report: ${reportPath}`);
    return;
  }
  if (command === 'backup-restore-test') {
    assertKnownOptions(argumentsValue, ['--output', '--report', '--min-free-bytes']);
    const manifestPath = await createBackup({
      output: commandOption(argumentsValue, '--output', '../zero2-backups'),
      minimumFreeBytes: commandOption(argumentsValue, '--min-free-bytes', String(MINIMUM_FREE_BYTES)),
    });
    const reportPath = await verifyRestore({
      manifest: manifestPath,
      report: commandOption(argumentsValue, '--report'),
    });
    console.log(`ZERO2 Batch 8D backup/restore acceptance passed. Manifest: ${manifestPath}`);
    console.log(`Sanitized report: ${reportPath}`);
    return;
  }
  if (command === 'diagnostics') {
    assertKnownOptions(argumentsValue, ['--report']);
    const reportPath = await diagnostics({ report: commandOption(argumentsValue, '--report') });
    console.log(`ZERO2 sanitized operational diagnostics written: ${reportPath}`);
    return;
  }
  throw new Error(`UNKNOWN_LOCAL_OPERATION_${command}`);
}

main().catch((error) => {
  console.error(`ZERO2 local operation failed safely: ${error instanceof Error ? error.message : 'UNKNOWN_ERROR'}`);
  process.exitCode = 1;
});
