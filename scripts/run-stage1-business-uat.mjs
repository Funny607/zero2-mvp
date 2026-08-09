#!/usr/bin/env node

import { resolve } from 'node:path';
import {
  defaultStage1UatOptions,
  runStage1BusinessUat,
} from './stage1-business-uat.mjs';

function valueAfter(args, name) {
  const index = args.indexOf(name);
  if (index < 0) return undefined;
  const value = args[index + 1];
  if (!value || value.startsWith('--')) throw new Error(`${name} requires a value`);
  return value;
}

const args = process.argv.slice(2);
if (args.includes('--help')) {
  console.log(`ZERO2 Batch 8B Stage 1 business UAT

Usage:
  npm run stage1:uat
  node scripts/run-stage1-business-uat.mjs [options]

Options:
  --api-base URL          API origin or /api/v1 base (default http://127.0.0.1:3000)
  --web-base URL          Web origin (default http://127.0.0.1:8080)
  --fixture PATH          Synthetic Clinical One CSV fixture
  --report-directory PATH Sanitized report output directory
  --allow-remote          Explicitly allow a non-loopback test target
  --no-report             Do not write a report file
  --help                  Show this help

Credential overrides use ZERO2_UAT_* environment variables. Credentials and
subject identifiers are never written to the report.`);
  process.exit(0);
}

const defaults = defaultStage1UatOptions();
const options = {
  ...defaults,
  apiBase: valueAfter(args, '--api-base') ?? defaults.apiBase,
  webBase: valueAfter(args, '--web-base') ?? defaults.webBase,
  fixturePath: valueAfter(args, '--fixture')
    ? resolve(valueAfter(args, '--fixture'))
    : defaults.fixturePath,
  reportDirectory: valueAfter(args, '--report-directory')
    ? resolve(valueAfter(args, '--report-directory'))
    : defaults.reportDirectory,
  allowRemote: args.includes('--allow-remote') || defaults.allowRemote,
  writeReport: !args.includes('--no-report') && defaults.writeReport,
};

try {
  const result = await runStage1BusinessUat(options);
  console.log(JSON.stringify(result.report, null, 2));
  if (result.reportPath) console.log(`Sanitized Batch 8B report: ${result.reportPath}`);
  if (result.report.overall !== 'PASS') process.exitCode = 2;
} catch {
  console.error('BATCH8B_STAGE1_UAT_INITIALIZATION_FAILED');
  process.exitCode = 2;
}
