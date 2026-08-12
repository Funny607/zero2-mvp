#!/usr/bin/env node

import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { chmod, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import {
  databaseCredentialMismatchMessage,
  isDatabaseCredentialMismatch,
} from './dev-stack-diagnostics.mjs';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const defaultEnvPath = resolve(projectRoot, '.env');
const exampleEnvPath = resolve(projectRoot, '.env.example');
const args = process.argv.slice(2);
const command = args.find((argument) => !argument.startsWith('--')) ?? 'help';

function optionValue(name, fallback) {
  const exactIndex = args.indexOf(name);
  if (exactIndex >= 0) {
    const value = args[exactIndex + 1];
    if (!value || value.startsWith('--')) {
      throw new Error(`${name} requires a value`);
    }
    return value;
  }
  const prefix = `${name}=`;
  const inline = args.find((argument) => argument.startsWith(prefix));
  return inline ? inline.slice(prefix.length) : fallback;
}

// `--env-file` is reserved by recent Node.js releases, so this script uses a
// distinct option name that is passed through reliably by every supported Node.
const envPath = resolve(projectRoot, optionValue('--stack-env-file', '.env'));
const customerProfilePath = resolve(
  projectRoot,
  optionValue('--customer-profile-file', 'CUSTOMER_PROFILE.env'),
);
const timeoutSeconds = Number(optionValue('--timeout-seconds', '300'));
const skipBuild = args.includes('--skip-build');

if (!Number.isInteger(timeoutSeconds) || timeoutSeconds < 30 || timeoutSeconds > 1800) {
  throw new Error('--timeout-seconds must be an integer between 30 and 1800');
}

function setEnvValue(source, key, value) {
  const line = `${key}=${value}`;
  const expression = new RegExp(`^${key}=.*$`, 'm');
  if (expression.test(source)) return source.replace(expression, line);
  return `${source.trimEnd()}\n${line}\n`;
}

function parseEnv(source) {
  const parsed = {};
  for (const rawLine of source.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const separator = line.indexOf('=');
    if (separator < 1) continue;
    const key = line.slice(0, separator).trim();
    let value = line.slice(separator + 1).trim();
    if (
      value.length >= 2 &&
      ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'")))
    ) {
      value = value.slice(1, -1);
    }
    parsed[key] = value;
  }
  return parsed;
}

const dockerRuntimeOverrideKeys = Object.freeze([
  'API_PORT',
  'WEB_PORT',
  'BIND_ADDRESS',
]);

function applyDockerRuntimeOverrides(environment) {
  const resolved = { ...environment };
  for (const key of dockerRuntimeOverrideKeys) {
    const value = process.env[key]?.trim();
    if (value) resolved[key] = value;
  }
  return resolved;
}

function requireValue(environment, key) {
  const value = environment[key]?.trim();
  if (!value) throw new Error(`${key} must be set in ${envPath}`);
  return value;
}

function decoded(value, label) {
  try {
    return decodeURIComponent(value);
  } catch {
    throw new Error(`${label} contains invalid URL encoding`);
  }
}

async function validateEnvironment(targetPath = envPath) {
  if (!existsSync(targetPath)) {
    throw new Error(`Missing ${targetPath}. Run: npm run dev:setup`);
  }
  const environment = applyDockerRuntimeOverrides(
    parseEnv(await readFile(targetPath, 'utf8')),
  );
  const jwtSecret = requireValue(environment, 'JWT_SECRET');
  if (jwtSecret.length < 32 || /replace-this|placeholder/i.test(jwtSecret)) {
    throw new Error('JWT_SECRET must be a non-placeholder value of at least 32 characters');
  }

  const databasePassword = requireValue(environment, 'POSTGRES_PASSWORD');
  if (/replace-with|placeholder/i.test(databasePassword)) {
    throw new Error('POSTGRES_PASSWORD still contains an example placeholder');
  }
  if (databasePassword.length < 16) {
    throw new Error('POSTGRES_PASSWORD must contain at least 16 characters');
  }
  const databaseUser = requireValue(environment, 'POSTGRES_USER');
  const databaseName = requireValue(environment, 'POSTGRES_DB');
  const databaseUrlValue = requireValue(environment, 'DATABASE_URL');
  let databaseUrl;
  try {
    databaseUrl = new URL(databaseUrlValue);
  } catch {
    throw new Error('DATABASE_URL is not a valid URL');
  }
  if (!['postgres:', 'postgresql:'].includes(databaseUrl.protocol)) {
    throw new Error('DATABASE_URL must use the postgresql protocol');
  }
  if (decoded(databaseUrl.username, 'DATABASE_URL username') !== databaseUser) {
    throw new Error('DATABASE_URL username does not match POSTGRES_USER');
  }
  if (decoded(databaseUrl.password, 'DATABASE_URL password') !== databasePassword) {
    throw new Error('DATABASE_URL password does not match POSTGRES_PASSWORD');
  }
  if (decoded(databaseUrl.pathname.slice(1), 'DATABASE_URL database') !== databaseName) {
    throw new Error('DATABASE_URL database does not match POSTGRES_DB');
  }
  if (databaseUrl.hostname !== 'db') {
    throw new Error('The Docker development stack requires DATABASE_URL host "db"');
  }
  if (databaseUrl.port && databaseUrl.port !== '5432') {
    throw new Error('The Docker development stack requires DATABASE_URL port 5432');
  }

  const corsOrigin = requireValue(environment, 'CORS_ORIGIN');
  if (corsOrigin.split(',').some((origin) => origin.trim() === '*')) {
    throw new Error('CORS_ORIGIN cannot contain a wildcard');
  }
  const bindAddress = environment.BIND_ADDRESS?.trim() || '127.0.0.1';
  const localAddresses = new Set(['127.0.0.1', 'localhost', '::1']);
  const demoPassword = environment.DEMO_USER_PASSWORD?.trim();
  if (demoPassword === 'Password123!' && !localAddresses.has(bindAddress)) {
    throw new Error('The documented demo password can only be used with a loopback BIND_ADDRESS');
  }
  if (demoPassword === 'Password123!' && environment.NODE_ENV === 'production') {
    throw new Error('The documented demo password cannot be used with NODE_ENV=production');
  }
  for (const key of ['API_PORT', 'WEB_PORT']) {
    const value = Number(environment[key]);
    if (!Number.isInteger(value) || value < 1 || value > 65535) {
      throw new Error(`${key} must be an integer between 1 and 65535`);
    }
  }
  if (environment.ZERO2_DEPLOYMENT_PROFILE?.trim().toUpperCase() === 'CUSTOMER') {
    validateCustomerRuntimeEnvironment(environment);
  }
  return environment;
}

function validateHttps(value, name, allowPath) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${name} must be a valid HTTPS URL`);
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
    throw new Error(`${name} must be a credential-free HTTPS URL`);
  }
  if (!allowPath && url.pathname !== '/') {
    throw new Error(`${name} must be an HTTPS origin without a path`);
  }
  return url;
}

function validateCustomerRuntimeEnvironment(environment) {
  const expected = new Map([
    ['COMPOSE_PROJECT_NAME', 'zero2-mvp-customer'],
    ['NODE_ENV', 'production'],
    ['ENABLE_API_DOCS', 'false'],
    ['C1_ADMIN_CREDENTIALS_ENABLED', 'true'],
    ['C1_API_SYNC_ENABLED', 'true'],
    ['C1_SYNC_SOURCE', 'API'],
    ['C1_SYNC_MAPPING_VERSION', 'zero2-test-stage1-1.0.0.37-v6'],
    ['C1_SYNC_SCHEDULE_ENABLED', 'false'],
    ['C1_UAT_ACTIVE', 'false'],
    ['C1_APPROVED_SUBJECT_UAT_ACTIVE', 'false'],
    ['C1_LIVE_DEMO_SUBJECT_SCOPE_ACTIVE', 'false'],
  ]);
  for (const [name, wanted] of expected) {
    if ((environment[name]?.trim() ?? '').toLowerCase() !== wanted.toLowerCase()) {
      throw new Error(`Customer deployment requires ${name}=${wanted}`);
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
    if (environment[name]?.trim()) {
      throw new Error(`Customer deployment requires ${name} to be empty`);
    }
  }
  const apiUrl = validateHttps(
    requireValue(environment, 'CLINICAL_ONE_DOMAIN'),
    'CLINICAL_ONE_DOMAIN',
    false,
  );
  const tokenUrl = validateHttps(
    requireValue(environment, 'CLINICAL_ONE_TOKEN_URL'),
    'CLINICAL_ONE_TOKEN_URL',
    true,
  );
  const studyId = requireValue(environment, 'CLINICAL_ONE_STUDY_ID');
  if (!/^[A-F0-9]{32}$/.test(studyId) || /^A{32}$/.test(studyId)) {
    throw new Error('Customer Clinical One study ID is invalid or still a placeholder');
  }
  if (environment.C1_SYNC_STUDY_ID !== studyId) {
    throw new Error('C1_SYNC_STUDY_ID must match CLINICAL_ONE_STUDY_ID');
  }
  if (environment.C1_SYNC_MODE !== environment.CLINICAL_ONE_MODE) {
    throw new Error('C1_SYNC_MODE must match CLINICAL_ONE_MODE');
  }
  if (!['active', 'test', 'training'].includes(environment.CLINICAL_ONE_MODE)) {
    throw new Error('CLINICAL_ONE_MODE must be active, test, or training');
  }
  requireValue(environment, 'CLINICAL_ONE_SCOPE');
  const apiHosts = requireValue(environment, 'CLINICAL_ONE_ALLOWED_API_HOSTS')
    .split(',').map((value) => value.trim().toLowerCase());
  const tokenHosts = requireValue(environment, 'CLINICAL_ONE_ALLOWED_TOKEN_HOSTS')
    .split(',').map((value) => value.trim().toLowerCase());
  if (!apiHosts.includes(apiUrl.hostname.toLowerCase())) {
    throw new Error('Customer Clinical One API host is not allow-listed');
  }
  if (!tokenHosts.includes(tokenUrl.hostname.toLowerCase())) {
    throw new Error('Customer Clinical One token host is not allow-listed');
  }
}

async function createDevelopmentEnvironment(targetPath = envPath) {
  if (existsSync(targetPath)) {
    await validateEnvironment(targetPath);
    console.log(`Existing ${targetPath} is valid; it was not overwritten.`);
    return;
  }
  let source = await readFile(exampleEnvPath, 'utf8');
  const jwtSecret = randomBytes(48).toString('base64url');
  const databasePassword = randomBytes(24).toString('hex');
  source = setEnvValue(source, 'NODE_ENV', 'development');
  source = setEnvValue(source, 'BIND_ADDRESS', '127.0.0.1');
  source = setEnvValue(source, 'JWT_SECRET', jwtSecret);
  source = setEnvValue(source, 'ENABLE_API_DOCS', 'true');
  source = setEnvValue(source, 'DEMO_USER_PASSWORD', 'Password123!');
  source = setEnvValue(source, 'POSTGRES_PASSWORD', databasePassword);
  source = setEnvValue(
    source,
    'DATABASE_URL',
    `postgresql://zero2:${databasePassword}@db:5432/zero2_dashboard?schema=public`,
  );
  await writeFile(targetPath, source.endsWith('\n') ? source : `${source}\n`, {
    encoding: 'utf8',
    mode: 0o600,
    flag: 'wx',
  });
  try {
    await chmod(targetPath, 0o600);
  } catch {
    // Windows does not apply POSIX modes; the file remains git-ignored.
  }
  await validateEnvironment(targetPath);
  console.log(`Created ${targetPath} with generated local-only secrets.`);
  console.log('The development demo password is Password123!; do not use it in a shared environment.');
}

