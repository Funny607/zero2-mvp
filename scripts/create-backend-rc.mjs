import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = join(SCRIPT_DIR, '..');
const CONTRACT_DIR = join(PROJECT_ROOT, 'contracts');
const RELEASE_DIR = join(PROJECT_ROOT, 'release');

function git(...args) {
  return execFileSync('git', args, {
    cwd: PROJECT_ROOT,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

async function fileSha256(path) {
  const value = await readFile(path);
  return createHash('sha256').update(value).digest('hex');
}

async function main() {
  const packageJson = JSON.parse(
    await readFile(join(PROJECT_ROOT, 'package.json'), 'utf8'),
  );
  const contractManifest = JSON.parse(
    await readFile(join(PROJECT_ROOT, 'contracts/contract-manifest.json'), 'utf8'),
  );
  if (!/-rc\.\d+$/.test(packageJson.version)) {
    throw new Error(`Package version ${packageJson.version} is not a Release Candidate version`);
  }
  if (contractManifest.applicationVersion !== packageJson.version) {
    throw new Error('Frozen contract version does not match package.json');
  }
  const [openApiSha256, authorizationSha256] = await Promise.all([
    fileSha256(join(CONTRACT_DIR, 'openapi.v1.json')),
    fileSha256(join(CONTRACT_DIR, 'authorization.v1.json')),
  ]);
  if (openApiSha256 !== contractManifest.openApi.sha256) {
    throw new Error(
      'Frozen OpenAPI hash does not match its manifest. Run the contract gate and review the drift.',
    );
  }
  if (authorizationSha256 !== contractManifest.authorization.sha256) {
    throw new Error(
      'Frozen authorization hash does not match its manifest. Run the contract gate and review the drift.',
    );
  }

  const dirty = git('status', '--porcelain=v1', '--untracked-files=all');
  if (dirty) {
    throw new Error(
      'Release Candidate packaging requires a clean working tree. Commit the reviewed Phase 6 changes first.',
    );
  }
  const branch = git('branch', '--show-current');
  if (branch !== 'main') {
    throw new Error(
      `Release Candidate packaging must run from merged main; current branch is ${branch || '(detached)'}`,
    );
  }
  const commit = git('rev-parse', 'HEAD');
  let originMain = '';
  try {
    originMain = git('rev-parse', 'origin/main');
  } catch {
    // A source archive can still be generated in a repository without a remote.
  }
  if (originMain && originMain !== commit) {
    throw new Error(
      'Local main does not match origin/main. Pull or push the reviewed merge before creating the RC.',
    );
  }

  const shortCommit = commit.slice(0, 12);
  const archiveName = `zero2-backend-${packageJson.version}-${shortCommit}.zip`;
  const archivePath = join(RELEASE_DIR, archiveName);
  const manifestPath = join(
    RELEASE_DIR,
    `zero2-backend-${packageJson.version}-${shortCommit}.manifest.json`,
  );
  const checksumPath = `${archivePath}.sha256`;
  await mkdir(RELEASE_DIR, { recursive: true });
  await Promise.all([
    rm(archivePath, { force: true }),
    rm(manifestPath, { force: true }),
    rm(checksumPath, { force: true }),
  ]);

  execFileSync(
    'git',
    ['archive', '--format=zip', `--output=${archivePath}`, 'HEAD'],
    { cwd: PROJECT_ROOT, stdio: 'inherit' },
  );
  const archiveSha256 = await fileSha256(archivePath);
  const manifest = {
    schemaVersion: 1,
    product: 'ZERO2 Monitoring Backend',
    version: packageJson.version,
    git: {
      branch,
      commit,
      commitDate: git('show', '-s', '--format=%cI', 'HEAD'),
    },
    archive: {
      file: archiveName,
      sha256: archiveSha256,
    },
    contracts: contractManifest,
    qualification: {
      sourceGate: 'npm run verify',
      dockerGate: 'scripts/verify_backend_rc.ps1',
      realClinicalOneSandbox: 'PENDING_CREDENTIALS_AND_CUSTOMER_APPROVAL',
      stage5ProductionSecurity: 'OUT_OF_SCOPE_EXTERNAL_OWNER',
      formalUi: 'OUT_OF_SCOPE_UNTIL_FINAL_UI_PHASE',
    },
    generatedAt: new Date().toISOString(),
  };
  await Promise.all([
    writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`),
    writeFile(checksumPath, `${archiveSha256}  ${archiveName}\n`),
  ]);
  console.log(`Backend Release Candidate created: ${archivePath}`);
  console.log(`SHA256: ${archiveSha256}`);
  console.log(`Manifest: ${manifestPath}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
