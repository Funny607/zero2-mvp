import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SCRIPT_DIRECTORY = path.dirname(fileURLToPath(import.meta.url));
export const PROJECT_ROOT = path.resolve(SCRIPT_DIRECTORY, '..');

const EXPECTED_CAPABILITIES = Object.freeze([
  'DEPLOYMENT_PROFILE_AWARE_PREFLIGHT',
  'CURRENT_SOURCE_DEPLOY_OR_UPDATE',
  'QUIESCED_DATABASE_AND_UPLOAD_BACKUP',
  'SHA256_BACKUP_MANIFEST',
  'ISOLATED_DATABASE_RESTORE_VERIFICATION',
  'ISOLATED_UPLOAD_VOLUME_RESTORE_VERIFICATION',
  'SANITIZED_OPERATIONAL_DIAGNOSTICS',
  'BOUNDED_DOCKER_JSON_LOGGING',
]);

const EXPECTED_EXCLUSIONS = Object.freeze([
  'ORGANISATION_PRODUCTION_HOSTING_APPROVAL',
  'TLS_TERMINATION',
  'CENTRAL_LOG_AGGREGATION_OR_ALERTING',
  'AUTOMATIC_DESTRUCTIVE_RETENTION',
  'IN_PLACE_RESTORE_OR_VOLUME_REPLACEMENT',
  'SSO',
  'STAGE2_FINAL_RULES',
  'STAGE3',
  'CLINICAL_ONE_WRITE_BACK',
]);

const POWERSHELL_FILES = Object.freeze([
  'deploy_product.ps1',
  'update_product.ps1',
  'backup_product.ps1',
  'restore_product.ps1',
  'verify_product_deployment.ps1',
  'test_backup_restore.ps1',
]);

function arraysEqual(left, right) {
  return Array.isArray(left)
    && Array.isArray(right)
    && left.length === right.length
    && left.every((value, index) => value === right[index]);
}

async function json(root, relativePath) {
  return JSON.parse(await readFile(path.join(root, relativePath), 'utf8'));
}

async function loadSources(root) {
  const powershell = {};
  for (const file of POWERSHELL_FILES) {
    powershell[file] = await readFile(path.join(root, 'scripts', file), 'utf8');
  }
  return {
    cli: await readFile(path.join(root, 'scripts/local-operations.mjs'), 'utf8'),
    library: await readFile(path.join(root, 'scripts/local-operations-lib.mjs'), 'utf8'),
    compose: await readFile(path.join(root, 'docker-compose.yml'), 'utf8'),
    dockerignore: await readFile(path.join(root, '.dockerignore'), 'utf8'),
    environment: await readFile(path.join(root, '.env.example'), 'utf8'),
    workflow: await readFile(path.join(root, '.github/workflows/ci.yml'), 'utf8'),
    powershell,
  };
}

async function loadDocuments(root) {
  return {
    operations: await json(root, 'contracts/local-operations.v1.json'),
    scope: await json(root, 'contracts/product-scope.v1.json'),
    release: await json(root, 'contracts/product-release.v1.json'),
    package: await json(root, 'package.json'),
  };
}

function add(errors, condition, message) {
  if (!condition) errors.push(message);
}