async function createCustomerEnvironment(targetPath = envPath) {
  if (existsSync(targetPath)) {
    const existing = await validateEnvironment(targetPath);
    if (existing.ZERO2_DEPLOYMENT_PROFILE?.trim().toUpperCase() !== 'CUSTOMER') {
      throw new Error(`Existing ${targetPath} is not a CUSTOMER deployment profile`);
    }
    console.log(`Existing ${targetPath} is a valid customer profile; it was not overwritten.`);
    return;
  }
  if (!existsSync(customerProfilePath)) {
    throw new Error(`Missing customer metadata profile: ${customerProfilePath}`);
  }
  const customerMetadata = parseEnv(await readFile(customerProfilePath, 'utf8'));
  for (const name of [
    'CLINICAL_ONE_CLIENT_ID',
    'CLINICAL_ONE_CLIENT_SECRET',
    'C1_CREDENTIAL_FILE',
    'ZERO2_BOOTSTRAP_ADMIN_PASSWORD',
  ]) {
    if (customerMetadata[name]?.trim()) {
      throw new Error(`${name} must never be stored in the customer metadata profile`);
    }
  }

  let source = await readFile(exampleEnvPath, 'utf8');
  const jwtSecret = randomBytes(48).toString('base64url');
  const databasePassword = randomBytes(24).toString('hex');
  const metadataKeys = [
    'CLINICAL_ONE_DOMAIN',
    'CLINICAL_ONE_STUDY_ID',
    'CLINICAL_ONE_MODE',
    'CLINICAL_ONE_TOKEN_URL',
    'CLINICAL_ONE_SCOPE',
    'CLINICAL_ONE_ALLOWED_API_HOSTS',
    'CLINICAL_ONE_ALLOWED_TOKEN_HOSTS',
  ];
  for (const key of metadataKeys) {
    source = setEnvValue(source, key, requireValue(customerMetadata, key));
  }
  const fixedValues = {
    COMPOSE_PROJECT_NAME: 'zero2-mvp-customer',
    ZERO2_DEPLOYMENT_PROFILE: 'CUSTOMER',
    NODE_ENV: 'production',
    BIND_ADDRESS: '127.0.0.1',
    JWT_SECRET: jwtSecret,
    ENABLE_API_DOCS: 'false',
    DEMO_USER_PASSWORD: '',
    POSTGRES_PASSWORD: databasePassword,
    DATABASE_URL: `postgresql://zero2:${databasePassword}@db:5432/zero2_dashboard?schema=public`,
    CLINICAL_ONE_CLIENT_ID: '',
    CLINICAL_ONE_CLIENT_SECRET: '',
    C1_CREDENTIAL_FILE: '',
    C1_ADMIN_CREDENTIALS_ENABLED: 'true',
    C1_API_SYNC_ENABLED: 'true',
    C1_UAT_ACTIVE: 'false',
    C1_APPROVED_SUBJECT_UAT_ACTIVE: 'false',
    C1_UAT_APPROVED_SUBJECT_NUMBER: '',
    C1_LIVE_DEMO_SUBJECT_SCOPE_ACTIVE: 'false',
    C1_LIVE_DEMO_SUBJECT_NUMBER: '',
    C1_LIVE_DEMO_SUBJECT_SCOPE_ACKNOWLEDGE: '',
    C1_SYNC_SOURCE: 'API',
    C1_SYNC_STUDY_ID: customerMetadata.CLINICAL_ONE_STUDY_ID,
    C1_SYNC_MODE: customerMetadata.CLINICAL_ONE_MODE,
    C1_SYNC_MAPPING_VERSION: 'zero2-test-stage1-1.0.0.37-v6',
    C1_SYNC_SCHEDULE_ENABLED: 'false',
    C1_SYNC_UAT_ACCEPTANCE_ID: '',
    C1_SYNC_UAT_ACCEPTANCE_FINGERPRINT: '',
  };
  for (const [key, value] of Object.entries(fixedValues)) {
    source = setEnvValue(source, key, value);
  }
  await writeFile(targetPath, source.endsWith('\n') ? source : `${source}\n`, {
    encoding: 'utf8',
    mode: 0o600,
    flag: 'wx',
  });
  try {
    await chmod(targetPath, 0o600);
  } catch {
    // Windows does not apply POSIX modes; the file remains git-ignored.
  }
  await validateEnvironment(targetPath);
  console.log(`Created ${targetPath} with the secret-free customer runtime profile.`);
  console.log('Clinical One is awaiting administrator-managed credentials; the schedule is stopped.');
}

