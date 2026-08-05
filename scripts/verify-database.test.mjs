import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import {
  expectedMigrationNames,
  verifyMigrations,
  verifySeed,
  verifyStage1Integrity,
} from './verify-database.mjs';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

test('migration verification accepts the exact committed successful set', async () => {
  const names = await expectedMigrationNames(projectRoot);
  const client = {
    $queryRawUnsafe: async () =>
      names.map((migrationName) => ({
        migrationName,
        finishedAt: new Date(),
        rolledBackAt: null,
      })),
  };
  assert.equal(await verifyMigrations(client, projectRoot), names.length);
});

test('migration verification rejects a missing applied migration', async () => {
  const names = await expectedMigrationNames(projectRoot);
  const client = {
    $queryRawUnsafe: async () =>
      names.slice(1).map((migrationName) => ({
        migrationName,
        finishedAt: new Date(),
        rolledBackAt: null,
      })),
  };
  await assert.rejects(
    verifyMigrations(client, projectRoot),
    new RegExp(`Migrations not applied: ${names[0]}`),
  );
});

test('migration verification rejects an applied migration absent from source', async () => {
  const names = await expectedMigrationNames(projectRoot);
  const client = {
    $queryRawUnsafe: async () => [
      ...names.map((migrationName) => ({
        migrationName,
        finishedAt: new Date(),
        rolledBackAt: null,
      })),
      {
        migrationName: '20990101000000_not_in_source',
        finishedAt: new Date(),
        rolledBackAt: null,
      },
    ],
  };
  await assert.rejects(
    verifyMigrations(client, projectRoot),
    /Database has migrations absent from source: 20990101000000_not_in_source/,
  );
});

test('migration verification rejects an unresolved migration attempt', async () => {
  const names = await expectedMigrationNames(projectRoot);
  const client = {
    $queryRawUnsafe: async () => [
      {
        migrationName: names[0],
        finishedAt: null,
        rolledBackAt: null,
      },
    ],
  };
  await assert.rejects(
    verifyMigrations(client, projectRoot),
    new RegExp(`Unresolved migration attempts: ${names[0]}`),
  );
});

test('seed verification accepts the checked-in catalogue contract', async () => {
  const configuration = JSON.parse(
    await readFile(join(projectRoot, 'config', 'default-subject-filters.json'), 'utf8'),
  );
  const client = {
    site: {
      findMany: async () => [{ code: 'Z08' }, { code: 'PYTEST' }],
    },
    configurationProfile: {
      findUnique: async () => ({
        activeVersion: {
          status: 'ACTIVE',
          filters: configuration.filters.map((filter) => ({ key: filter.key })),
        },
      }),
    },
    monitoringField: {
      findMany: async () => [
        { key: 'nsc' },
        { key: 'central_review_due_date' },
      ],
    },
    user: {
      count: async () => 5,
    },
  };
  assert.deepEqual(
    await verifySeed(client, projectRoot, {
      NODE_ENV: 'development',
      DEMO_USER_PASSWORD: 'Password123!',
    }),
    { siteCount: 2, filterCount: configuration.filters.length, demoUserCount: 5 },
  );
});

test('Stage 1 integrity accepts a single active override and synchronized due dates', async () => {
  const responses = [[{ count: 0 }], [{ count: 0 }], [{ count: 0 }]];
  const client = {
    $queryRawUnsafe: async () => responses.shift(),
  };
  assert.deepEqual(await verifyStage1Integrity(client), {
    duplicateActiveOverrideCount: 0,
    incompleteInactiveOverrideCount: 0,
    dueDateMismatchCount: 0,
  });
});

test('Stage 1 integrity rejects duplicate active overrides', async () => {
  const responses = [[{ count: 1 }], [{ count: 0 }], [{ count: 0 }]];
  const client = {
    $queryRawUnsafe: async () => responses.shift(),
  };
  await assert.rejects(
    verifyStage1Integrity(client),
    /More than one active override exists/,
  );
});
