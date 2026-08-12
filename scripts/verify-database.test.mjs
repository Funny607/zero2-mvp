import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import {
  expectedMigrationNames,
  verifyClinicalOneSyncIntegrity,
  verifyLocalUserIntegrity,
  verifyMigrations,
  verifySeed,
  verifySavedFilterIntegrity,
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

test('saved-filter migration retains database-only ownership and uniqueness guards', async () => {
  const source = await readFile(
    join(
      projectRoot,
      'prisma',
      'migrations',
      '20260806020000_saved_subject_filters',
      'migration.sql',
    ),
    'utf8',
  );
  assert.match(source, /lower\(btrim\("name"\)\)/);
  assert.match(source, /WHERE "isDefault" = true/);
  assert.match(
    source,
    /FOREIGN KEY \("configurationVersionId", "profileId"\)[\s\S]*REFERENCES "ConfigurationVersion"\("id", "profileId"\)/,
  );
  assert.match(source, /jsonb_typeof\("filtersJson"\) = 'array'/);
});

test('Clinical One demo migration retains safe error-record guards and run ownership', async () => {
  const source = await readFile(
    join(
      projectRoot,
      'prisma',
      'migrations',
      '20260806030000_clinical_one_demo_sync',
      'migration.sql',
    ),
    'utf8',
  );
  assert.match(source, /ADD VALUE IF NOT EXISTS 'FULL'/);
  assert.match(source, /"attemptNumber" >= 1/);
  assert.match(source, /\^\[a-f0-9\]\{64\}\$/);
  assert.match(source, /\^\[A-Z0-9_\]\{1,100\}\$/);
  assert.match(
    source,
    /FOREIGN KEY \("runId"\) REFERENCES "ClinicalOneSyncRun"\("id"\)[\s\S]*ON DELETE CASCADE/,
  );
});

test('local user administration migration retains normalized identity and security guards', async () => {
  const source = await readFile(
    join(
      projectRoot,
      'prisma',
      'migrations',
      '20260809020000_local_user_administration',
      'migration.sql',
    ),
    'utf8',
  );
  assert.match(source, /User_email_normalized_key/);
  assert.match(source, /User_email_normalized_check/);
  assert.match(source, /lower\(btrim\("email"\)\)/);
  assert.match(source, /User_token_version_nonnegative_check/);
  assert.match(source, /User_forced_change_timestamp_check/);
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

test('seed verification accepts a fresh CUSTOMER catalogue without the PYTEST fixture site', async () => {
  const configuration = JSON.parse(
    await readFile(join(projectRoot, 'config', 'default-subject-filters.json'), 'utf8'),
  );
  let requestedSiteCodes;
  const client = {
    site: {
      findMany: async ({ where }) => {
        requestedSiteCodes = where.code.in;
        return [{ code: 'Z08' }];
      },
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
      count: async () => {
        throw new Error('CUSTOMER verification must not require demo accounts');
      },
    },
  };

  assert.deepEqual(
    await verifySeed(client, projectRoot, {
      ZERO2_DEPLOYMENT_PROFILE: 'CUSTOMER',
      NODE_ENV: 'production',
      DEMO_USER_PASSWORD: '',
    }),
    { siteCount: 1, filterCount: configuration.filters.length, demoUserCount: 0 },
  );
  assert.deepEqual(requestedSiteCodes, ['Z08']);
});

test('seed verification still rejects a CUSTOMER catalogue that is missing Z08', async () => {
  const configuration = JSON.parse(
    await readFile(join(projectRoot, 'config', 'default-subject-filters.json'), 'utf8'),
  );
  const client = {
    site: { findMany: async () => [] },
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
    user: { count: async () => 0 },
  };

  await assert.rejects(
    verifySeed(client, projectRoot, {
      ZERO2_DEPLOYMENT_PROFILE: 'CUSTOMER',
      NODE_ENV: 'production',
    }),
    /Required CUSTOMER seed sites are missing/,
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

test('saved-filter integrity accepts valid ownership, names, defaults, and versions', async () => {
  const responses = [
    [{ count: 0 }],
    [{ count: 0 }],
    [{ count: 0 }],
    [{ count: 0 }],
  ];
  const client = {
    $queryRawUnsafe: async () => responses.shift(),
  };
  assert.deepEqual(await verifySavedFilterIntegrity(client), {
    invalidRowCount: 0,
    duplicateDefaultCount: 0,
    duplicateNameCount: 0,
    versionMismatchCount: 0,
  });
});

test('saved-filter integrity rejects duplicate defaults', async () => {
  const responses = [
    [{ count: 0 }],
    [{ count: 1 }],
    [{ count: 0 }],
    [{ count: 0 }],
  ];
  const client = {
    $queryRawUnsafe: async () => responses.shift(),
  };
  await assert.rejects(
    verifySavedFilterIntegrity(client),
    /More than one default saved filter/,
  );
});

test('Clinical One sync integrity accepts safe errors and an unchanged reprocess cursor', async () => {
  const responses = [[{ count: 0 }], [{ count: 0 }], [{ count: 0 }]];
  const client = {
    $queryRawUnsafe: async () => responses.shift(),
  };
  assert.deepEqual(await verifyClinicalOneSyncIntegrity(client), {
    invalidErrorRowCount: 0,
    reprocessCursorMutationCount: 0,
    invalidScheduleRowCount: 0,
  });
});

test('Clinical One sync integrity rejects a reprocess cursor mutation', async () => {
  const responses = [[{ count: 0 }], [{ count: 1 }], [{ count: 0 }]];
  const client = {
    $queryRawUnsafe: async () => responses.shift(),
  };
  await assert.rejects(
    verifyClinicalOneSyncIntegrity(client),
    /REPROCESS runs changed the incremental cursor/,
  );
});

test('Clinical One sync integrity rejects an unapproved persisted schedule interval', async () => {
  const responses = [[{ count: 0 }], [{ count: 0 }], [{ count: 1 }]];
  const client = {
    $queryRawUnsafe: async () => responses.shift(),
  };
  await assert.rejects(
    verifyClinicalOneSyncIntegrity(client),
    /unapproved schedule interval/,
  );
});

test('local user integrity accepts safe accounts and an active administrator', async () => {
  const responses = [[{ count: 0 }], [{ count: 0 }], [{ count: 1 }]];
  const client = { $queryRawUnsafe: async () => responses.shift() };
  assert.deepEqual(await verifyLocalUserIntegrity(client), {
    invalidAccountCount: 0,
    duplicateNormalizedEmailCount: 0,
    activeAdministratorCount: 1,
  });
});

test('local user integrity rejects removal of every active administrator', async () => {
  const responses = [[{ count: 0 }], [{ count: 0 }], [{ count: 0 }]];
  const client = { $queryRawUnsafe: async () => responses.shift() };
  await assert.rejects(
    verifyLocalUserIntegrity(client),
    /At least one active administrator/,
  );
});