function run(executable, commandArgs, { capture = false, allowFailure = false } = {}) {
  const result = spawnSync(executable, commandArgs, {
    cwd: projectRoot,
    encoding: 'utf8',
    env: process.env,
    stdio: capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
  });
  if (result.error) throw result.error;
  if (result.status !== 0 && !allowFailure) {
    const detail = capture ? (result.stderr || result.stdout || '').trim() : '';
    throw new Error(
      `${executable} ${commandArgs.join(' ')} failed with exit code ${result.status}` +
        (detail ? `: ${detail}` : ''),
    );
  }
  return {
    status: result.status ?? 1,
    stdout: (result.stdout ?? '').trim(),
    stderr: (result.stderr ?? '').trim(),
  };
}

function dockerCompose(composeArgs, options) {
  return run('docker', ['compose', ...composeArgs], options);
}

function ensureDefaultDockerEnvironment() {
  if (envPath !== defaultEnvPath) {
    throw new Error('Docker stack commands require the project-root .env file');
  }
}

function ensureDocker() {
  run('docker', ['--version'], { capture: true });
  run('docker', ['compose', 'version'], { capture: true });
}

function containerId(service) {
  return dockerCompose(['ps', '--all', '--quiet', service], { capture: true }).stdout;
}

function databaseVolumeName() {
  try {
    const id = containerId('db');
    if (!id) return '';
    return run(
      'docker',
      [
        'inspect',
        '--format',
        '{{range .Mounts}}{{if eq .Destination "/var/lib/postgresql/data"}}{{.Name}}{{end}}{{end}}',
        id,
      ],
      { capture: true, allowFailure: true },
    ).stdout;
  } catch {
    return '';
  }
}

