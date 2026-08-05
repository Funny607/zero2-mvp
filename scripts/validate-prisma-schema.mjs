#!/usr/bin/env node

import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const prismaCli = require.resolve('prisma/build/index.js');
const validationOnlyDatabaseUrl =
  'postgresql://zero2:validation-only@127.0.0.1:5432/zero2_dashboard?schema=public';

const environment = {
  ...process.env,
  DATABASE_URL: process.env.DATABASE_URL?.trim() || validationOnlyDatabaseUrl,
};

if (!process.env.DATABASE_URL?.trim()) {
  console.log('DATABASE_URL is not set; using a non-connecting value for schema validation only.');
}

const result = spawnSync(process.execPath, [prismaCli, 'validate'], {
  cwd: projectRoot,
  env: environment,
  stdio: 'inherit',
});

if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
