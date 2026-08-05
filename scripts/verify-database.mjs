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

  const [sites, profile, requiredFields] = await Promise.all([
    client.site.findMany({
      where: { code: { in: ['Z08', 'PYTEST'] } },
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
  assert(siteCodes.join(',') === 'PYTEST,Z08', 'Required seed sites are missing');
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

async function main() {
  const prisma = new PrismaClient();
  try {
    await prisma.$queryRawUnsafe('SELECT 1');
    const migrationCount = await verifyMigrations(prisma);
    const seed = await verifySeed(prisma);
    await verifyStage1Integrity(prisma);
    console.log(
      `Database verification passed: ${migrationCount} migrations, ` +
        `${seed.siteCount} required sites, ${seed.filterCount} filters, ` +
        `${seed.demoUserCount} expected demo users, Stage 1 invariants valid.`,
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