function containerState(service) {
  const id = containerId(service);
  if (!id) return { service, status: 'missing', health: 'missing', exitCode: null };
  const raw = run('docker', ['inspect', '--format', '{{json .State}}', id], {
    capture: true,
  }).stdout;
  const state = JSON.parse(raw);
  return {
    service,
    status: state.Status,
    health: state.Health?.Status ?? 'none',
    exitCode: state.ExitCode,
  };
}

function sleep(milliseconds) {
  return new Promise((resolvePromise) => setTimeout(resolvePromise, milliseconds));
}

async function waitForHealthyStack() {
  const deadline = Date.now() + timeoutSeconds * 1000;
  const oneShotServices = ['storage-init', 'migrate'];
  const longRunningServices = ['db', 'api', 'worker', 'web'];
  let lastStates = [];
  while (Date.now() < deadline) {
    lastStates = [...oneShotServices, ...longRunningServices].map(containerState);
    for (const state of lastStates) {
      if (oneShotServices.includes(state.service) && state.status === 'exited' && state.exitCode !== 0) {
        throw new Error(`${state.service} exited with code ${state.exitCode}`);
      }
      if (longRunningServices.includes(state.service) && state.health === 'unhealthy') {
        throw new Error(`${state.service} became unhealthy`);
      }
    }
    const initializersReady = lastStates
      .filter((state) => oneShotServices.includes(state.service))
      .every((state) =>
        state.status === 'missing' ||
        (state.status === 'exited' && state.exitCode === 0));
    const servicesReady = lastStates
      .filter((state) => longRunningServices.includes(state.service))
      .every((state) => state.status === 'running' && state.health === 'healthy');
    if (initializersReady && servicesReady) return;
    await sleep(2000);
  }
  throw new Error(`Stack did not become healthy: ${JSON.stringify(lastStates)}`);
}

