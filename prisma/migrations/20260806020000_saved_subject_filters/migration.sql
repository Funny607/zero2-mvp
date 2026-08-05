-- Phase 3: personal, deterministic subject-filter views for the future sidebar.
-- Saved values are pinned to the immutable configuration version that validated
-- them. No clinical source or projection row is changed by this migration.

CREATE UNIQUE INDEX "ConfigurationVersion_id_profileId_key"
ON "ConfigurationVersion"("id", "profileId");

CREATE TABLE "SavedSubjectFilter" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "configurationVersionId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "filtersJson" JSONB NOT NULL,
    "sortBy" TEXT NOT NULL DEFAULT 'subjectNumber',
    "sortOrder" TEXT NOT NULL DEFAULT 'asc',
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SavedSubjectFilter_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "SavedSubjectFilter_name_check"
      CHECK (char_length(btrim("name")) BETWEEN 1 AND 100),
    CONSTRAINT "SavedSubjectFilter_description_check"
      CHECK ("description" IS NULL OR char_length("description") <= 500),
    CONSTRAINT "SavedSubjectFilter_filtersJson_check"
      CHECK (
        CASE
          WHEN jsonb_typeof("filtersJson") = 'array'
            THEN jsonb_array_length("filtersJson") <= 20
          ELSE false
        END
      ),
    CONSTRAINT "SavedSubjectFilter_sortBy_check"
      CHECK (char_length("sortBy") BETWEEN 1 AND 50),
    CONSTRAINT "SavedSubjectFilter_sortOrder_check"
      CHECK ("sortOrder" IN ('asc', 'desc')),
    CONSTRAINT "SavedSubjectFilter_displayOrder_check"
      CHECK ("displayOrder" BETWEEN 0 AND 100000),
    CONSTRAINT "SavedSubjectFilter_revision_check"
      CHECK ("revision" >= 1)
);

CREATE INDEX "SavedSubjectFilter_ownerId_profileId_displayOrder_createdAt_idx"
ON "SavedSubjectFilter"("ownerId", "profileId", "displayOrder", "createdAt");

CREATE INDEX "SavedSubjectFilter_configurationVersionId_profileId_idx"
ON "SavedSubjectFilter"("configurationVersionId", "profileId");

-- Users cannot create two sidebar entries whose names differ only by case or
-- surrounding whitespace.
CREATE UNIQUE INDEX "SavedSubjectFilter_ownerId_profileId_name_ci_key"
ON "SavedSubjectFilter"("ownerId", "profileId", lower(btrim("name")));

-- A user may choose at most one default entry for each configuration profile.
CREATE UNIQUE INDEX "SavedSubjectFilter_one_default_per_owner_profile_idx"
ON "SavedSubjectFilter"("ownerId", "profileId")
WHERE "isDefault" = true;

ALTER TABLE "SavedSubjectFilter"
ADD CONSTRAINT "SavedSubjectFilter_ownerId_fkey"
FOREIGN KEY ("ownerId") REFERENCES "User"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "SavedSubjectFilter"
ADD CONSTRAINT "SavedSubjectFilter_configurationVersionId_profileId_fkey"
FOREIGN KEY ("configurationVersionId", "profileId")
REFERENCES "ConfigurationVersion"("id", "profileId")
ON DELETE CASCADE ON UPDATE CASCADE;