function validateContract(documents, errors) {
  const operations = documents.operations;
  const scope = documents.scope;
  const release = documents.release;
  const packageDocument = documents.package;
  add(errors, operations?.schemaVersion === 1, 'Local operations schemaVersion must be 1.');
  add(
    errors,
    operations?.classification === 'OPTIONAL_SINGLE_HOST_LOCAL_OPERATIONS',
    'Batch 8D must remain an optional single-host local operations extension.',
  );
  add(
    errors,
    operations?.scopeId === scope?.scopeId && operations?.scopeId === release?.scopeId,
    'Batch 8D, product scope, and release scope IDs must match.',
  );
  add(
    errors,
    operations?.applicationVersion === packageDocument?.version
      && operations?.applicationVersion === release?.applicationVersion,
    'Batch 8D application version must match the product release.',
  );
  add(
    errors,
    release?.qualification?.localOperationsCommand === 'npm run verify:batch8d'
      && release?.qualification?.windowsLocalOperationsCommand === 'scripts/verify_product_deployment.ps1',
    'Product release qualification must include Batch 8D operations.',
  );
  add(errors, arraysEqual(operations?.capabilities, EXPECTED_CAPABILITIES), 'Batch 8D capabilities have drifted.');
  add(errors, arraysEqual(operations?.explicitExclusions, EXPECTED_EXCLUSIONS), 'Batch 8D exclusions have drifted.');
  add(errors, operations?.supportedEnvironment?.host === 'WINDOWS_11', 'Batch 8D host must remain Windows 11.');
  add(
    errors,
    operations?.supportedEnvironment?.runtime === 'DOCKER_DESKTOP_COMPOSE_V2'
      && operations?.supportedEnvironment?.topology === 'SINGLE_HOST_LOOPBACK',
    'Batch 8D runtime must remain single-host loopback Docker Desktop.',
  );
  const safety = operations?.safety;
  add(errors, safety?.backupRoot === 'OUTSIDE_REPOSITORY', 'Backups must remain outside the repository.');
  add(errors, safety?.credentialFileIncluded === false, 'Clinical One credentials must be excluded from backups.');
  add(errors, safety?.clinicalOneCheckedInRuntime === 'FAIL_CLOSED', 'Clinical One must remain fail-closed.');
  add(
    errors,
    safety?.clinicalOneCustomerRuntime === 'API_CAPABILITY_ENABLED_SCHEDULE_STOPPED_TEST_GATES_DISABLED',
    'Customer operations must enable the API capability while keeping the initial schedule and test gates disabled.',
  );
  add(errors, safety?.existingDockerVolumeDeletion === 'FORBIDDEN', 'Existing Docker volume deletion must remain forbidden.');
  add(errors, safety?.inPlaceDatabaseRestore === 'FORBIDDEN', 'In-place database restore must remain forbidden.');
  add(errors, safety?.automaticBackupRetentionDeletion === 'FORBIDDEN', 'Automatic backup deletion must remain forbidden.');
  add(errors, safety?.writerQuiescenceRequired === true, 'Writer quiescence must remain required.');
  add(
    errors,
    arraysEqual(operations?.backup?.requiredArtifacts, ['database.dump', 'uploads.tar', 'manifest.json']),
    'Batch 8D backup artifacts have drifted.',
  );
  const expectedCommands = {
    staticVerification: 'npm run ops:check',
    preflight: 'npm run ops:preflight',
    backup: 'npm run ops:backup',
    restoreVerification: 'npm run ops:restore:verify',
    backupRestoreAcceptance: 'npm run ops:backup-restore:test',
    diagnostics: 'npm run ops:diagnostics',
    batchVerification: 'npm run verify:batch8d',
    windowsDeployment: 'scripts/deploy_product.ps1',
    windowsUpdate: 'scripts/update_product.ps1',
    windowsBackup: 'scripts/backup_product.ps1',
    windowsRestoreVerification: 'scripts/restore_product.ps1',
    windowsDeploymentVerification: 'scripts/verify_product_deployment.ps1',
    windowsBackupRestoreAcceptance: 'scripts/test_backup_restore.ps1',
  };
  for (const [key, value] of Object.entries(expectedCommands)) {
    add(errors, operations?.commands?.[key] === value, `Batch 8D command ${key} has drifted.`);
  }
  add(
    errors,
    operations?.restoreVerification?.databaseTarget === 'RANDOM_NEW_DATABASE'
      && operations?.restoreVerification?.uploadTarget === 'RANDOM_NEW_DOCKER_VOLUME'
      && operations?.restoreVerification?.activeDatabaseOrUploadVolumeModified === false,
    'Restore verification must stay isolated from active data.',
  );
  add(
    errors,
    release?.deliveryState?.productionPlatform === 'EXCLUDED',
    'Batch 8D must not claim organisation production-platform approval.',
  );
  const productionRequirement = scope?.requirements?.find((item) => item.id === 'PRODUCTION-PLATFORM-EXCLUDED');
  add(errors, productionRequirement?.status === 'EXCLUDED', 'Production platform scope must remain excluded.');
}