async function verifyHttp(environment) {
  const apiPort = environment.API_PORT || '3000';
  const webPort = environment.WEB_PORT || '8080';
  const systemResponse = await fetch(
    `http://127.0.0.1:${apiPort}/api/v1/health/system`,
    { signal: AbortSignal.timeout(10_000) },
  );
  if (!systemResponse.ok) throw new Error(`System health returned HTTP ${systemResponse.status}`);
  const system = await systemResponse.json();
  if (system.status !== 'operational') {
    throw new Error(`System health is ${system.status ?? 'unknown'}`);
  }
  const webResponse = await fetch(`http://127.0.0.1:${webPort}/web-health`, {
    signal: AbortSignal.timeout(10_000),
  });
  if (!webResponse.ok) throw new Error(`Web health returned HTTP ${webResponse.status}`);
}

async function verifyStack(environment) {
  dockerCompose(['config', '--quiet']);
  await waitForHealthyStack();
  dockerCompose(['exec', '-T', 'api', 'npm', 'run', 'db:verify']);
  await verifyHttp(environment);
  dockerCompose(['ps', '--all']);
  console.log('ZERO2 Docker/PostgreSQL development stack verification passed.');
}

function printLogs() {
  const result = dockerCompose(
    ['logs', '--tail', '200', 'db', 'storage-init', 'migrate', 'api', 'worker', 'web'],
    { capture: true, allowFailure: true },
  );
  const output = [result.stdout, result.stderr].filter(Boolean).join('\n');
  if (output) console.error(output);
  return output;
}

