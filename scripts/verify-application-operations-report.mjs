import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { APPLICATION_OPERATIONS_CHECKS } from './application-operations-uat.mjs';

const SCRIPT_DIRECTORY = path.dirname(fileURLToPath(import.meta.url));
export const PROJECT_ROOT = path.resolve(SCRIPT_DIRECTORY, '..');

const FORBIDDEN_KEYS = new Set([
  'email', 'password', 'token', 'accessToken', 'authorization', 'userId',
  'subjectId', 'subjectNumber', 'requestId', 'url', 'path', 'query', 'body',
  'error', 'stack', 'ip', 'remoteAddress',
]);

function walk(value, visit) {
  if (Array.isArray(value)) return value.forEach((item) => walk(item, visit));
  if (!value || typeof value !== 'object') return;
  for (const [key, child] of Object.entries(value)) {
    visit(key, child);
    walk(child, visit);
  }
}

export function validateApplicationOperationsReport(report) {
  const errors = [];
  if (!report || typeof report !== 'object' || Array.isArray(report)) {
    return { ok: false, errors: ['Application operations report must be an object.'], checkCount: 0 };
  }
  if (report.reportVersion !== 1) errors.push('Report version must be 1.');
  if (report.acceptanceId !== 'zero2-application-operations-acceptance-2026-08-10') errors.push('Acceptance ID has drifted.');
  if (report.scopeId !== 'zero2-stage1-mvp-2026-08-09') errors.push('Scope ID has drifted.');
  if (report.purpose !== 'APPLICATION_SECURITY_AND_OBSERVABILITY_ACCEPTANCE') errors.push('Purpose has drifted.');
  if (report.persistence !== 'IN_MEMORY_AGGREGATES_AND_LOCAL_SERVICE_LOGS') errors.push('Persistence boundary has drifted.');
  for (const key of ['sensitiveDataIncluded', 'identifiersIncluded', 'credentialsIncluded', 'pathsQueriesOrBodiesIncluded']) {
    if (report[key] !== false) errors.push(`${key} must remain false.`);
  }
  if (report.runtime?.apiTarget !== 'LOOPBACK'
      || report.runtime?.clinicalOneCredentialsLoaded !== false
      || report.runtime?.clinicalOneEndpointsCalled !== false) {
    errors.push('Runtime must remain loopback and Clinical One independent.');
  }
  const ids = (report.checks ?? []).map((check) => check?.id);
  if (JSON.stringify(ids) !== JSON.stringify(APPLICATION_OPERATIONS_CHECKS)) errors.push('Check order has drifted.');
  if ((report.checks ?? []).some((check) => check?.outcome !== 'PASS' || !Number.isSafeInteger(check?.durationMs) || check.durationMs < 0)) errors.push('Every fixed check must pass with a non-negative duration.');
  if (report.overall !== 'PASS' || report.failure !== undefined) errors.push('Overall result must be PASS without failure details.');
  if (!Number.isFinite(Date.parse(report.generatedAt))) errors.push('generatedAt must be an ISO timestamp.');
  walk(report, (key) => {
    if (FORBIDDEN_KEYS.has(key)) errors.push(`Report contains forbidden key: ${key}.`);
  });
  const serialized = JSON.stringify(report);
  if (/@/.test(serialized)) errors.push('Report contains an email address.');
  if (/Bearer\s+[A-Za-z0-9._~-]+/i.test(serialized)) errors.push('Report contains a bearer token.');
  if (/[A-Fa-f0-9]{8}-[A-Fa-f0-9]{4}-[1-5][A-Fa-f0-9]{3}-[89ABab][A-Fa-f0-9]{3}-[A-Fa-f0-9]{12}/.test(serialized)) errors.push('Report contains a UUID.');
  return { ok: errors.length === 0, errors, checkCount: ids.length };
}

export async function latestApplicationOperationsReport(root = PROJECT_ROOT) {
  const directory = path.join(root, 'reports', 'application-operations');
  const entries = await readdir(directory, { withFileTypes: true });
  const candidates = [];
  for (const entry of entries) {
    if (!entry.isFile() || !/^application-operations-\d{8}T\d{9}Z\.json$/.test(entry.name)) continue;
    const absolute = path.join(directory, entry.name);
    candidates.push({ absolute, modifiedAt: (await stat(absolute)).mtimeMs });
  }
  candidates.sort((left, right) => right.modifiedAt - left.modifiedAt);
  if (!candidates.length) throw new Error('No Batch 8G application operations report was found.');
  return candidates[0].absolute;
}

async function main() {
  const reportPath = process.argv.includes('--latest-report')
    ? await latestApplicationOperationsReport()
    : path.resolve(process.argv[2] ?? '');
  if (!reportPath) throw new Error('Provide a report path or --latest-report.');
  const report = JSON.parse((await readFile(reportPath, 'utf8')).replace(/^\uFEFF/, ''));
  const result = validateApplicationOperationsReport(report);
  if (!result.ok) {
    console.error(result.errors.map((error) => `- ${error}`).join('\n'));
    process.exitCode = 1;
    return;
  }
  console.log(`ZERO2 Batch 8G sanitized operations evidence passed: ${result.checkCount} checks.`);
}

if (process.argv[1]
    && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
