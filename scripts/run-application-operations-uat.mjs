#!/usr/bin/env node

import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runApplicationOperationsUat } from './application-operations-uat.mjs';

const SCRIPT_DIRECTORY = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(SCRIPT_DIRECTORY, '..');
const REPORT_DIRECTORY = path.join(PROJECT_ROOT, 'reports', 'application-operations');

function timestamp(value = new Date()) {
  return value.toISOString().replace(/[-:.]/g, '').replace('Z', 'Z');
}

try {
  const report = await runApplicationOperationsUat();
  await mkdir(REPORT_DIRECTORY, { recursive: true });
  const reportPath = path.join(
    REPORT_DIRECTORY,
    `application-operations-${timestamp()}.json`,
  );
  await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify(report, null, 2));
  console.log(`Sanitized Batch 8G report: ${reportPath}`);
} catch (error) {
  console.error(`BATCH8G_APPLICATION_OPERATIONS_UAT_FAILED:${error?.code ?? 'UNEXPECTED'}`);
  process.exitCode = 2;
}