function printStartupFailureDiagnosis(logs) {
  if (isDatabaseCredentialMismatch(logs)) {
    console.error(`\n${databaseCredentialMismatchMessage(databaseVolumeName())}`);
  }
}

function printHelp() {
  console.log(`ZERO2 development stack

Usage:
  npm run dev:setup                 Create and validate a local .env
  npm run customer:setup            Create the production customer .env
  npm run dev:up                    Build, start, wait, and verify the stack
  npm run dev:verify                Re-verify the running stack
  npm run dev:status                Show all service states
  npm run dev:logs                  Show recent service logs
  npm run dev:down                  Stop containers; preserve database/uploads

Options:
  --skip-build                      Reuse existing images with dev:up
  --timeout-seconds 300             Health wait timeout (30..1800)
  --stack-env-file path             Alternate file for setup/validate only
  --customer-profile-file path      Secret-free Clinical One metadata profile

This tool never deletes Docker volumes.`);
}

async function main() {
  if (command === 'help' || command === '--help' || command === '-h') {
    printHelp();
    return;
  }
  if (command === 'setup') {
    await createDevelopmentEnvironment();
    return;
  }
  if (command === 'customer-setup') {
    await createCustomerEnvironment();
    return;
  }
  if (command === 'validate') {
    await validateEnvironment();
    console.log(`${envPath} is valid for the Docker development stack.`);
    return;
  }

  ensureDefaultDockerEnvironment();
  if (command === 'up' && !existsSync(envPath)) {
    await createDevelopmentEnvironment();
  }
  const environment = await validateEnvironment();
  ensureDocker();
  if (command === 'up') {
    try {
      dockerCompose(['config', '--quiet']);
      const upArgs = ['up', '--detach'];
      if (!skipBuild) upArgs.push('--build');
      dockerCompose(upArgs);
      await verifyStack(environment);
      console.log(`Web: http://127.0.0.1:${environment.WEB_PORT || '8080'}`);
      console.log(`API: http://127.0.0.1:${environment.API_PORT || '3000'}/api/v1`);
    } catch (error) {
      const logs = printLogs();
      printStartupFailureDiagnosis(logs);
      throw error;
    }
    return;
  }
  if (command === 'verify') {
    try {
      await verifyStack(environment);
    } catch (error) {
      const logs = printLogs();
      printStartupFailureDiagnosis(logs);
      throw error;
    }
    return;
  }
  if (command === 'status') {
    dockerCompose(['ps', '--all']);
    return;
  }
  if (command === 'logs') {
    printLogs();
    return;
  }
  if (command === 'down') {
    dockerCompose(['down', '--remove-orphans']);
    console.log('Containers stopped; named database and upload volumes were preserved.');
    return;
  }
  throw new Error(`Unknown command: ${command}`);
}

main().catch((error) => {
  console.error(`Development stack command failed: ${error instanceof Error ? error.message : error}`);
  process.exitCode = 1;
});
