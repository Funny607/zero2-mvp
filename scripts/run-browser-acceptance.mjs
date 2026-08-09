#!/usr/bin/env node

import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from '@playwright/test';

const SCRIPT_DIRECTORY = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(SCRIPT_DIRECTORY, '..');
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

export function normalizeBrowserBase(value) {
  const url = new URL(value);
  if (url.protocol !== 'http:') throw new Error('BROWSER_TARGET_MUST_USE_LOCAL_HTTP');
  if (!LOOPBACK_HOSTS.has(url.hostname.toLowerCase())) throw new Error('REMOTE_BROWSER_TARGET_FORBIDDEN');
  if (url.username || url.password) throw new Error('BROWSER_TARGET_CREDENTIALS_FORBIDDEN');
  if (url.search || url.hash) throw new Error('BROWSER_TARGET_QUERY_OR_HASH_FORBIDDEN');
  if (url.pathname !== '/' && url.pathname !== '') throw new Error('BROWSER_TARGET_PATH_FORBIDDEN');
  url.pathname = '/';
  return url.toString().replace(/\/$/, '');
}

function sanitizedChildEnvironment(baseURL) {
  const environment = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (/^(CLINICAL_ONE_|C1_)/i.test(key)) continue;
    environment[key] = value;
  }
  environment.ZERO2_BROWSER_BASE_URL = baseURL;
  environment.ZERO2_BROWSER_ACCEPTANCE = 'YES';
  return environment;
}

async function requireHealthy(url, code) {
  let response;
  try {
    response = await fetch(url, {
      cache: 'no-store',
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new Error(code);
  }
  if (!response.ok) throw new Error(code);
}

export async function runBrowserAcceptance(options = {}) {
  const baseURL = normalizeBrowserBase(
    options.baseURL
      ?? process.env.ZERO2_BROWSER_BASE_URL?.trim()
      ?? 'http://127.0.0.1:8080',
  );
  await requireHealthy(`${baseURL}/web-health`, 'WEB_HEALTH_UNAVAILABLE');
  await requireHealthy(`${baseURL}/api/v1/health/live`, 'API_LIVENESS_UNAVAILABLE');

  if (!existsSync(chromium.executablePath())) {
    throw new Error('CHROMIUM_NOT_INSTALLED_RUN_NPM_RUN_BROWSER_INSTALL');
  }

  const cli = path.join(PROJECT_ROOT, 'node_modules', '@playwright', 'test', 'cli.js');
  const result = spawnSync(
    process.execPath,
    [cli, 'test', '--config=playwright.config.ts'],
    {
      cwd: PROJECT_ROOT,
      env: sanitizedChildEnvironment(baseURL),
      stdio: 'inherit',
      windowsHide: true,
    },
  );
  if (result.error) throw new Error('PLAYWRIGHT_PROCESS_START_FAILED');
  return result.status ?? 2;
}

if (process.argv[1]
    && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  runBrowserAcceptance()
    .then((status) => { process.exitCode = status; })
    .catch((error) => {
      console.error(error instanceof Error ? error.message : 'BROWSER_ACCEPTANCE_INITIALIZATION_FAILED');
      process.exitCode = 2;
    });
}
