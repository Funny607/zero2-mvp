-- Preserve explicit lifecycle metadata when an approved field override is
-- superseded or revoked. Existing rows remain intact.
ALTER TABLE "FieldOverride"
ADD COLUMN "deactivatedAt" TIMESTAMP(3),
ADD COLUMN "deactivatedById" TEXT,
ADD COLUMN "deactivationReason" TEXT;

UPDATE "FieldOverride"
SET
  "deactivatedAt" = "updatedAt",
  "deactivationReason" = 'Superseded before explicit override lifecycle metadata was introduced'
WHERE "isActive" = false
  AND "deactivatedAt" IS NULL;

-- Earlier application versions normally kept one active override, but a
-- concurrent write could create more than one. Preserve every row, record the
-- repair, and retire only the older active rows before adding the invariant.
WITH ranked AS (
  SELECT
    "id",
    "subjectId",
    ROW_NUMBER() OVER (
      PARTITION BY "subjectId", "fieldId"
      ORDER BY "createdAt" DESC, "id" DESC
    ) AS position
  FROM "FieldOverride"
  WHERE "isActive" = true
)
INSERT INTO "AuditLog" (
  "id",
  "subjectId",
  "action",
  "entityType",
  "entityId",
  "beforeJson",
  "afterJson",
  "reason",
  "createdAt"
)
SELECT
  gen_random_uuid()::text,
  ranked."subjectId",
  'FIELD_OVERRIDE_DEDUPLICATED_MIGRATION',
  'FieldOverride',
  ranked."id",
  jsonb_build_object('isActive', true),
  jsonb_build_object('isActive', false),
  'Older active override retired while enforcing the single-active-override invariant',
  CURRENT_TIMESTAMP
FROM ranked
WHERE ranked.position > 1;

WITH ranked AS (
  SELECT
    "id",
    ROW_NUMBER() OVER (
      PARTITION BY "subjectId", "fieldId"
      ORDER BY "createdAt" DESC, "id" DESC
    ) AS position
  FROM "FieldOverride"
  WHERE "isActive" = true
)
UPDATE "FieldOverride" AS override_row
SET
  "isActive" = false,
  "deactivatedAt" = CURRENT_TIMESTAMP,
  "deactivationReason" = 'Older active override retired while enforcing the single-active-override invariant',
  "updatedAt" = CURRENT_TIMESTAMP
FROM ranked
WHERE override_row."id" = ranked."id"
  AND ranked.position > 1;

CREATE UNIQUE INDEX "FieldOverride_one_active_per_subject_field_key"
ON "FieldOverride"("subjectId", "fieldId")
WHERE "isActive" = true;

CREATE INDEX "FieldOverride_subjectId_fieldId_createdAt_idx"
ON "FieldOverride"("subjectId", "fieldId", "createdAt");

CREATE INDEX "FieldOverride_deactivatedById_idx"
ON "FieldOverride"("deactivatedById");

CREATE INDEX "AuditLog_subjectId_createdAt_idx"
ON "AuditLog"("subjectId", "createdAt");

ALTER TABLE "FieldOverride"
ADD CONSTRAINT "FieldOverride_deactivatedById_fkey"
FOREIGN KEY ("deactivatedById") REFERENCES "User"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

-- Keep the Stage 1 due date on the legacy Subject summary alongside its
-- existing Stage 1 counters/status. This supports bounded list filtering and
-- sorting without interpreting arbitrary projection rows in API queries.
ALTER TABLE "Subject"
ADD COLUMN "stage1DueDate" TIMESTAMP(3);

UPDATE "Subject" AS subject
SET "stage1DueDate" = stage_status."dueDate"
FROM "SubjectStageStatus" AS stage_status
WHERE stage_status."subjectId" = subject."id"
  AND stage_status."stageKey" = 'stage1';

UPDATE "Subject" AS subject
SET "stage1DueDate" = override_row."valueDate"
FROM "FieldOverride" AS override_row
INNER JOIN "MonitoringField" AS field
  ON field."id" = override_row."fieldId"
WHERE override_row."subjectId" = subject."id"
  AND override_row."isActive" = true
  AND field."key" = 'central_review_due_date';

UPDATE "Subject"
SET "stage1DueDate" = ("registrationDate"::date + INTERVAL '14 days')
WHERE "stage1DueDate" IS NULL
  AND "registrationDate" IS NOT NULL;

CREATE INDEX "Subject_stage1DueDate_idx" ON "Subject"("stage1DueDate");