function validateWiring(documents, sources, errors) {
  const scripts = documents.package?.scripts ?? {};
  const expectedScripts = {
    'ops:check': 'node scripts/verify-local-operations.mjs',
    'ops:preflight': 'node scripts/local-operations.mjs preflight',
    'ops:backup': 'node scripts/local-operations.mjs backup',
    'ops:restore:verify': 'node scripts/local-operations.mjs restore-verify',
    'ops:backup-restore:test': 'node scripts/local-operations.mjs backup-restore-test',
    'ops:diagnostics': 'node scripts/local-operations.mjs diagnostics',
    'verify:batch8d': 'npm run verify:batch8c && npm run ops:check',
  };
  for (const [key, value] of Object.entries(expectedScripts)) {
    add(errors, scripts[key] === value, `package.json script ${key} is missing or invalid.`);
  }
  add(
    errors,
    scripts['test:foundation']?.includes('verify-local-operations.test.mjs'),
    'Batch 8D tests must remain in the foundation gate.',
  );

  for (const anchor of [
    'resolveExternalBackupRoot',
    "const WRITER_SERVICES = Object.freeze(['web', 'api', 'worker'])",
    'zero2_restore_verify_',
    'zero2_restore_verify_uploads_',
    "['volume', 'rm', temporaryVolume]",
    'activeDatabaseModified: false',
    'existingVolumeDeleted: false',
    'dst=/source,readonly',
    'validateSanitizedRestoreReport',
  ]) {
    add(errors, sources.cli.includes(anchor), `Local operations CLI is missing safety anchor: ${anchor}.`);
  }
  const destructiveComposeText = /compose[\s\S]{0,80}(?:down\s+--volumes|down\s+-v)/i;
  const destructiveComposeArray = /compose\(\s*\[\s*['"]down['"]\s*,\s*['"](?:--volumes|-v)['"]/i;
  add(
    errors,
    !destructiveComposeText.test(sources.cli) && !destructiveComposeArray.test(sources.cli),
    'CLI must not delete Compose volumes.',
  );
  add(errors, !sources.cli.includes('rm(finalDirectory'), 'CLI must not automatically delete completed backups.');
  const volumeRemovalMatches = sources.cli.match(/\['volume', 'rm', temporaryVolume\]/g) ?? [];
  add(errors, volumeRemovalMatches.length === 1, 'Only the tool-created temporary upload volume may be removed.');

  add(errors, sources.compose.includes('x-zero2-logging: &zero2-logging'), 'Compose bounded logging anchor is missing.');
  const loggingAssignments = sources.compose.match(/logging:\s+\*zero2-logging/g) ?? [];
  add(errors, loggingAssignments.length === 6, 'All six Compose services must use bounded logging.');
  add(errors, sources.environment.includes('DOCKER_LOG_MAX_SIZE=10m'), 'Default Docker log size is missing.');
  add(errors, sources.environment.includes('DOCKER_LOG_MAX_FILES=5'), 'Default Docker log file count is missing.');
  for (const ignored of ['reports', 'release', 'database-backups', 'zero2-backups', 'clinical_one.json']) {
    add(
      errors,
      sources.dockerignore.split(/\r?\n/).includes(ignored),
      `.dockerignore must exclude ${ignored} from build contexts.`,
    );
  }
  add(
    errors,
    sources.dockerignore
      .split(/\r?\n/)
      .includes('!scripts/disable-clinical-one-sync.mjs'),
    '.dockerignore must include the internal Clinical One disable script in the build context.',
  );
  add(
    errors,
    sources.workflow.includes('npm run ops:backup-restore:test'),
    'Docker CI must run the isolated Batch 8D backup/restore acceptance.',
  );

  for (const [file, source] of Object.entries(sources.powershell)) {
    add(errors, source.includes('$ErrorActionPreference = "Stop"'), `${file} must fail closed.`);
    add(errors, source.includes('Set-StrictMode -Version Latest'), `${file} must enable strict mode.`);
    add(errors, !/docker\s+(?:compose\s+down\s+(?:-v|--volumes)|volume\s+rm)/i.test(source), `${file} must not delete Docker volumes.`);
    add(errors, !/Remove-Item/i.test(source), `${file} must not delete local data or backups.`);
  }
  add(errors, sources.powershell['deploy_product.ps1'].includes('npm run ops:preflight'), 'Deployment wrapper must run preflight.');
  add(errors, sources.powershell['update_product.ps1'].includes('npm run ops:backup'), 'Update wrapper must create a backup first.');
  add(errors, sources.powershell['restore_product.ps1'].includes('npm run ops:restore:verify'), 'Restore wrapper must remain isolated verification only.');
  add(errors, sources.powershell['test_backup_restore.ps1'].includes('npm run ops:backup-restore:test'), 'Backup/restore wrapper must run the full acceptance.');
}

export async function validateLocalOperations(options = {}) {
  const root = options.root ?? PROJECT_ROOT;
  const documents = options.documents ?? await loadDocuments(root);
  const sources = options.sources ?? await loadSources(root);
  const errors = [];
  validateContract(documents, errors);
  validateWiring(documents, sources, errors);
  return {
    ok: errors.length === 0,
    errors,
    operationsId: documents.operations?.operationsId,
    capabilityCount: documents.operations?.capabilities?.length ?? 0,
    powershellEntryCount: Object.keys(sources.powershell ?? {}).length,
    documents,
  };
}

async function main() {
  if (process.argv.length !== 2) throw new Error('verify-local-operations accepts no arguments.');
  const result = await validateLocalOperations();
  if (!result.ok) {
    console.error(result.errors.map((error) => `- ${error}`).join('\n'));
    process.exitCode = 1;
    return;
  }
  console.log(
    `ZERO2 Batch 8D local operations gate passed: ${result.capabilityCount} capabilities and ${result.powershellEntryCount} PowerShell entry points.`,
  );
}

if (process.argv[1]
    && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
