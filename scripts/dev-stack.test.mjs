import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import {
  databaseCredentialMismatchMessage,
  isDatabaseCredentialMismatch,
} from './dev-stack-diagnostics.mjs';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const scriptPath = join(projectRoot, 'scripts', 'dev-stack.mjs');

function run(args, environment = {}) {
  return spawnSync(process.execPath, [scriptPath, ...args], {
    cwd: projectRoot,
    encoding: 'utf8',
    env: { ...process.env, ...environment },
  });
}

function value(source, key) {
  const match = source.match(new RegExp(`^${key}=(.*)$`, 'm'));
  return match?.[1] ?? '';
}

test('setup generates a valid private development environment without overwriting it', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'zero2-dev-stack-'));
  const target = join(directory, '.env');
  try {
    const first = run(['setup', '--stack-env-file', target]);
    assert.equal(first.status, 0, first.stderr);
    const source = await readFile(target, 'utf8');
    assert.equal(value(source, 'NODE_ENV'), 'development');
    assert.equal(value(source, 'BIND_ADDRESS'), '127.0.0.1');
    assert.equal(value(source, 'ENABLE_API_DOCS'), 'true');
    assert.equal(value(source, 'DEMO_USER_PASSWORD'), 'Password123!');
    assert.ok(value(source, 'JWT_SECRET').length >= 32);
    assert.doesNotMatch(source, /replace-this|replace-with-a-random/);

    const databaseUrl = new URL(value(source, 'DATABASE_URL'));
    assert.equal(databaseUrl.hostname, 'db');
    assert.equal(databaseUrl.username, value(source, 'POSTGRES_USER'));
    assert.equal(databaseUrl.password, value(source, 'POSTGRES_PASSWORD'));
    assert.equal(databaseUrl.pathname.slice(1), value(source, 'POSTGRES_DB'));

    if (process.platform !== 'win32') {
      assert.equal((await stat(target)).mode & 0o777, 0o600);
    }

    const second = run(['setup', '--stack-env-file', target]);
    assert.equal(second.status, 0, second.stderr);
    assert.match(second.stdout, /was not overwritten/);
    assert.equal(await readFile(target, 'utf8'), source);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('customer setup enables product capabilities without credentials, UAT gates, demo users, or a running schedule', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'zero2-customer-stack-'));
  const target = join(directory, '.env');
  const profile = join(directory, 'CUSTOMER_PROFILE.env');
  try {
    await writeFile(profile, [
      'CLINICAL_ONE_DOMAIN=https://clinical-one.customer.test',
      'CLINICAL_ONE_STUDY_ID=6CB2D67E502542918EEE047B62361193',
      'CLINICAL_ONE_MODE=test',
      'CLINICAL_ONE_TOKEN_URL=https://identity.customer.test/oauth/token',
      'CLINICAL_ONE_SCOPE=customer.ec-dc-svc.all customer.ec-dataintegration-svc.all',
      'CLINICAL_ONE_ALLOWED_API_HOSTS=clinical-one.customer.test',
      'CLINICAL_ONE_ALLOWED_TOKEN_HOSTS=identity.customer.test',
      '',
    ].join('\n'), 'utf8');

    const first = run([
      'customer-setup',
      '--stack-env-file', target,
      '--customer-profile-file', profile,
    ]);
    assert.equal(first.status, 0, first.stderr);
    const source = await readFile(target, 'utf8');
    assert.equal(value(source, 'COMPOSE_PROJECT_NAME'), 'zero2-mvp-customer');
    assert.equal(value(source, 'ZERO2_DEPLOYMENT_PROFILE'), 'CUSTOMER');
    assert.equal(value(source, 'NODE_ENV'), 'production');
    assert.equal(value(source, 'ENABLE_API_DOCS'), 'false');
    assert.equal(value(source, 'DEMO_USER_PASSWORD'), '');
    assert.equal(value(source, 'C1_ADMIN_CREDENTIALS_ENABLED'), 'true');
    assert.equal(value(source, 'C1_API_SYNC_ENABLED'), 'true');
    assert.equal(value(source, 'C1_SYNC_SOURCE'), 'API');
    assert.equal(value(source, 'C1_SYNC_MAPPING_VERSION'), 'zero2-test-stage1-1.0.0.37-v6');
    assert.equal(value(source, 'C1_SYNC_SCHEDULE_ENABLED'), 'false');
    assert.equal(value(source, 'C1_UAT_ACTIVE'), 'false');
    assert.equal(value(source, 'C1_APPROVED_SUBJECT_UAT_ACTIVE'), 'false');
    assert.equal(value(source, 'C1_LIVE_DEMO_SUBJECT_SCOPE_ACTIVE'), 'false');
    assert.equal(value(source, 'C1_SYNC_UAT_ACCEPTANCE_ID'), '');
    assert.equal(value(source, 'C1_SYNC_UAT_ACCEPTANCE_FINGERPRINT'), '');
    assert.equal(value(source, 'CLINICAL_ONE_CLIENT_ID'), '');
    assert.equal(value(source, 'CLINICAL_ONE_CLIENT_SECRET'), '');
    assert.equal(value(source, 'C1_CREDENTIAL_FILE'), '');
    assert.ok(value(source, 'JWT_SECRET').length >= 32);
    assert.doesNotMatch(source, /Password123!/);

    const second = run([
      'customer-setup',
      '--stack-env-file', target,
      '--customer-profile-file', profile,
    ]);
    assert.equal(second.status, 0, second.stderr);
    assert.equal(await readFile(target, 'utf8'), source);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('customer setup rejects credentials embedded in its metadata profile', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'zero2-customer-secret-'));
  const target = join(directory, '.env');
  const profile = join(directory, 'CUSTOMER_PROFILE.env');
  try {
    await writeFile(profile, [
      'CLINICAL_ONE_CLIENT_SECRET=must-not-be-packaged',
      'CLINICAL_ONE_DOMAIN=https://clinical-one.customer.test',
      '',
    ].join('\n'), 'utf8');
    const result = run([
      'customer-setup',
      '--stack-env-file', target,
      '--customer-profile-file', profile,
    ]);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /must never be stored/);
    assert.equal(existsSync(target), false);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('validate rejects the committed placeholder environment', () => {
  const result = run([
    'validate',
    '--stack-env-file',
    join(projectRoot, '.env.example'),
  ]);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /JWT_SECRET must be a non-placeholder value/);
});

