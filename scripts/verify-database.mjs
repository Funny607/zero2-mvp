#!/usr/bin/env node

import { PrismaClient } from '@prisma/client';
import { readdir, readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const modulePath = fileURLToPath(import.meta.url);
const projectRoot = resolve(dirname(modulePath), '..');

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

export async function expectedMigrationNames(root = projectRoot) {
  const entries = await readdir(join(root, 'prisma', 'migrations'), {
    withFileTypes: true,
  });
  return entries
    .filter((entry) => entry.isDirectory() && /^\d+_[a-z0-9_]+$/i.test(entry.name))
    .map((entry) => entry.name)
    .sort();
}

export async function verifyMigrations(client, root = projectRoot) {
  const expected = await expectedMigrationNames(root);
  assert(expected.length > 0, 'No committed Prisma migrations were found');
  const rows = await client.$queryRawUnsafe(`
    SELECT
      migration_name AS "migrationName",
      finished_at AS "finishedAt",
      rolled_back_at AS "rolledBackAt"
    FROM "_prisma_migrations"
    ORDER BY started_at ASC
  `);
  const unresolved = rows.filter(
    (row) => row.finishedAt == null && row.rolledBackAt == null,
  );
  assert(
    unresolved.length === 0,
    `Unresolved migration attempts: ${unresolved.map((row) => row.migrationName).join(', ')}`,
  );
  const applied = new Set(
    rows
      .filter(
        (row) =>
          row.finishedAt != null &&
          row.rolledBackAt == null,
      )
      .map((row) => row.migrationName),
  );
  const missing = expected.filter((name) => !applied.has(name));
  const unexpected = [...applied].filter((name) => !expected.includes(name));
  assert(missing.length === 0, `Migrations not applied: ${missing.join(', ')}`);
  assert(unexpected.length === 0, `Database has migrations absent from source: ${unexpected.join(', ')}`);
  return expected.length;
}

export async function verifySeed(
  client,
  root = projectRoot,
  environment = process.env,
) {
  const source = JSON.parse(
    await readFile(join(root, 'config', 'default-subject-filters.json'), 'utf8'),
  );
  const profileKey = source?.profile?.key;
  const expectedFilters = Array.isArray(source?.filters)
    ? source.filters.map((filter) => String(filter.key)).sort()
    : [];
  assert(profileKey, 'Default filter profile key is missing');
  assert(expectedFilters.length > 0, 'Default filter configuration is empty');

  const deploymentProfile = (
    environment.ZERO2_DEPLOYMENT_PROFILE?.trim().toUpperCase() || 'UAT'
  );
  assert(
    ['DEVELOPMENT', 'UAT', 'CUSTOMER'].includes(deploymentProfile),
    'ZERO2_DEPLOYMENT_PROFILE must be DEVELOPMENT, UAT, or CUSTOMER',
  );
  // PYTEST is a development/UAT fixture site and is deliberately not seeded in
  // the customer profile. Z08 is the only catalogue site required before the
  // customer's first import or Clinical One synchronization.
  const requiredSiteCodes = deploymentProfile === 'CUSTOMER'
    ? ['Z08']
    : ['PYTEST', 'Z08'];

  const [sites, profile, requiredFields] = await Promise.all([
    client.site.findMany({
      where: { code: { in: requiredSiteCodes } },
      select: { code: true },
    }),
    client.configurationProfile.findUnique({
      where: { key: profileKey },
      include: {
        activeVersion: {
          include: { filters: { select: { key: true } } },
        },
      },
    }),
    client.monitoringField.findMany({
      where: { key: { in: ['nsc', 'central_review_due_date'] } },
      select: { key: true },
    }),
  ]);

  const siteCodes = sites.map((site) => site.code).sort();
  assert(
    siteCodes.join(',') === [...requiredSiteCodes].sort().join(','),
    `Required ${deploymentProfile} seed sites are missing`,
  );
  assert(profile?.activeVersion, 'Default filter profile has no active version');
  assert(profile.activeVersion.status === 'ACTIVE', 'Default filter version is not ACTIVE');
  const actualFilters = profile.activeVersion.filters.map((filter) => filter.key).sort();
  assert(
    actualFilters.join(',') === expectedFilters.join(','),
    'Seeded filter definitions do not match config/default-subject-filters.json',
  );
  const fieldKeys = requiredFields.map((field) => field.key).sort();
  assert(
    fieldKeys.join(',') === 'central_review_due_date,nsc',
    'Required manual/derived monitoring fields are missing',
  );

  const expectsDemoUsers =
    Boolean(environment.DEMO_USER_PASSWORD?.trim()) || environment.NODE_ENV !== 'production';
  let demoUserCount = 0;
  if (expectsDemoUsers) {
    const emails = [
      'admin@zero2.local',
      'auditor@zero2.local',
      'data.manager@zero2.local',
      'monitor@zero2.local',
      'viewer@zero2.local',
    ];
    demoUserCount = await client.user.count({ where: { email: { in: emails } } });
    assert(demoUserCount === emails.length, 'Expected development demo users are missing');
  }

  return {
    siteCount: siteCodes.length,
    filterCount: actualFilters.length,
    demoUserCount,
  };
}

export async function verifyStage1Integrity(client) {
  const [duplicateActiveOverrides, incompleteInactiveOverrides, dueDateMismatches] =
    await Promise.all([
      client.$queryRawUnsafe(`
        SELECT COUNT(*)::int AS "count"
        FROM (
          SELECT "subjectId", "fieldId"
          FROM "FieldOverride"
          WHERE "isActive" = true
          GROUP BY "subjectId", "fieldId"
          HAVING COUNT(*) > 1
        ) AS duplicates
      `),
      client.$queryRawUnsafe(`
        SELECT COUNT(*)::int AS "count"
        FROM "FieldOverride"
        WHERE "isActive" = false
          AND ("deactivatedAt" IS NULL OR "deactivationReason" IS NULL)
      `),
      client.$queryRawUnsafe(`
        SELECT COUNT(*)::int AS "count"
        FROM "Subject" AS subject
        INNER JOIN "SubjectStageStatus" AS stage_status
          ON stage_status."subjectId" = subject."id"
         AND stage_status."stageKey" = 'stage1'
        WHERE subject."stage1DueDate" IS DISTINCT FROM stage_status."dueDate"
      `),
    ]);
  const count = (rows) => Number(rows?.[0]?.count ?? 0);
  assert(
    count(duplicateActiveOverrides) === 0,
    'More than one active override exists for a subject field',
  );
  assert(
    count(incompleteInactiveOverrides) === 0,
    'Inactive overrides are missing lifecycle metadata',
  );
  assert(
    count(dueDateMismatches) === 0,
    'Subject Stage 1 due dates do not match persisted stage status',
  );
  return {
    duplicateActiveOverrideCount: count(duplicateActiveOverrides),
    incompleteInactiveOverrideCount: count(incompleteInactiveOverrides),
    dueDateMismatchCount: count(dueDateMismatches),
  };
}

export async function verifySavedFilterIntegrity(client) {
  const [invalidRows, duplicateDefaults, duplicateNames, versionMismatches] =
    await Promise.all([
      client.$queryRawUnsafe(`
        SELECT COUNT(*)::int AS "count"
        FROM "SavedSubjectFilter"
        WHERE CASE
                WHEN jsonb_typeof("filtersJson") = 'array'
                  THEN jsonb_array_length("filtersJson") > 20
                ELSE true
              END
           OR "sortOrder" NOT IN ('asc', 'desc')
           OR "displayOrder" < 0
           OR "displayOrder" > 100000
           OR "revision" < 1
      `),
      client.$queryRawUnsafe(`
        SELECT COUNT(*)::int AS "count"
        FROM (
          SELECT "ownerId", "profileId"
          FROM "SavedSubjectFilter"
          WHERE "isDefault" = true
          GROUP BY "ownerId", "profileId"
          HAVING COUNT(*) > 1
        ) AS duplicates
      `),
      client.$queryRawUnsafe(`
        SELECT COUNT(*)::int AS "count"
        FROM (
          SELECT "ownerId", "profileId", lower(btrim("name")) AS normalized_name
          FROM "SavedSubjectFilter"
          GROUP BY "ownerId", "profileId", lower(btrim("name"))
          HAVING COUNT(*) > 1
        ) AS duplicates
      `),
      client.$queryRawUnsafe(`
        SELECT COUNT(*)::int AS "count"
        FROM "SavedSubjectFilter" AS saved
        LEFT JOIN "ConfigurationVersion" AS version
          ON version."id" = saved."configurationVersionId"
         AND version."profileId" = saved."profileId"
        WHERE version."id" IS NULL
      `),
    ]);
  const count = (rows) => Number(rows?.[0]?.count ?? 0);
  assert(count(invalidRows) === 0, 'Saved filters contain invalid persisted metadata');
  assert(
    count(duplicateDefaults) === 0,
    'More than one default saved filter exists for a user/profile',
  );
  assert(
    count(duplicateNames) === 0,
    'Duplicate case-insensitive saved-filter names exist for a user/profile',
  );
  assert(
    count(versionMismatches) === 0,
    'Saved filters reference a configuration version from another profile',
  );
  return {
    invalidRowCount: count(invalidRows),
    duplicateDefaultCount: count(duplicateDefaults),
    duplicateNameCount: count(duplicateNames),
    versionMismatchCount: count(versionMismatches),
  };
}

export async function verifyClinicalOneSyncIntegrity(client) {
  const [invalidErrorRows, reprocessCursorMutations, invalidScheduleRows] = await Promise.all([
    client.$queryRawUnsafe(`
      SELECT COUNT(*)::int AS "count"
      FROM "ClinicalOneSyncErrorRecord"
      WHERE "attemptNumber" < 1
         OR "errorCode" !~ '^[A-Z0-9_]{1,100}$'
         OR (
           "subjectReference" IS NOT NULL
           AND "subjectReference" !~ '^[a-f0-9]{64}$'
         )
    `),
    client.$queryRawUnsafe(`
      SELECT COUNT(*)::int AS "count"
      FROM "ClinicalOneSyncRun"
      WHERE "execution" = 'REPROCESS'
        AND "status" = 'SUCCESS'
        AND "cursorBefore" IS DISTINCT FROM "cursorAfter"
    `),
    client.$queryRawUnsafe(`
      SELECT COUNT(*)::int AS "count"
      FROM "ClinicalOneSyncConfiguration"
      WHERE "intervalMinutes" NOT IN (10, 30, 60)
    `),
  ]);
  const count = (rows) => Number(rows?.[0]?.count ?? 0);
  assert(
    count(invalidErrorRows) === 0,
    'Clinical One sync error records contain unsafe persisted metadata',
  );
  assert(
    count(reprocessCursorMutations) === 0,
    'Successful Clinical One REPROCESS runs changed the incremental cursor',
  );
  assert(
    count(invalidScheduleRows) === 0,
    'Clinical One sync configuration contains an unapproved schedule interval',
  );
  return {
    invalidErrorRowCount: count(invalidErrorRows),
    reprocessCursorMutationCount: count(reprocessCursorMutations),
    invalidScheduleRowCount: count(invalidScheduleRows),
  };
}

export async function verifyLocalUserIntegrity(client) {
  const [invalidAccounts, duplicateEmails, activeAdministrators] = await Promise.all([
    client.$queryRawUnsafe(`
      SELECT COUNT(*)::int AS "count"
      FROM "User"
      WHERE length(btrim("email")) = 0
         OR "email" <> lower(btrim("email"))
         OR length(btrim("name")) = 0
         OR length("passwordHash") = 0
         OR "tokenVersion" < 0
         OR ("mustChangePassword" = true AND "passwordChangedAt" IS NULL)
    `),
    client.$queryRawUnsafe(`
      SELECT COUNT(*)::int AS "count"
      FROM (
        SELECT lower(btrim("email"))
        FROM "User"
        GROUP BY lower(btrim("email"))
        HAVING COUNT(*) > 1
      ) AS duplicate_emails
    `),
    client.$queryRawUnsafe(`
      SELECT COUNT(*)::int AS "count"
      FROM "User"
      WHERE "role" = 'ADMIN'
        AND "isActive" = true
    `),
  ]);
  const count = (rows) => Number(rows?.[0]?.count ?? 0);
  assert(count(invalidAccounts) === 0, 'Local user accounts contain invalid security state');
  assert(count(duplicateEmails) === 0, 'Local user emails are not normalized-unique');
  assert(count(activeAdministrators) >= 1, 'At least one active administrator is required');
  return {
    invalidAccountCount: count(invalidAccounts),
    duplicateNormalizedEmailCount: count(duplicateEmails),
    activeAdministratorCount: count(activeAdministrators),
  };
}

async function main() {
  const prisma = new PrismaClient();
  try {
    await prisma.$queryRawUnsafe('SELECT 1');
    const migrationCount = await verifyMigrations(prisma);
    const seed = await verifySeed(prisma);
    await verifyStage1Integrity(prisma);
    await verifySavedFilterIntegrity(prisma);
    await verifyClinicalOneSyncIntegrity(prisma);
    await verifyLocalUserIntegrity(prisma);
    console.log(
      `Database verification passed: ${migrationCount} migrations, ` +
        `${seed.siteCount} required sites, ${seed.filterCount} filters, ` +
        `${seed.demoUserCount} expected demo users, Stage 1, saved-filter, and ` +
        `Clinical One sync and local user invariants valid.`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === modulePath) {
  main().catch((error) => {
    console.error(`Database verification failed: ${error instanceof Error ? error.message : error}`);
    process.exitCode = 1;
  });
}
