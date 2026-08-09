import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  latestStage1UatReport,
  releasePathIsForbidden,
  sha256File,
  validateProductRelease,
  validateStage1BusinessUatEvidence,
} from './verify-product-release.mjs';
import {
  latestBrowserAcceptanceReport,
  validateBrowserAcceptanceReport,
} from './verify-browser-acceptance-report.mjs';
import { validateBrowserAcceptance } from './verify-browser-acceptance.mjs';
import { validateLocalOperations } from './verify-local-operations.mjs';
import { validateUserAdministration } from './verify-user-administration.mjs';
import { validateApplicationOperations } from './verify-application-operations.mjs';
import {
  latestApplicationOperationsReport,
  validateApplicationOperationsReport,
} from './verify-application-operations-report.mjs';

const SCRIPT_DIRECTORY = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(SCRIPT_DIRECTORY, '..');
const RELEASE_DIRECTORY = path.join(PROJECT_ROOT, 'release');

function git(...argumentsValue) {
  return execFileSync('git', argumentsValue, {
    cwd: PROJECT_ROOT,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

function gitLines(...argumentsValue) {
  const value = git(...argumentsValue);
  return value ? value.split(/\r?\n/).filter(Boolean) : [];
}

function parseArguments(argv) {
  const result = {
    reportPath: process.env.ZERO2_STAGE1_UAT_REPORT?.trim() || null,
    browserReportPath: process.env.ZERO2_BROWSER_ACCEPTANCE_REPORT?.trim() || null,
    operationsReportPath: process.env.ZERO2_APPLICATION_OPERATIONS_REPORT?.trim() || null,
  };
  for (let index = 0; index < argv.length; index += 1) {
    if (!['--report', '--browser-report', '--operations-report'].includes(argv[index]) || !argv[index + 1]) {
      throw new Error(`Unknown or incomplete argument: ${argv[index]}`);
    }
    if (argv[index] === '--report') result.reportPath = argv[index + 1];
    else if (argv[index] === '--browser-report') result.browserReportPath = argv[index + 1];
    else result.operationsReportPath = argv[index + 1];
    index += 1;
  }
  return {
    reportPath: result.reportPath ? path.resolve(process.cwd(), result.reportPath) : null,
    browserReportPath: result.browserReportPath ? path.resolve(process.cwd(), result.browserReportPath) : null,
    operationsReportPath: result.operationsReportPath ? path.resolve(process.cwd(), result.operationsReportPath) : null,
  };
}

async function digestFiles(relativePaths) {
  const entries = [];
  for (const relativePath of [...relativePaths].sort()) {
    entries.push({
      path: relativePath,
      sha256: await sha256File(path.join(PROJECT_ROOT, relativePath)),
    });
  }
  const digest = createHash('sha256');
  for (const entry of entries) digest.update(`${entry.path}\0${entry.sha256}\n`);
  return { count: entries.length, sha256: digest.digest('hex'), files: entries };
}

async function main() {
  const staticGate = await validateProductRelease();
  if (!staticGate.ok) throw new Error(staticGate.errors.join('\n'));
  const operationsGate = await validateLocalOperations();
  if (!operationsGate.ok) throw new Error(operationsGate.errors.join('\n'));
  const accountGate = await validateUserAdministration();
  if (!accountGate.ok) throw new Error(accountGate.errors.join('\n'));
  const browserGate = await validateBrowserAcceptance();
  if (!browserGate.ok) throw new Error(browserGate.errors.join('\n'));
  const applicationOperationsGate = await validateApplicationOperations();
  if (!applicationOperationsGate.ok) throw new Error(applicationOperationsGate.errors.join('\n'));
  const releaseContract = staticGate.documents.release;
  const requestedReports = parseArguments(process.argv.slice(2));
  const reportPath = requestedReports.reportPath ?? await latestStage1UatReport(PROJECT_ROOT);
  const browserReportPath = requestedReports.browserReportPath ?? await latestBrowserAcceptanceReport(PROJECT_ROOT);
  const operationsReportPath = requestedReports.operationsReportPath ?? await latestApplicationOperationsReport(PROJECT_ROOT);
  const reportBytes = await readFile(reportPath);
  const browserReportBytes = await readFile(browserReportPath);
  const operationsReportBytes = await readFile(operationsReportPath);
  const report = JSON.parse(reportBytes.toString('utf8').replace(/^\uFEFF/, ''));
  const browserReport = JSON.parse(browserReportBytes.toString('utf8').replace(/^\uFEFF/, ''));
  const operationsReport = JSON.parse(operationsReportBytes.toString('utf8').replace(/^\uFEFF/, ''));
  const evidence = validateStage1BusinessUatEvidence(report, releaseContract);
  if (!evidence.ok) {
    throw new Error(`Stage 1 business UAT evidence is not releasable:\n${evidence.errors.join('\n')}`);
  }
  const browserEvidence = validateBrowserAcceptanceReport(browserReport, browserGate.documents.contract);
  if (!browserEvidence.ok) {
    throw new Error(`Real-browser acceptance evidence is not releasable:\n${browserEvidence.errors.join('\n')}`);
  }
  const operationsEvidence = validateApplicationOperationsReport(operationsReport);
  if (!operationsEvidence.ok) {
    throw new Error(`Application operations evidence is not releasable:\n${operationsEvidence.errors.join('\n')}`);
  }

  const dirty = git('status', '--porcelain=v1', '--untracked-files=all');
  if (dirty) {
    throw new Error('Product Release Candidate packaging requires a clean working tree.');
  }
  const branch = git('branch', '--show-current');
  if (branch !== 'main') {
    throw new Error(`Product packaging requires merged main; branch !== 'main' (${branch || 'detached'}).`);
  }
  const commit = git('rev-parse', 'HEAD');
  let originMain = '';
  try {
    originMain = git('rev-parse', '--verify', 'origin/main');
  } catch {
    // A repository without a remote can still retain local provenance.
  }
  if (originMain && originMain !== commit) {
    throw new Error('Local main must exactly match origin/main before product packaging.');
  }

  const trackedPaths = gitLines('ls-files');
  const forbidden = trackedPaths.filter((relativePath) => (
    releasePathIsForbidden(relativePath, releaseContract)
  ));
  if (forbidden.length) {
    throw new Error(`Forbidden tracked release paths:\n${forbidden.join('\n')}`);
  }

  const shortCommit = commit.slice(0, 12);
  const baseName = `zero2-mvp-${releaseContract.applicationVersion}-${shortCommit}`;
  const archiveName = `${baseName}.zip`;
  const manifestName = `${baseName}.manifest.json`;
  const archivePath = path.join(RELEASE_DIRECTORY, archiveName);
  const manifestPath = path.join(RELEASE_DIRECTORY, manifestName);
  const checksumPath = `${archivePath}.sha256`;
  await mkdir(RELEASE_DIRECTORY, { recursive: true });
  await Promise.all([
    rm(archivePath, { force: true }),
    rm(manifestPath, { force: true }),
    rm(checksumPath, { force: true }),
  ]);

  execFileSync(
    'git',
    ['archive', '--format=zip', '--prefix=zero2-mvp/', `--output=${archivePath}`, 'HEAD'],
    { cwd: PROJECT_ROOT, stdio: 'inherit' },
  );

  const contractPaths = [
    'contracts/authorization.v1.json',
    'contracts/application-operations.v1.json',
    'contracts/browser-acceptance.v1.json',
    'contracts/contract-manifest.json',
    'contracts/local-operations.v1.json',
    'contracts/openapi.v1.json',
    'contracts/product-release.v1.json',
    'contracts/product-scope.v1.json',
    'contracts/requirements-traceability.v1.json',
    'contracts/stage1-business-uat.v1.json',
    'contracts/user-administration.v1.json',
  ];
  const dependencyPaths = ['package-lock.json', 'web/package-lock.json'];
  const migrationPaths = trackedPaths.filter((relativePath) => (
    /^prisma\/migrations\/[^/]+\/migration\.sql$/.test(relativePath)
  ));
  const [archiveSha256, contracts, dependencies, migrations] = await Promise.all([
    sha256File(archivePath),
    digestFiles(contractPaths),
    digestFiles(dependencyPaths),
    digestFiles(migrationPaths),
  ]);
  const reportSha256 = createHash('sha256').update(reportBytes).digest('hex');
  const browserReportSha256 = createHash('sha256').update(browserReportBytes).digest('hex');
  const operationsReportSha256 = createHash('sha256').update(operationsReportBytes).digest('hex');

  const manifest = {
    schemaVersion: 1,
    releaseId: releaseContract.releaseId,
    product: releaseContract.product,
    version: releaseContract.applicationVersion,
    scopeId: releaseContract.scopeId,
    classification: releaseContract.releaseClassification,
    git: {
      branch,
      commit,
      commitDate: git('show', '-s', '--format=%cI', 'HEAD'),
      originMainMatched: !originMain || originMain === commit,
    },
    archive: {
      file: archiveName,
      root: releaseContract.artifact.archiveRoot,
      sha256: archiveSha256,
      trackedFileCount: trackedPaths.length,
      includedComponents: releaseContract.artifact.includedComponents,
    },
    evidence: {
      stage1BusinessUat: {
        sha256: reportSha256,
        generatedAt: report.generatedAt,
        overall: report.overall,
        journeyCount: report.journeys.length,
        sensitiveDataIncluded: false,
        subjectIdentifiersIncluded: false,
        accessTokensIncluded: false,
      },
      browserAcceptance: {
        sha256: browserReportSha256,
        generatedAt: browserReport.generatedAt,
        overall: browserReport.overall,
        journeyCount: browserReport.journeys.length,
        browserEngine: browserReport.browser.engine,
        sensitiveDataIncluded: false,
        subjectIdentifiersIncluded: false,
        accountIdentifiersIncluded: false,
        accessTokensIncluded: false,
        rawErrorsIncluded: false,
        browserArtifactsIncluded: false,
      },
      applicationOperations: {
        sha256: operationsReportSha256,
        generatedAt: operationsReport.generatedAt,
        overall: operationsReport.overall,
        checkCount: operationsReport.checks.length,
        sensitiveDataIncluded: false,
        identifiersIncluded: false,
        credentialsIncluded: false,
        pathsQueriesOrBodiesIncluded: false,
        rawErrorsIncluded: false,
      },
      clinicalOneApprovedSubjectComponent:
        releaseContract.deliveryState.clinicalOneApprovedSubjectComponent,
      clinicalOneNormalIncremental: {
        state: releaseContract.deliveryState.clinicalOneNormalIncremental,
        requiredForThisSourceCandidate: false,
      },
    },
    integrity: { contracts, dependencies, migrations },
    runtimeBoundary: {
      clinicalOneCheckedInRuntime: releaseContract.deliveryState.clinicalOneCheckedInRuntime,
      approvedRealClinicalOneOperations: [],
      sso: releaseContract.deliveryState.sso,
      productionPlatform: releaseContract.deliveryState.productionPlatform,
    },
    qualification: releaseContract.qualification,
    generatedAt: new Date().toISOString(),
  };
  await Promise.all([
    writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`),
    writeFile(checksumPath, `${archiveSha256}  ${archiveName}\n`),
  ]);

  console.log(`ZERO2 complete product source candidate: ${archivePath}`);
  console.log(`SHA256: ${archiveSha256}`);
  console.log(`Manifest: ${manifestPath}`);
  console.log(`Stage 1 UAT evidence SHA256: ${reportSha256}`);
  console.log(`Browser acceptance evidence SHA256: ${browserReportSha256}`);
  console.log(`Application operations evidence SHA256: ${operationsReportSha256}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