test('validate rejects the documented password on a non-loopback bind address', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'zero2-dev-stack-bind-'));
  const target = join(directory, '.env');
  try {
    const setup = run(['setup', '--stack-env-file', target]);
    assert.equal(setup.status, 0, setup.stderr);
    const source = await readFile(target, 'utf8');
    await writeFile(
      target,
      source.replace('BIND_ADDRESS=127.0.0.1', 'BIND_ADDRESS=0.0.0.0'),
      'utf8',
    );
    const result = run(['validate', '--stack-env-file', target]);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /demo password can only be used with a loopback/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('validate applies the same process-local port overrides as Docker Compose', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'zero2-dev-stack-ports-'));
  const target = join(directory, '.env');
  try {
    const setup = run(['setup', '--stack-env-file', target]);
    assert.equal(setup.status, 0, setup.stderr);

    const alternate = run(
      ['validate', '--stack-env-file', target],
      { API_PORT: '13000', WEB_PORT: '18080' },
    );
    assert.equal(alternate.status, 0, alternate.stderr);

    const invalid = run(
      ['validate', '--stack-env-file', target],
      { WEB_PORT: '70000' },
    );
    assert.notEqual(invalid.status, 0);
    assert.match(invalid.stderr, /WEB_PORT must be an integer between 1 and 65535/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('help documents volume-preserving lifecycle commands', () => {
  const result = run(['help']);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /dev:up/);
  assert.match(result.stdout, /dev:down/);
  assert.match(result.stdout, /never deletes Docker volumes/);
});

test('Windows customer installer uses a one-time private administrator and removes bootstrap container metadata', async () => {
  const [installer, deploy, compose, seed] = await Promise.all([
    readFile(join(projectRoot, 'INSTALL_ZERO2.ps1'), 'utf8'),
    readFile(join(projectRoot, 'scripts', 'deploy_product.ps1'), 'utf8'),
    readFile(join(projectRoot, 'docker-compose.yml'), 'utf8'),
    readFile(join(projectRoot, 'prisma', 'seed.ts'), 'utf8'),
  ]);
  assert.match(installer, /Read-Host "Administrator password" -AsSecureString/);
  assert.match(installer, /ZERO2_BOOTSTRAP_ADMIN_PASSWORD/);
  assert.match(installer, /Remove-Item Env:ZERO2_BOOTSTRAP_ADMIN_PASSWORD/);
  assert.doesNotMatch(installer, /Password123!/);
  assert.match(deploy, /npm run customer:setup/);
  assert.match(deploy, /\$ComposeDeploymentAttempted\s*=\s*\$true/);
  assert.match(
    deploy,
    /finally\s*\{[\s\S]*docker compose rm --stop --force migrate/,
  );
  for (const key of [
    'ZERO2_BOOTSTRAP_ADMIN_EMAIL',
    'ZERO2_BOOTSTRAP_ADMIN_NAME',
    'ZERO2_BOOTSTRAP_ADMIN_PASSWORD',
  ]) {
    assert.equal(
      [...compose.matchAll(new RegExp(`^\\s+${key}:`, 'gm'))].length,
      1,
    );
  }
  assert.match(seed, /deploymentProfile === 'CUSTOMER'/);
  assert.match(seed, /getZero2DeploymentProfile\(\) !== 'CUSTOMER'/);
  assert.match(seed, /mustChangePassword: false/);
});

test('database credential mismatch detection recognizes PostgreSQL and Prisma failures', () => {
  assert.equal(isDatabaseCredentialMismatch('Error: P1000: Authentication failed'), true);
  assert.equal(
    isDatabaseCredentialMismatch('FATAL: password authentication failed for user "zero2"'),
    true,
  );
  assert.equal(isDatabaseCredentialMismatch('ECONNREFUSED db:5432'), false);
});

test('database mismatch guidance names the exact volume and requires a manual destructive step', () => {
  const message = databaseCredentialMismatchMessage('zero2-mvp_zero2_pgdata');
  assert.match(message, /restore the previous \.env/);
  assert.match(message, /docker volume rm "zero2-mvp_zero2_pgdata"/);
  assert.match(message, /permanently deletes its local database/);
  assert.match(message, /never\s+removes Docker volumes automatically/);
});

test('PowerShell Docker verification diagnoses credential mismatch without deleting data', async () => {
  const source = await readFile(
    join(projectRoot, 'scripts', 'verify_docker_stack.ps1'),
    'utf8',
  );
  assert.match(source, /Write-DatabaseCredentialMismatchDiagnosis/);
  assert.match(source, /\\bP1000\\b\|password authentication failed/);
  assert.match(source, /Get-DatabaseVolumeName/);
  assert.match(source, /docker volume rm/);
  assert.match(source, /never\s*\r?\nremoves Docker volumes automatically/);
  assert.doesNotMatch(source, /&\s*docker\s+volume\s+rm/i);
});

test('Clinical One Stage B PowerShell runner uses the current mapping and restores process state', async () => {
  const source = await readFile(
    join(projectRoot, 'scripts', 'run-clinical-one-stage-b.ps1'),
    'utf8',
  );
  assert.match(source, /Read-Host "Input one approved Clinical One TEST subject number"/);
  assert.match(source, /\$env:C1_PROBE_SUBJECT_NUMBER\s*=\s*\$SubjectNumber/);
  assert.match(
    source,
    /\$env:C1_PROBE_MAPPING_VERSION\s*=\s*\$MappingVersion/,
  );
  assert.match(source, /zero2-test-stage1-1\.0\.0\.37-v6/);
  assert.match(source, /Missing project \.env/);
  assert.match(source, /C1_CREDENTIAL_FILE/);
  assert.match(source, /Remove-Item Env:C1_PROBE_SUBJECT_ID/);
  assert.match(source, /finally\s*\{/);
  assert.match(source, /Set-Item -LiteralPath "Env:\$name"/);
  assert.match(source, /Remove-Item -LiteralPath "Env:\$name"/);
  assert.doesNotMatch(source, /Copy-Item\s+["']\.env\.example["']\s+["']\.env["']/);
  assert.doesNotMatch(source, /Write-(?:Host|Output)[^\r\n]*\$SubjectNumber/i);
  assert.doesNotMatch(source, /Set-Content|Add-Content|Out-File/);
});

test('Batch 7H publication preserves fail-closed Clinical One defaults', async () => {
  const source = await readFile(join(projectRoot, '.env.example'), 'utf8');
  assert.equal(value(source, 'C1_API_SYNC_ENABLED'), 'false');
  assert.equal(value(source, 'C1_SYNC_SCHEDULE_ENABLED'), 'false');
  assert.equal(
    value(source, 'C1_SYNC_MAPPING_VERSION'),
    'zero2-test-stage1-1.0.0.37-v1',
  );
  assert.equal(
    value(source, 'C1_PROBE_MAPPING_VERSION'),
    'zero2-test-stage1-1.0.0.37-v3',
  );
});

test('Batch 7I UAT override is explicit, temporary, v6, and schedule-disabled', async () => {
  const source = await readFile(
    join(projectRoot, 'docker-compose.c1-uat.yml'),
    'utf8',
  );
  assert.equal([...source.matchAll(/C1_UAT_ACTIVE:\s*"true"/g)].length, 2);
  assert.equal(
    [...source.matchAll(/C1_API_SYNC_ENABLED:\s*"true"/g)].length,
    2,
  );
  assert.equal(
    [...source.matchAll(/C1_SYNC_SCHEDULE_ENABLED:\s*"false"/g)].length,
    2,
  );
  assert.equal(
    [...source.matchAll(/C1_SYNC_MAPPING_VERSION:\s*zero2-test-stage1-1\.0\.0\.37-v6/g)]
      .length,
    2,
  );
  assert.equal([...source.matchAll(/JOB_MAX_ATTEMPTS:\s*"1"/g)].length, 2);
  assert.equal([...source.matchAll(/MAX_C1_RETRIES:\s*"1"/g)].length, 2);
  assert.equal(
    [...source.matchAll(/C1_SYNC_UAT_ACCEPTANCE_ID:\s*""/g)].length,
    2,
  );
  assert.equal(
    [...source.matchAll(/C1_SYNC_UAT_ACCEPTANCE_FINGERPRINT:\s*""/g)]
      .length,
    2,
  );
  assert.equal(
    [...source.matchAll(/STATUS_RECALC_ENABLED:\s*"false"/g)].length,
    2,
  );
  assert.equal(
    [...source.matchAll(/CLINICAL_ONE_CLIENT_ID:\s*"\$\{CLINICAL_ONE_CLIENT_ID:\?/g)]
      .length,
    2,
  );
  assert.equal(
    [...source.matchAll(/CLINICAL_ONE_CLIENT_SECRET:\s*"\$\{CLINICAL_ONE_CLIENT_SECRET:\?/g)]
      .length,
    2,
  );
  assert.doesNotMatch(source, /^\s*(?:ports|volumes):/m);
});

test('Batch 7I runner keeps credentials process-local and always restores the base runtime', async () => {
  const [runner, wrapper] = await Promise.all([
    readFile(
      join(projectRoot, 'scripts', 'run-clinical-one-stage1-uat.ts'),
      'utf8',
    ),
    readFile(
      join(projectRoot, 'scripts', 'run-clinical-one-stage1-uat.ps1'),
      'utf8',
    ),
  ]);

  assert.match(runner, /RUN_ZERO2_TEST_UAT/);
  assert.match(runner, /installClinicalOneProbeCredentials/);
  assert.match(runner, /credentialSource\s*!==\s*'EXTERNAL_JSON'/);
  assert.match(runner, /docker-compose\.c1-uat\.yml/);
  assert.match(runner, /refreshFailClosedRuntime/);
  assert.match(
    runner,
    /Refreshing the fail-closed API and worker from the current source/,
  );
  assert.match(runner, /Restoring the fail-closed base runtime/);
  assert.match(runner, /--force-recreate/);
  assert.match(runner, /restoreSensitiveEnvironment/);
  assert.match(runner, /buildClinicalOneUatReport/);
  assert.match(runner, /buildFailedClinicalOneUatReport/);
  assert.equal([...runner.matchAll(/\bwriteFile\s*\(/g)].length, 1);
  assert.match(runner, /await writeFile\(reportPath, serializedReport,/);
  assert.match(runner, /UAT_REPORT_DIRECTORY[\s\S]*clinical-one-uat/);
  assert.match(runner, /relative\(UAT_REPORT_DIRECTORY, path\)/);
  assert.match(runner, /flag:\s*'wx'/);
  assert.match(runner, /mode:\s*0o600/);
  assert.doesNotMatch(runner, /appendFile/);
  assert.doesNotMatch(
    runner,
    /writeFile\([^;]*(?:clientSecret|clientId|accessToken|credential)/i,
  );
  assert.doesNotMatch(runner, /console\.(?:log|error|warn)/);
  assert.doesNotMatch(runner, /response\.text\s*\(/);

  assert.match(wrapper, /Read-Host "Type RUN_ZERO2_TEST_UAT to continue"/);
  assert.match(wrapper, /\$env:C1_CREDENTIAL_FILE\s*=\s*\$resolvedCredentialPath/);
  assert.match(wrapper, /\$env:C1_UAT_REPORT_PATH\s*=\s*\$reportPath/);
  assert.match(wrapper, /finally\s*\{/);
  assert.match(wrapper, /Remove-Item -LiteralPath "Env:\$name"/);
  assert.doesNotMatch(wrapper, /Get-Content|ConvertFrom-Json/);
  assert.doesNotMatch(wrapper, /Set-Content|Add-Content|Out-File/);
});

test('Batch 7K approved-subject UAT is exact, single-run, cursor-safe, and temporary', async () => {
  const [compose, runner, wrapper, sourceAdapter] = await Promise.all([
    readFile(
      join(projectRoot, 'docker-compose.c1-approved-subject-uat.yml'),
      'utf8',
    ),
    readFile(
      join(projectRoot, 'scripts', 'run-clinical-one-stage1-uat.ts'),
      'utf8',
    ),
    readFile(
      join(projectRoot, 'scripts', 'run-clinical-one-approved-subject-uat.ps1'),
      'utf8',
    ),
    readFile(
      join(projectRoot, 'src', 'clinical-one', 'api-clinical-one-sync.source.ts'),
      'utf8',
    ),
  ]);

  assert.equal(
    [...compose.matchAll(/C1_APPROVED_SUBJECT_UAT_ACTIVE:\s*"true"/g)].length,
    2,
  );
  assert.equal([...compose.matchAll(/C1_UAT_ACTIVE:\s*"false"/g)].length, 2);
  assert.equal(
    [...compose.matchAll(/C1_UAT_APPROVED_SUBJECT_NUMBER:\s*"\$\{C1_UAT_APPROVED_SUBJECT_NUMBER:\?/g)]
      .length,
    2,
  );
  assert.equal(
    [...compose.matchAll(/C1_API_SYNC_ENABLED:\s*"true"/g)].length,
    2,
  );
  assert.equal(
    [...compose.matchAll(/C1_SYNC_SCHEDULE_ENABLED:\s*"false"/g)].length,
    2,
  );
  assert.equal([...compose.matchAll(/JOB_MAX_ATTEMPTS:\s*"1"/g)].length, 2);
  assert.equal([...compose.matchAll(/MAX_C1_RETRIES:\s*"1"/g)].length, 2);
  assert.doesNotMatch(compose, /^\s*(?:ports|volumes):/m);

  assert.match(runner, /RUN_ZERO2_APPROVED_SUBJECT_UAT/);
  assert.match(runner, /execution:\s*'REPROCESS'/);
  assert.match(runner, /cursorCheckpointsEqual/);
  assert.match(runner, /buildClinicalOneApprovedSubjectUatReport/);
  assert.match(runner, /clinical-one-approved-subject-uat/);
  assert.match(sourceAdapter, /findSubjectIdByExactNumber\(subjectNumber\)/);
  assert.match(sourceAdapter, /return \[subjectId\]/);

  assert.match(
    wrapper,
    /Read-Host "Input the same approved Clinical One TEST Subject Number that passed Stage B"/,
  );
  assert.match(
    wrapper,
    /Read-Host "Type RUN_ZERO2_APPROVED_SUBJECT_UAT to continue"/,
  );
  assert.match(
    wrapper,
    /\$env:C1_UAT_APPROVED_SUBJECT_NUMBER\s*=\s*\$ApprovedSubjectNumber/,
  );
  assert.match(wrapper, /finally\s*\{/);
  assert.match(wrapper, /Remove-Item -LiteralPath "Env:\$name"/);
  assert.doesNotMatch(wrapper, /Get-Content|ConvertFrom-Json/);
  assert.doesNotMatch(wrapper, /Set-Content|Add-Content|Out-File/);
});

test('legacy live-demo and manual TEST entry points delegate to the current guarded controls', async () => {
  const [enable, disable, enableWrapper, disableWrapper, manualUiEnable, manualUiDisable, liveGuide] = await Promise.all([
    readFile(
      join(projectRoot, 'scripts', 'enable-clinical-one-manual-test-sync.ps1'),
      'utf8',
    ),
    readFile(
      join(projectRoot, 'scripts', 'disable-clinical-one-manual-test-sync.ps1'),
      'utf8',
    ),
    readFile(
      join(projectRoot, 'scripts', 'enable-clinical-one-live-demo.ps1'),
      'utf8',
    ),
    readFile(
      join(projectRoot, 'scripts', 'disable-clinical-one-live-demo.ps1'),
      'utf8',
    ),
    readFile(
      join(projectRoot, 'scripts', 'enable-clinical-one-manual-ui-sync.ps1'),
      'utf8',
    ),
    readFile(
      join(projectRoot, 'scripts', 'disable-clinical-one-manual-ui-sync.ps1'),
      'utf8',
    ),
    readFile(
      join(projectRoot, 'docs', 'CLINICAL_ONE_LIVE_DEMO.md'),
      'utf8',
    ),
  ]);

  assert.match(enable, /compatibility entry point/);
  assert.match(enable, /enable-clinical-one-all-subject-test-sync\.ps1/);
  assert.match(enable, /does not limit the current all-subject runtime/);
  assert.doesNotMatch(enable, /activate-clinical-one-live-demo\.mjs/);
  assert.doesNotMatch(enable, /docker compose|execution:\s*['"]FULL['"]/);

  assert.match(disable, /compatibility entry point/);
  assert.match(disable, /disable-clinical-one-sync\.ps1/);
  assert.doesNotMatch(disable, /deactivate-clinical-one-live-demo\.mjs/);

  assert.match(enableWrapper, /legacy name/);
  assert.match(enableWrapper, /enable-clinical-one-manual-test-sync\.ps1/);
  assert.match(disableWrapper, /legacy name/);
  assert.match(disableWrapper, /disable-clinical-one-sync\.ps1/);

  assert.match(manualUiEnable, /enable-clinical-one-all-subject-test-sync\.ps1/);
  assert.match(manualUiEnable, /historical pasted PowerShell block/);
  assert.match(manualUiDisable, /disable-clinical-one-sync\.ps1/);
  for (const wrapper of [enable, disable, enableWrapper, disableWrapper, manualUiEnable, manualUiDisable]) {
    assert.doesNotMatch(wrapper, /zero2-live-demo-v\d|Z\d{2}-\d{4}/);
    assert.doesNotMatch(wrapper, /clientSecret|CLINICAL_ONE_CLIENT_SECRET\s*=/);
  }

  assert.match(liveGuide, /old automatic demonstration flow is\s+retired/);
  assert.match(liveGuide, /ENABLE_ZERO2_ALL_SUBJECT_TEST_SYNC/);
  assert.match(liveGuide, /DISABLE_ZERO2_CLINICAL_ONE_SYNC/);
  assert.match(liveGuide, /does not queue FULL, INCREMENTAL, or REPROCESS/);
  assert.doesNotMatch(liveGuide, /ENABLE_ZERO2_LIVE_DEMO_SYNC/);
  assert.doesNotMatch(liveGuide, /60-minute automatic incremental schedule/);
});

test('Windows BAT control enables all-subject TEST sync and restores fail-closed without embedded secrets', async () => {
  const [bat, enable, disable, disableApi, disabledCompose] = await Promise.all([
    readFile(join(projectRoot, 'CLINICAL_ONE_SYNC_CONTROL.bat'), 'utf8'),
    readFile(
      join(projectRoot, 'scripts', 'enable-clinical-one-all-subject-test-sync.ps1'),
      'utf8',
    ),
    readFile(
      join(projectRoot, 'scripts', 'disable-clinical-one-sync.ps1'),
      'utf8',
    ),
    readFile(
      join(projectRoot, 'scripts', 'disable-clinical-one-sync.mjs'),
      'utf8',
    ),
    readFile(join(projectRoot, 'docker-compose.c1-sync-disabled.yml'), 'utf8'),
  ]);

  assert.match(bat, /enable-clinical-one-all-subject-test-sync\.ps1/);
  assert.match(bat, /disable-clinical-one-sync\.ps1/);
  assert.doesNotMatch(bat, /clientId|clientSecret|Z\d{2}-\d{4}/);

  assert.match(enable, /ENABLE_ZERO2_ALL_SUBJECT_TEST_SYNC/);
  assert.match(enable, /docker-compose\.c1-all-subject-test\.yml/);
  assert.match(enable, /zero2-test-stage1-1\.0\.0\.37-v6/);
  assert.match(enable, /Get-ProjectEnvValue/);
  assert.match(enable, /C1_CREDENTIAL_DISCOVERY_PATHS/);
  assert.match(enable, /C1_ADMIN_CREDENTIAL_STORE/);
  assert.match(enable, /manualIncrementalTestSync\s*-eq\s*\$true/);
  assert.match(enable, /manualFullTestSync\s*-eq\s*\$true/);
  assert.match(enable, /manualReprocessTestSync\s*-eq\s*\$true/);
  assert.match(enable, /productionSync\s*-eq\s*\$false/);
  assert.match(enable, /C1_SYNC_SCHEDULE_ENABLED!=='false'/);
  assert.match(enable, /C1_LIVE_DEMO_SUBJECT_SCOPE_ACTIVE!=='false'/);
  assert.match(enable, /docker compose stop api worker/);
  assert.match(enable, /C1_MANUAL_UI_ENABLE_REFUSED_ACTIVE_SYNC/);
  assert.match(enable, /"scheduleEnabled" = false/);
  assert.match(enable, /"nextRunAt" = NULL/);
  assert.match(enable, /SCHEDULE_DISABLED/);
  assert.doesNotMatch(enable, /run-clinical-one-all-subject-full-test\.mjs/);
  assert.doesNotMatch(enable, /CLINICAL_ONE_CLIENT_(?:ID|SECRET)\s*=/);

  assert.match(disable, /DISABLE_ZERO2_CLINICAL_ONE_SYNC/);
  assert.match(disable, /docker-compose\.c1-sync-disabled\.yml/);
  assert.match(disable, /disable-clinical-one-sync\.mjs/);
  assert.match(disableApi, /enabled:\s*false/);
  assert.match(disableApi, /apiGateEnabled\s*!==\s*false/);
  assert.match(disableApi, /clinicalOneSyncConfiguration\.updateMany/);
  assert.match(disableApi, /remainingEnabled\s*!==\s*0/);
  assert.match(disableApi, /subjectDataDeleted:\s*false/);
  assert.doesNotMatch(
    disableApi,
    /admin@zero2\.local|DEMO_USER_PASSWORD|\/auth\/login/,
  );
  assert.doesNotMatch(disableApi, /console\.(?:log|error)|accessToken\s*[,}]/);

  assert.equal(
    [...disabledCompose.matchAll(/C1_API_SYNC_ENABLED:\s*"false"/g)].length,
    2,
  );
  assert.equal(
    [...disabledCompose.matchAll(/C1_SYNC_SCHEDULE_ENABLED:\s*"false"/g)].length,
    2,
  );
  assert.equal(
    [...disabledCompose.matchAll(/C1_LIVE_DEMO_SUBJECT_SCOPE_ACTIVE:\s*"false"/g)].length,
    2,
  );
  assert.doesNotMatch(disabledCompose, /C1_API_SYNC_ENABLED:\s*"true"/);
});

test('live TEST acceptance requires an explicit customer-authorisation acknowledgement', async () => {
  const [cli, wrapper] = await Promise.all([
    readFile(
      join(projectRoot, 'scripts', 'accept-clinical-one-stage1-uat.ts'),
      'utf8',
    ),
    readFile(
      join(projectRoot, 'scripts', 'accept-clinical-one-stage1-uat.ps1'),
      'utf8',
    ),
  ]);
  assert.match(cli, /ACCEPT_ZERO2_CUSTOMER_AUTHORISED_LIVE_SYNC/);
  assert.match(wrapper, /ACCEPT_ZERO2_CUSTOMER_AUTHORISED_LIVE_SYNC/);
  assert.match(wrapper, /FULL, INCREMENTAL, REPROCESS, and automatic TEST sync/);
  assert.match(wrapper, /Production sync remains blocked/);
});

test('PowerShell smoke audit verification does not create a nested REST array', async () => {
  const source = await readFile(join(projectRoot, 'scripts', 'smoke_test.ps1'), 'utf8');
  assert.doesNotMatch(source, /\$auditEntries\s*=\s*@\(\s*Invoke-RestMethod/);
  assert.match(source, /\$auditEntries\s*=\s*Invoke-RestMethod/);
  assert.doesNotMatch(source, /Headers\[[^\]]+\]\s*-eq/);
  assert.match(source, /Test-HeaderContains/);
  assert.doesNotMatch(source, /foreach\s*\(\$value\s+in\s+@\(\$Response\.Headers/);
});

test('PowerShell smoke retains the complete Phase 3 saved-filter lifecycle', async () => {
  const source = await readFile(join(projectRoot, 'scripts', 'smoke_test.ps1'), 'utf8');
  assert.match(source, /\[1\/12\]/);
  assert.match(source, /\[12\/12\]/);
  assert.match(source, /configurations\/subject-dashboard\/filter-contract/);
  assert.match(source, /\/saved-filters"/);
  assert.match(source, /\/saved-filters\/sidebar\?profileKey=subject-dashboard/);
  assert.match(source, /\/query\/subjects"/);
  assert.match(source, /\/export\/subjects"/);
  assert.match(source, /\/rebase"/);
  assert.match(source, /expectedRevision=2/);
  assert.match(source, /Phase 3 Filter backend smoke test passed/);
});

test('Clinical One Docker fixture uses a registered mapping and the complete Phase 4 flow', async () => {
  const compose = await readFile(
    join(projectRoot, 'docker-compose.c1-e2e.yml'),
    'utf8',
  );
  const mappingVersions = [
    ...compose.matchAll(/C1_SYNC_MAPPING_VERSION:\s*([^\s]+)/g),
  ].map((match) => match[1]);
  assert.equal(mappingVersions.length, 2);
  assert.equal(mappingVersions[0], mappingVersions[1]);
  const mapping = JSON.parse(
    await readFile(
      join(
        projectRoot,
        'config',
        'clinical-one',
        `${mappingVersions[0]}.json`,
      ),
      'utf8',
    ),
  );
  assert.equal(mapping.mappingVersion, mappingVersions[0]);

  const e2e = await readFile(
    join(projectRoot, 'scripts', 'verify-clinical-one-e2e.mjs'),
    'utf8',
  );
  assert.match(e2e, /execution: 'FULL'/);
  assert.match(e2e, /sync\/clinical-one\/mappings/);
  assert.match(e2e, /runs\/\$\{firstRun\.id\}\/reprocess/);
  assert.match(e2e, /Full sync attempt history is missing/);
});

test('Phase 6 acceptance orchestrator retains every mandatory freeze gate', async () => {
  const source = await readFile(
    join(projectRoot, 'scripts', 'verify_backend_rc.ps1'),
    'utf8',
  );
  assert.match(source, /npm\.cmd run verify:all/);
  assert.match(source, /audit --omit=dev --audit-level=high/);
  assert.match(source, /audit --audit-level=high/);
  assert.match(source, /RunExtendedTests/);
  assert.match(source, /verify-backend-rc-runtime\.mjs/);
  assert.match(source, /verify_clinical_one_docker\.ps1/);
  assert.match(source, /npm\.cmd run rc:package/);
  assert.match(source, /backend 2\.8\.0-rc\.1 freeze and acceptance passed/);
  assert.doesNotMatch(source, /\[switch\]\$Skip\w+\s*=\s*\$true/);
});

test('Phase 6 CI runs the extended, role, performance, and Clinical One gates', async () => {
  const source = await readFile(
    join(projectRoot, '.github', 'workflows', 'ci.yml'),
    'utf8',
  );
  assert.match(source, /zero2_extended_test_pack\/run_isolated_tests\.ps1/);
  assert.match(source, /node scripts\/verify-backend-rc-runtime\.mjs/);
  assert.match(source, /verify_clinical_one_docker\.ps1/);
  assert.match(source, /timeout-minutes: 55/);
});

test('extended PowerShell tests pass platform-native paths to external Python', async () => {
  const runner = await readFile(
    join(projectRoot, 'zero2_extended_test_pack', 'run_extended_tests.ps1'),
    'utf8',
  );
  assert.match(
    runner,
    /\$RequirementsPath\s*=\s*Join-Path \$PSScriptRoot "requirements-test\.txt"/,
  );
  assert.match(runner, /\$TestsPath\s*=\s*Join-Path \$PSScriptRoot "tests"/);
  assert.match(runner, /pip install -r \$RequirementsPath/);
  assert.match(runner, /pytest \$TestsPath/);
  assert.match(runner, /AllowPersistentDatabase/);
  assert.match(runner, /ZERO2_ISOLATED_TEST_STACK/);
  assert.doesNotMatch(runner, /\$PSScriptRoot\\requirements-test\.txt/);
  assert.doesNotMatch(runner, /\$PSScriptRoot\\tests/);

  const orchestrator = await readFile(
    join(projectRoot, 'scripts', 'verify_docker_stack.ps1'),
    'utf8',
  );
  assert.match(
    orchestrator,
    /\$ExtendedTestScript\s*=\s*Join-Path \$ExtendedTestPackRoot "run_extended_tests\.ps1"/,
  );
  assert.doesNotMatch(
    orchestrator,
    /\$ProjectRoot\\zero2_extended_test_pack\\run_extended_tests\.ps1/,
  );

  const isolatedRunner = await readFile(
    join(projectRoot, 'zero2_extended_test_pack', 'run_isolated_tests.ps1'),
    'utf8',
  );
  assert.match(isolatedRunner, /COMPOSE_PROJECT_NAME/);
  assert.match(isolatedRunner, /ZERO2_ISOLATED_TEST_STACK\s*=\s*"1"/);
  assert.match(isolatedRunner, /docker compose -p \$ProjectName down/);
  assert.match(isolatedRunner, /--volumes/);
  assert.match(isolatedRunner, /Get-FreeTcpPort/);

  const pytestConfiguration = await readFile(
    join(projectRoot, 'zero2_extended_test_pack', 'pytest.ini'),
    'utf8',
  );
  const fixtures = await readFile(
    join(projectRoot, 'zero2_extended_test_pack', 'tests', 'conftest.py'),
    'utf8',
  );
  const reliability = await readFile(
    join(
      projectRoot,
      'zero2_extended_test_pack',
      'tests',
      'reliability',
      'test_concurrency_idempotency.py',
    ),
    'utf8',
  );
  assert.match(pytestConfiguration, /rate_limit_exhausting:/);
  assert.match(reliability, /@pytest\.mark\.rate_limit_exhausting/);
  assert.match(fixtures, /@pytest\.hookimpl\(trylast=True\)/);
  assert.match(fixtures, /items\[:\] = ordinary \+ rate_limit_exhausting/);
});

test('extended acceptance keeps retired subject write routes closed', async () => {
  const source = await readFile(
    join(
      projectRoot,
      'zero2_extended_test_pack',
      'tests',
      'api',
      'test_client_feedback_rules.py',
    ),
    'utf8',
  );
  assert.match(source, /field-overrides/);
  assert.match(source, /\/hidden/);
  assert.match(source, /status_code == 404/g);
  assert.match(source, /"overrideable"\] is False/);
  assert.doesNotMatch(source, /status_code in \(200, 201\)/);

  const dataQualitySource = await readFile(
    join(
      projectRoot,
      'zero2_extended_test_pack',
      'tests',
      'data',
      'test_data_quality.py',
    ),
    'utf8',
  );
  assert.doesNotMatch(dataQualitySource, /\/hidden/);
  assert.doesNotMatch(dataQualitySource, /isHidden/);
});

test('extended subject contracts isolate fixtures and scope paginated assertions', async () => {
  const fixtureSource = await readFile(
    join(projectRoot, 'zero2_extended_test_pack', 'tests', 'conftest.py'),
    'utf8',
  );
  assert.match(fixtureSource, /request\.node\.nodeid/);
  assert.match(fixtureSource, /hashlib\.sha256/);

  const contractSource = await readFile(
    join(
      projectRoot,
      'zero2_extended_test_pack',
      'tests',
      'api',
      'test_api_contract.py',
    ),
    'utf8',
  );
  const tableStart = contractSource.indexOf('def test_subject_table_contract');
  const filterStart = contractSource.indexOf('def test_subject_table_filters_and_sort_contract');
  const detailStart = contractSource.indexOf('def test_subject_detail_contract');
  assert.ok(tableStart >= 0 && filterStart > tableStart && detailStart > filterStart);
  const tableContract = contractSource.slice(tableStart, filterStart);
  const filterContract = contractSource.slice(filterStart, detailStart);
  assert.match(tableContract, /"search": imported_subject\["subjectNumber"\]/);
  assert.match(filterContract, /"search": imported_subject\["subjectNumber"\]/);
  assert.match(filterContract, /params=\{/);
  assert.doesNotMatch(filterContract, /page=1&pageSize=10/);
});

test('security baseline supports verified source archives without Git metadata', async () => {
  const source = await readFile(
    join(projectRoot, 'scripts', 'verify-security-baseline.mjs'),
    'utf8',
  );
  assert.match(source, /existsSync\(join\(PROJECT_ROOT, '\.git'\)\)/);
  assert.match(source, /return archiveSourceFiles\(\)/);
  assert.match(source, /ARCHIVE_IGNORED_DIRECTORIES/);
  assert.match(source, /real-data\|private-data\|sensitive-data/);
});

test('dependency policy pins every js-yaml line to a patched release', async () => {
  const packageDocument = JSON.parse(
    await readFile(join(projectRoot, 'package.json'), 'utf8'),
  );
  assert.equal(packageDocument.scripts.postinstall, 'prisma generate');
  assert.equal(packageDocument.scripts.preverify, 'npm run db:generate');
  assert.equal(packageDocument.dependencies['@nestjs/swagger'], '11.4.6');
  assert.deepEqual(packageDocument.overrides, {
    'js-yaml@>=3.0.0 <4.0.0': '3.15.1',
    'js-yaml@>=4.0.0 <5.0.0': '4.3.1',
    'js-yaml@>=5.0.0 <6.0.0': '5.2.2',
  });

  const lockDocument = JSON.parse(
    await readFile(join(projectRoot, 'package-lock.json'), 'utf8'),
  );
  assert.equal(
    lockDocument.packages['node_modules/@nestjs/swagger'].version,
    '11.4.6',
  );
  assert.equal(lockDocument.packages['node_modules/js-yaml'].version, '4.3.1');
  assert.equal(
    lockDocument.packages[
      'node_modules/@istanbuljs/load-nyc-config/node_modules/js-yaml'
    ].version,
    '3.15.1',
  );
  assert.equal(
    lockDocument.packages['node_modules/@nestjs/swagger/node_modules/js-yaml']
      .version,
    '5.2.2',
  );
});

test('web lockfile retains the cross-platform optional dependency graph required by Docker', async () => {
  const lockDocument = JSON.parse(
    await readFile(join(projectRoot, 'web', 'package-lock.json'), 'utf8'),
  );
  const packages = lockDocument.packages;

  assert.equal(packages['node_modules/@napi-rs/wasm-runtime'].version, '1.2.2');
  assert.equal(packages['node_modules/@napi-rs/wasm-runtime'].optional, true);
  assert.equal(packages['node_modules/@emnapi/core'].version, '1.11.1');
  assert.equal(packages['node_modules/@emnapi/runtime'].version, '1.11.1');
  assert.equal(packages['node_modules/@emnapi/wasi-threads'].version, '1.2.2');
  assert.equal(
    packages['node_modules/@emnapi/core'].dependencies['@emnapi/wasi-threads'],
    '1.2.2',
  );
  for (const dependency of [
    '@emnapi/core',
    '@emnapi/runtime',
    '@emnapi/wasi-threads',
  ]) {
    assert.equal(packages[`node_modules/${dependency}`].optional, true);
  }
});

test('backend Docker dependency stage provides the Prisma schema before npm postinstall', async () => {
  const [source, dockerIgnore] = await Promise.all([
    readFile(join(projectRoot, 'Dockerfile'), 'utf8'),
    readFile(join(projectRoot, '.dockerignore'), 'utf8'),
  ]);
  const packageCopy = source.indexOf(
    'COPY package.json package-lock.json .npmrc ./',
  );
  const schemaCopy = source.indexOf(
    'COPY prisma/schema.prisma ./prisma/schema.prisma',
  );
  const dependencyInstall = source.indexOf('npm ci --include=dev');
  const remainingSourceCopy = source.indexOf('COPY . .');

  assert.ok(packageCopy >= 0);
  assert.ok(schemaCopy > packageCopy);
  assert.ok(dependencyInstall > schemaCopy);
  assert.ok(remainingSourceCopy > dependencyInstall);
  assert.match(
    source,
    /COPY --chown=node:node --from=builder \/app\/scripts\/disable-clinical-one-sync\.mjs \.\/scripts\/disable-clinical-one-sync\.mjs/,
  );
  assert.ok(
    dockerIgnore
      .split(/\r?\n/)
      .includes('!scripts/disable-clinical-one-sync.mjs'),
    'The internal disable script must be present in the Docker build context',
  );
});

test('Docker build context excludes nested dependency and build-output directories', async () => {
  const source = await readFile(join(projectRoot, '.dockerignore'), 'utf8');
  assert.match(source, /^\*\*\/node_modules$/m);
  assert.match(source, /^\*\*\/dist$/m);
});

test('Release Candidate packaging is tied to frozen hashes and reviewed main', async () => {
  const source = await readFile(
    join(projectRoot, 'scripts', 'create-backend-rc.mjs'),
    'utf8',
  );
  assert.match(source, /fileSha256\(join\(CONTRACT_DIR, 'openapi\.v1\.json'\)\)/);
  assert.match(source, /fileSha256\(join\(CONTRACT_DIR, 'authorization\.v1\.json'\)\)/);
  assert.match(source, /clean working tree/);
  assert.match(source, /branch !== 'main'/);
  assert.match(source, /origin\/main/);
  assert.match(source, /git',\s*\['archive'/s);
});

test('extended and abuse checks use only the frozen Clinical One status route', async () => {
  const paths = [
    join(projectRoot, 'scripts', 'zero2_abuse_stress_test_v3.py'),
    join(
      projectRoot,
      'zero2_extended_test_pack',
      'tests',
      'performance',
      'k6_zero2_api_load.js',
    ),
    join(
      projectRoot,
      'zero2_extended_test_pack',
      'tests',
      'reliability',
      'test_concurrency_idempotency.py',
    ),
    join(
      projectRoot,
      'zero2_extended_test_pack',
      'tests',
      'security',
      'test_authz_and_invalid_inputs.py',
    ),
  ];
  for (const path of paths) {
    const source = await readFile(path, 'utf8');
    assert.match(source, /\/api\/v1\/sync\/clinical-one\/status/);
    assert.doesNotMatch(source, /\/api\/(?:v1\/)?sync\/(?:jobs|status|refresh)/);
  }
});
