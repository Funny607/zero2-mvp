import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SCRIPT_DIRECTORY = path.dirname(fileURLToPath(import.meta.url));
export const PROJECT_ROOT = path.resolve(SCRIPT_DIRECTORY, '..');

const DENIED_KEYS = new Set([
  'accessToken', 'authorization', 'password', 'email', 'subjectId',
  'subjectNumber', 'accountId', 'userId', 'requestId', 'url', 'error', 'stack',
]);

function arraysEqual(left, right) {
  return Array.isArray(left)
    && Array.isArray(right)
    && left.length === right.length
    && left.every((value, index) => value === right[index]);
}

function isRecord(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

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

export function validateBrowserAcceptanceReport(report, contract) {
  const errors = [];
  const add = (condition, message) => { if (!condition) errors.push(message); };
  add(isRecord(report), 'Browser acceptance report must be an object.');
  if (!isRecord(report)) return { ok: false, errors, journeyCount: 0 };
  add(report.reportVersion === 1, 'Browser reportVersion must be 1.');
  add(report.acceptanceId === contract?.acceptanceId, 'Browser acceptance ID does not match the contract.');
  add(report.scopeId === contract?.scopeId, 'Browser acceptance scope does not match.');
  add(report.purpose === contract?.purpose, 'Browser acceptance purpose does not match.');
  add(report.persistence === 'ZERO2_LOCAL_DEVELOPMENT_DATABASE', 'Browser acceptance persistence is not approved.');
  add(Number.isFinite(Date.parse(report.generatedAt)), 'Browser report generatedAt must be an ISO timestamp.');
  add(report.browser?.engine === 'CHROMIUM', 'Browser engine must be Chromium.');
  add(report.browser?.headless === true && report.browser?.workers === 1 && report.browser?.retries === 0, 'Browser execution controls have drifted.');
  add(report.runtime?.webTarget === 'LOOPBACK', 'Browser web target must be loopback.');
  add(report.runtime?.apiTarget === 'SAME_ORIGIN_LOOPBACK_PROXY', 'Browser API target must use the loopback same-origin proxy.');
  add(report.runtime?.dataClassification === contract?.executionBoundary?.dataClassification, 'Browser data classification has drifted.');
  add(report.runtime?.clinicalOneCredentialsLoaded === false, 'Browser acceptance must not load Clinical One credentials.');
  add(report.runtime?.clinicalOneTriggerOrConfigurationEndpointsCalled === false, 'Browser acceptance must not call Clinical One control endpoints.');
  add(report.runtime?.persistedAuthenticationState === false, 'Browser acceptance must not persist authentication state.');

  for (const [key, expected] of Object.entries(contract?.reportSafety ?? {})) {
    add(report.safety?.[key] === expected, `Browser report safety flag ${key} has drifted.`);
  }
  const expectedIds = (contract?.journeys ?? []).map((journey) => journey.id);
  const actualIds = (report.journeys ?? []).map((journey) => journey?.id);
  add(arraysEqual(actualIds, expectedIds), 'Browser report journey order has drifted.');
  for (const expected of contract?.journeys ?? []) {
    const actual = (report.journeys ?? []).find((journey) => journey?.id === expected.id);
    add(actual?.outcome === 'PASS', `${expected.id} must pass.`);
    add(arraysEqual(actual?.checks, expected.checks), `${expected.id} checks have drifted.`);
    add(Number.isInteger(actual?.durationMs) && actual.durationMs >= 0, `${expected.id} duration must be non-negative.`);
    add(actual?.failure === undefined, `${expected.id} must not contain a failure block when accepted.`);
  }
  add(report.overall === 'PASS' && report.failure === undefined, 'Browser acceptance overall must be PASS.');

  walk(report, (key) => {
    if (DENIED_KEYS.has(key)) errors.push(`Browser report contains forbidden key: ${key}.`);
  });
  const serialized = JSON.stringify(report);
  add(!/Bearer\s+[A-Za-z0-9._~-]+/i.test(serialized), 'Browser report contains a bearer token.');
  add(!/[A-Fa-f0-9]{8}-[A-Fa-f0-9]{4}-[1-5][A-Fa-f0-9]{3}-[89ABab][A-Fa-f0-9]{3}-[A-Fa-f0-9]{12}/.test(serialized), 'Browser report contains a UUID.');
  add(!/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(serialized), 'Browser report contains an email address.');
  return { ok: errors.length === 0, errors, journeyCount: actualIds.length };
}

export async function latestBrowserAcceptanceReport(root = PROJECT_ROOT) {
  const directory = path.join(root, 'reports', 'browser-acceptance');
  const entries = await readdir(directory, { withFileTypes: true });
  const candidates = [];
  for (const entry of entries) {
    if (!entry.isFile() || !/^browser-acceptance-\d{8}T\d{9}Z\.json$/.test(entry.name)) continue;
    const absolute = path.join(directory, entry.name);
    candidates.push({ absolute, modifiedAt: (await stat(absolute)).mtimeMs });
  }
  candidates.sort((left, right) => right.modifiedAt - left.modifiedAt);
  if (!candidates.length) throw new Error('No Batch 8F browser acceptance report was found.');
  return candidates[0].absolute;
}

function parseArguments(argv) {
  if (!argv.length || (argv.length === 1 && argv[0] === '--latest-report')) return { latest: true, path: null };
  if (argv.length === 2 && argv[0] === '--report') return { latest: false, path: path.resolve(argv[1]) };
  throw new Error('Use --latest-report or --report PATH.');
}

async function main() {
  const args = parseArguments(process.argv.slice(2));
  const reportPath = args.latest ? await latestBrowserAcceptanceReport() : args.path;
  const [report, contract] = await Promise.all([
    readFile(reportPath, 'utf8').then((value) => JSON.parse(value.replace(/^\uFEFF/, ''))),
    readFile(path.join(PROJECT_ROOT, 'contracts', 'browser-acceptance.v1.json'), 'utf8').then(JSON.parse),
  ]);
  const result = validateBrowserAcceptanceReport(report, contract);
  if (!result.ok) {
    console.error(result.errors.map((error) => `- ${error}`).join('\n'));
    process.exitCode = 1;
    return;
  }
  console.log(`ZERO2 Batch 8F browser evidence passed: ${result.journeyCount} sanitized Chromium journeys.`);
}

if (process.argv[1]
    && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
